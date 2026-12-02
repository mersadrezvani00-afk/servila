import type { MenuItem, Selection } from "../types";

export const number = (value: number) => value.toLocaleString("fa-IR");
export function money(value: number, currency = "TOMAN") {
  if (currency === "USD") return `${number(value / 100)} دلار`;
  return `${number(value)} ${currency === "IRR" ? "ریال" : "تومان"}`;
}
export function dateTime(value: string, timezone = "Asia/Tehran") {
  return new Intl.DateTimeFormat("fa-IR-u-ca-persian", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: timezone }).format(new Date(value));
}
export function numericInput(value: string) {
  return value.replace(/[۰-۹]/g, character => String("۰۱۲۳۴۵۶۷۸۹".indexOf(character)))
    .replace(/[٠-٩]/g, character => String("٠١٢٣٤٥٦٧٨٩".indexOf(character))).replace(/[,٬\s]/g, "");
}
export function requestId() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = bytes[6] & 15 | 64; bytes[8] = bytes[8] & 63 | 128;
  const hex = [...bytes].map(value => value.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}
export function modifierKey(id: string, selections: Selection[]) {
  return `${id}|${selections.map(value => `${value.groupId}:${value.optionId}`).sort().join("|")}`;
}
export function modifierPrice(item: MenuItem, selections: Selection[]) {
  let price = item.priceInCents;
  const names: string[] = [];
  const seen = new Set<string>();
  for (const selection of selections) {
    const key = `${selection.groupId}:${selection.optionId}`;
    if (seen.has(key) || !item.modifierGroups.some(group => group.id === selection.groupId && group.options.some(option => option.id === selection.optionId))) throw new Error("انتخاب‌های آیتم معتبر نیست؛ دوباره انتخاب کنید.");
    seen.add(key);
  }
  for (const group of item.modifierGroups) {
    const selected = selections.filter(selection => selection.groupId === group.id);
    if (selected.length < group.minSelections || selected.length > group.maxSelections) throw new Error(`انتخاب‌های «${group.name}» را کامل کنید.`);
    for (const selection of selected) {
      const option = group.options.find(option => option.id === selection.optionId && option.isAvailable);
      if (!option) throw new Error("یکی از گزینه‌ها موجود نیست.");
      price += option.priceInCents; names.push(`${group.name}: ${option.name}`);
    }
  }
  return { price, summary: names.join(" · ") };
}
export const statusLabels: Record<string, string> = { DRAFT: "پیش‌نویس", NEW: "جدید", PLACED: "جدید", ACCEPTED: "پذیرفته‌شده", PREPARING: "در حال آماده‌سازی", READY: "آماده تحویل", COMPLETED: "تحویل‌شده", SERVED: "تحویل‌شده", CANCELLED: "لغوشده", REJECTED: "ردشده" };
export const requestLabels: Record<string, string> = { CALL_WAITER: "فراخوان گارسون", ADD_ORDER_HELP: "کمک برای سفارش", ISSUE: "پیگیری مشکل", PAYMENT_REQUEST: "درخواست صورتحساب" };
