export function normalizeMenuSearch(value: string) {
  return value.normalize("NFKC").toLowerCase()
    .replace(/[يى]/gu, "ی")
    .replace(/ك/gu, "ک")
    .replace(/[\p{M}\s\u0640\u200c\u200d]+/gu, "");
}
