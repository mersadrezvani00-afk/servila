export const customerPaymentMessages = {
  startFailed: "پرداخت شروع نشد. چند لحظهٔ دیگر دوباره تلاش کنید.",
  verifyFailed: "پرداخت تأیید نشد. وضعیت را در پیگیری سفارش یا صورتحساب بررسی کنید.",
  pending: "نتیجهٔ پرداخت در انتظار تأیید است. چند لحظهٔ دیگر «بررسی دوباره پرداخت» را بزنید.",
  connection: "ارتباط با درگاه برقرار نشد. اتصال را بررسی کنید و دوباره تلاش کنید.",
  verified: "پرداخت با موفقیت تأیید شد.",
  refunded: "وجه برگشت داده شده است. جزئیات را در نتیجهٔ همین پرداخت ببینید.",
  redirecting: "در حال انتقال به درگاه پرداخت.",
};

const paymentErrorMessages = new Map<string, string>([
  ["ORDER_PAYMENT_UNAVAILABLE", "پرداخت آنلاین این سفارش در دسترس نیست. وضعیت و روش پرداخت را در صفحهٔ پیگیری سفارش بررسی کنید."],
  ["ORDER_ALREADY_PAID", "این سفارش قبلاً پرداخت شده است. آخرین وضعیت را در صفحهٔ پیگیری سفارش ببینید."],
  ["ORDER_PAYMENT_METHOD_CASH", "برای این سفارش پرداخت در محل انتخاب شده است. برای تسویه به صندوق مراجعه کنید."],
  ["ORDER_PAYMENT_EXPIRED", "مهلت پرداخت سفارش پایان یافته است. برای ثبت دوباره به منو برگردید."],
  ["ORDER_PAYMENT_CURRENCY_UNVERIFIED", "واحد پول این سفارش نیازمند بررسی صندوق است. با صندوق رستوران تماس بگیرید."],
  ["PAYMENT_CURRENCY_UNSUPPORTED", "درگاه از واحد پول این سفارش پشتیبانی نمی‌کند. روش پرداخت را با صندوق بررسی کنید."],
  ["PAYMENT_AMOUNT_INVALID", "مبلغ پرداخت معتبر نیست. مبلغ سفارش را در صفحهٔ پیگیری بررسی کنید."],
  ["PAYMENT_RETRY_NOT_ALLOWED", "ادامهٔ پرداخت از این لینک ممکن نیست. آخرین وضعیت را در صفحهٔ پیگیری سفارش بررسی کنید."],
  ["PAYMENT_INITIALIZATION_IN_PROGRESS", "درگاه در حال آماده‌شدن است. چند لحظهٔ دیگر دوباره تلاش کنید."],
  ["PAYMENT_ACCESS_DENIED", "لینک بررسی پرداخت معتبر نیست. نتیجه را از پیگیری سفارش یا صورتحساب باز کنید."],
  ["PAYMENT_NOT_FOUND", "پرداخت پیدا نشد. برای بررسی دوباره، صفحهٔ پیگیری سفارش یا صورتحساب را باز کنید."],
  ["PAYMENT_NOT_READY", customerPaymentMessages.pending],
  ["ZARINPAL_CONNECTION_ERROR", customerPaymentMessages.connection],
  ["ZARINPAL_HTTP_ERROR", customerPaymentMessages.connection],
  ["ZARINPAL_NOT_CONFIGURED", "درگاه در دسترس نیست. روش پرداخت را در سفارش یا صورتحساب بررسی کنید."],
  ["SUBSCRIPTION_PAYMENT_ALREADY_PENDING", "یک پرداخت اشتراک در انتظار تأیید است. وضعیت را در صورتحساب بررسی کنید."],
  ["SUBSCRIPTION_PAYMENT_UNAVAILABLE", "پرداخت این اشتراک در دسترس نیست. وضعیت اشتراک را در صورتحساب بررسی کنید."],
]);

export function customerPaymentErrorMessage(code?: string, fallback = customerPaymentMessages.startFailed) {
  return (code ? paymentErrorMessages.get(code) : undefined) ?? fallback;
}

export function customerPaymentStatusMessage(status: string) {
  if (status === "SUCCEEDED") return customerPaymentMessages.verified;
  if (status === "PENDING") return customerPaymentMessages.pending;
  if (status === "REFUNDED") return customerPaymentMessages.refunded;
  return customerPaymentMessages.verifyFailed;
}

export function displayCustomerPaymentMessage(value: unknown, fallback: string) {
  return typeof value === "string" && /\p{Script=Arabic}/u.test(value) ? value : fallback;
}
