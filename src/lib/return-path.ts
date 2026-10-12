/**
 * The Sales edit page remembers which filtered list you came from so "Save",
 * "Cancel" and "Back" return you there. The value arrives from the URL (user
 * input), so only same-site Sales list paths are accepted; anything else
 * falls back to the plain list. This prevents it being used as an open redirect.
 */
export function safeSalesReturnPath(value?: string | null): string {
  if (value && /^\/sales(\?[A-Za-z0-9_=&.%-]*)?$/.test(value)) return value;
  return "/sales";
}
