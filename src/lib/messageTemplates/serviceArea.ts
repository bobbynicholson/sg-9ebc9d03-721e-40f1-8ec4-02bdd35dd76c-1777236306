/** The expansion notice is optional; an empty notice must not leave a customer-facing token. */
export function fillOptionalServiceAreaNotice(body: string, notice: string): string {
  return body.replace(/\{\{\s*future_service_areas_sentence\s*\}\}/g, () => notice);
}
