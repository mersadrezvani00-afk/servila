import { toSafeSlug } from "@/lib/slug";

export type FlashType = "success" | "error" | "info";

export function slugify(value: string) {
  return toSafeSlug(value, "");
}

export function toString(value: FormDataEntryValue | null) {
  return typeof value === "string" ? value.trim() : "";
}

export function toOptionalString(value: FormDataEntryValue | null) {
  const text = toString(value);
  return text.length > 0 ? text : null;
}

export function toOptionalInt(value: FormDataEntryValue | null) {
  const text = toString(value);
  if (!text) return null;
  const parsed = Number.parseInt(text, 10);
  return Number.isFinite(parsed) ? parsed : null;
}

export function toOptionalDate(value: FormDataEntryValue | null) {
  const text = toString(value);
  if (!text) return null;
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function toBoolean(value: FormDataEntryValue | null) {
  return value === "on" || value === "true";
}

export function adminFlashUrl(path: string, type: FlashType, message: string) {
  const url = new URL(path, "http://localhost");
  url.searchParams.set("flashType", type);
  url.searchParams.set("flashMessage", message);
  return `${url.pathname}${url.search}`;
}
