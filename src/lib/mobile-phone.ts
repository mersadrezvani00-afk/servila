export function toLatinDigits(value: string) {
  return value
    .replace(/[۰-۹]/g, digit => String(digit.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 1632));
}

export const checkoutPhoneFormatMessage = "شمارهٔ موبایل را مانند ۰۹۱۲۳۴۵۶۷۸۹ وارد کنید.";
export const checkoutPhoneRequiredMessage = "شمارهٔ موبایل را وارد کنید.";

export function isCheckoutPhone(value: string) {
  return /^(?:09\d{9}|\+?989\d{9})$/.test(toLatinDigits(value.trim()));
}

export function checkoutPhoneError(value: string, required: boolean) {
  if (!value.trim()) return required ? checkoutPhoneRequiredMessage : "";
  return isCheckoutPhone(value) ? "" : checkoutPhoneFormatMessage;
}
