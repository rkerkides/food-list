/**
 * A web address as people type it ("costas.com.cy") or as OpenStreetMap stores it, made into a link
 * that works. Anything that is not a plain http(s) address returns null, so it is never rendered.
 */
export function normalizeWebUrl(value: string | null | undefined): string | null {
  const text = value?.trim().split(/[;\s]/)[0];
  if (!text) return null;
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(text) && !/^[\w.-]+:\d+/.test(text) ? text : `https://${text}`;
  try {
    const url = new URL(candidate);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!/^[^.]+(\.[^.]+)+$/.test(url.hostname) || url.username || url.password) return null;
    return candidate;
  } catch {
    return null;
  }
}

/** Short text for a link: no scheme, no "www.", no trailing slash. */
export function displayUrl(value: string): string {
  return value.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/$/, "");
}
