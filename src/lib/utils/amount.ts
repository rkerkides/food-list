export type ParsedAmount = { ok: true; value: number | null } | { ok: false };

/**
 * Reads a euro amount the way people type it: "24", "12,50", "€1.234,50", "24 euro".
 * Anything ambiguous or partial ("15-20", "about 20") is refused, never guessed or dropped.
 */
export function parseAmount(raw: string | null | undefined): ParsedAmount {
  const text = (raw ?? "")
    .replace(/€|\beuros?\b|\beur\b|ευρώ|ευρω/giu, "")
    .replace(/[\s\u00a0]/g, "");
  if (text === "") return (raw ?? "").trim() === "" ? { ok: true, value: null } : { ok: false };
  const plain =
    /^\d+$/.test(text) ? text
    : /^\d+[.,]\d{1,2}$/.test(text) ? text.replace(",", ".")
    : /^0\d*[.,]\d{3}/.test(text) ? null // "0.500" is not five hundred
    : /^\d{1,3}(?:[.]\d{3})+(?:,\d{1,2})?$/.test(text) ? text.replaceAll(".", "").replace(",", ".")
    : /^\d{1,3}(?:[,]\d{3})+(?:\.\d{1,2})?$/.test(text) ? text.replaceAll(",", "")
    : null;
  return plain === null ? { ok: false } : { ok: true, value: Number(plain) };
}

export function amountMessage(label: string): string {
  return `${label} needs a single amount in euro, like 24 or 12,50.`;
}
