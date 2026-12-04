/** Hand off a manual work clock without overlapping its paid time with a trip. */
export async function startTripShift(client: any, payload: Record<string, any>) {
  const { data: open, error: readError } = await client.from("driver_shifts")
    .select("id,source,order_id,status,notes,actual_start")
    .eq("company_id", payload.company_id).eq("driver_id", payload.driver_id)
    .not("actual_start", "is", null).is("actual_end", null).is("deleted_at", null);
  if (readError) throw readError;
  if ((open || []).some((row: any) => row.source === "auto" || row.order_id)) {
    throw new Error("Another delivery timer is still open. Finish that trip before starting this delivery.");
  }
  if ((open || []).some((row: any) => Date.parse(row.actual_start) > Date.parse(payload.actual_start))) {
    throw new Error("Your clock-in time is ahead of this delivery start. Ask admin to correct the clock first.");
  }
  const closed: any[] = [];
  try {
    for (const row of open || []) {
      const original = { ...row };
      const { data, error } = await client.from("driver_shifts")
        .update({ actual_end: payload.actual_start, status: "completed" })
        .eq("id", row.id).eq("company_id", payload.company_id).eq("driver_id", payload.driver_id)
        .is("actual_end", null).select("id").maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("Your work clock changed. Refresh and retry starting this delivery.");
      closed.push(original);
    }
    const { data, error } = await client.from("driver_shifts").insert(payload).select("id").single();
    if (error) throw error;
    return data;
  } catch (error) {
    // Restore only rows closed by this request. The database's open-clock
    // constraint prevents reopening over a trip started concurrently.
    for (const row of closed) {
      const { error: restoreError } = await client.from("driver_shifts")
        .update({ actual_end: null, status: row.status })
        .eq("id", row.id).eq("company_id", payload.company_id).eq("driver_id", payload.driver_id)
        .eq("actual_end", payload.actual_start);
      if (restoreError) throw new Error("The delivery timer could not start and your work clock needs checking. Refresh your Clock page and ask admin to review it.");
    }
    throw error;
  }
}
