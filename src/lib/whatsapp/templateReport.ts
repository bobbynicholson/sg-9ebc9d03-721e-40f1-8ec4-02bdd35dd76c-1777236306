/** Prefer database aggregation; support tenants where the report RPC is not installed yet. */
export interface TemplateReportRow {
  template_name: string | null;
  sent: number;
  delivered: number;
  read_count: number;
  failed: number;
}

const PAGE_SIZE = 500;

export async function loadTemplateReport(sb: any, companyId: string, since: string) {
  const report = await sb.rpc("whatsapp_template_report", { p_company_id: companyId, p_since: since });
  if (!report.error || !["PGRST202", "42883"].includes(report.error.code)) return report;

  // Keyset pages avoid a row-limit truncation and keep only one page plus group totals in memory.
  const groups = new Map<string | null, TemplateReportRow>();
  let cursor: { created_at: string; id: string } | undefined;
  for (;;) {
    let query = sb.from("whatsapp_messages").select("id, created_at, template_name, status")
      .eq("company_id", companyId).gte("created_at", since)
      .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(PAGE_SIZE);
    if (cursor) query = query.or(`created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.lt.${cursor.id})`);
    const page = await query;
    if (page.error) return { data: null, error: page.error };
    const rows = page.data || [];
    for (const message of rows) {
      const key = message.template_name ?? null;
      let group = groups.get(key);
      if (!group) {
        group = { template_name: key, sent: 0, delivered: 0, read_count: 0, failed: 0 };
        groups.set(key, group);
      }
      if (["sent", "delivered", "read"].includes(message.status)) group.sent++;
      if (["delivered", "read"].includes(message.status)) group.delivered++;
      if (message.status === "read") group.read_count++;
      if (message.status === "failed") group.failed++;
    }
    if (rows.length < PAGE_SIZE) break;
    const last = rows[rows.length - 1];
    cursor = { created_at: last.created_at, id: last.id };
  }
  return { data: [...groups.values()].sort((a, b) => b.sent - a.sent), error: null };
}
