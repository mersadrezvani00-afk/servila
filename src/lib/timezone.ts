// Earlier restaurant settings stored fixed offsets with a UTC/GMT prefix.
// Intl accepts the numeric offset itself; keep the saved value unchanged.
export function normalizeTimeZone(timeZone: string): string {
  const value = timeZone.trim();
  const offset = /^(?:UTC|GMT)([+-](?:[01]\d|2[0-3]):[0-5]\d)$/i.exec(value);
  return offset?.[1] ?? value;
}
