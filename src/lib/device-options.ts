export const deviceKinds = {
  KITCHEN: "چاپ خودکار آشپزخانه",
  RECEIPT: "چاپ صورتحساب",
  TERMINAL: "کارت‌خوان با رابط",
  MANUAL: "کارت‌خوان مستقل با ثبت رسید",
  CALLER: "شناسهٔ تماس",
  CHANNEL: "دریافت سفارش بیرونی",
} as const;
export const deviceStates: Record<string, string> = {
  MANUAL: "مبلغ را دستی روی کارت‌خوان وارد و رسید را تطبیق دهید",
  WAITING: "در صف",
  SENT: "ارسال شد، منتظر پاسخ",
  QUEUED: "تحویل به مسیر چاپ",
  REVIEW: "نیاز به بررسی حضوری",
  APPROVED: "پاسخ موفق، رسید را تطبیق دهید",
  AMOUNT_SENT: "مبلغ ارسال شد، رسید را بررسی کنید",
  DECLINED: "ناموفق",
  CANCELLED: "لغو شد",
  RECORDED: "وصول ثبت شد",
  EXPIRED: "منقضی شد",
};
export const tracePattern = /^[A-Za-z0-9_-]{4,32}$/;
export const terminalTimeout = 120000;
export const deviceOfflineAfter = 45_000;
export const deviceHeartbeatInterval = 15_000;
