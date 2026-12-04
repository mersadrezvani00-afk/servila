import type { Session } from "../types";

export class ApiError extends Error {
  constructor(message: string, public status = 0, public code = "NETWORK_ERROR") { super(message); }
}
export const API_PATH = "/api/staff-app/v1";
const sessionKey = "mizino-companion-session-v1";
const serverKey = "mizino-companion-server-v1";

export function defaultServer() {
  const configured = import.meta.env.VITE_API_URL;
  if (configured) return configured;
  if (location.port === "5174" || location.port === "4173") return `${location.protocol}//${location.hostname}:3101`;
  return "";
}
export function savedServer() { return localStorage.getItem(serverKey) || defaultServer(); }
export function normalizeServer(value: string, allowHttp: boolean) {
  let url: URL;
  try { url = new URL(value.trim()); } catch { throw new ApiError("آدرس کامل سرور را با http:// یا https:// وارد کنید.", 400); }
  if (url.username || url.password || url.search || url.hash || url.pathname !== "/") throw new ApiError("فقط آدرس اصلی سرور را وارد کنید؛ مسیر صفحه لازم نیست.", 400);
  if (url.protocol !== "https:" && !(allowHttp && url.protocol === "http:")) throw new ApiError("این نسخه به آدرس HTTPS سرور نیاز دارد.", 400);
  return url.origin;
}
export function allowLocalHttp() { return import.meta.env.DEV || import.meta.env.MODE === "localdev" || ["localhost", "127.0.0.1"].includes(location.hostname) && ["5174", "4173"].includes(location.port); }
export function saveServer(value: string) { localStorage.setItem(serverKey, value); }
export function readSession(): (Session & { server: string }) | null {
  try {
    const value = JSON.parse(localStorage.getItem(sessionKey) || "null");
    if (!value?.accessToken || !value.server || Date.parse(value.expiresAt) <= Date.now()) { localStorage.removeItem(sessionKey); return null; }
    return value;
  } catch { return null; }
}
export function saveSession(session: Session, server: string) { localStorage.setItem(sessionKey, JSON.stringify({ ...session, server })); }
export function clearSession() { localStorage.removeItem(sessionKey); }

export async function api<T>(server: string, path: string, session?: Pick<Session, "accessToken"> | null,
  method = "GET", body?: unknown): Promise<T> {
  try {
    const response = await fetch(`${server}${API_PATH}/${path}`, {
      method, credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(25_000),
      headers: { Accept: "application/json", ...(session ? { Authorization: `Bearer ${session.accessToken}` } : {}),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (response.status === 204) return undefined as T;
    if (!response.headers.get("content-type")?.includes("application/json")) throw new ApiError("این آدرس پاسخ API سرویلا را برنمی‌گرداند؛ آدرس و نسخه سرور را بررسی کنید.", response.status);
    const result = await response.json();
    if (!response.ok) throw new ApiError(result.error?.message || "درخواست انجام نشد.", response.status, result.error?.code);
    return result as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(navigator.onLine ? "پاسخ سرور دریافت نشد؛ آدرس سرور و اتصال شبکه را بررسی کنید." : "شبکه قطع است؛ بعد از اتصال دوباره تلاش کنید.");
  }
}

export async function consumeEvents(server: string, token: string, signal: AbortSignal, onEvent: (event: string) => void) {
  const response = await fetch(`${server}${API_PATH}/events`, { headers: { Authorization: `Bearer ${token}`, Accept: "text/event-stream" }, credentials: "omit", cache: "no-store", signal });
  if (response.status === 401) throw new ApiError("نشست ورود پایان یافته است.", 401);
  if (!response.ok || !response.body) throw new ApiError("اتصال زنده برقرار نشد.", response.status);
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let buffer = "";
  try {
    while (!signal.aborted) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r/g, "");
      let end: number;
      while ((end = buffer.indexOf("\n\n")) >= 0) {
        const block = buffer.slice(0, end); buffer = buffer.slice(end + 2);
        const type = block.split("\n").find(line => line.startsWith("event:"))?.slice(6).trim();
        if (type === "session_expired") throw new ApiError("دسترسی نشست تغییر کرده است.", 401);
        if (type) onEvent(type);
      }
    }
  } finally { reader.releaseLock(); }
}
