export function publicUrl(value?: string) {
  if (!value) return null;
  try {
    const url = new URL(value);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.username || url.password || (local && process.env.NODE_ENV === "production")) return null;
    if (url.protocol !== "https:" && !(local && url.protocol === "http:")) return null;
    return url;
  } catch {
    return null;
  }
}
export function publicOrigin() {
  return (publicUrl(process.env.APP_URL) ?? publicUrl(process.env.AUTH_URL))?.origin;
}
