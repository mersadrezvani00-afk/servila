import { z } from "zod";
export const STAFF_PERMISSIONS = { pos: "ثبت سفارش صندوق", payments: "ثبت دریافت وجه", discounts: "استفاده از تخفیف مشتری", cancelOrders: "لغو و رد سفارش", editOrders: "اصلاح سفارش باز و انتقال میز", refunds: "برگشت وجه دستی", shifts: "مدیریت شیفت و صندوق", reports: "مشاهدهٔ گزارش‌ها", exports: "دریافت خروجی", menu: "مدیریت منو", tables: "مدیریت میزها", delivery: "مدیریت ارسال" } as const;
export type StaffPermission = keyof typeof STAFF_PERMISSIONS;
export const staffPermissionSchema = z.object(Object.fromEntries(Object.keys(STAFF_PERMISSIONS).map(key => [key, z.boolean()])) as Record<StaffPermission, z.ZodBoolean>).strict();
export function staffPermissions(role: string, input: unknown): Record<StaffPermission, boolean> {
  const owner = role === "RESTAURANT_OWNER" || role === "SUPER_ADMIN", kitchen = role === "KITCHEN_STAFF";
  const defaults = Object.fromEntries(Object.keys(STAFF_PERMISSIONS).map(key => [key, owner || (!kitchen && !["refunds", "reports", "menu", "tables"].includes(key)) || (kitchen && ["pos", "cancelOrders", "exports"].includes(key))])) as Record<StaffPermission, boolean>;
  const parsed = staffPermissionSchema.safeParse(input);
  if (owner || input == null) return defaults;
  if (!parsed.success) return Object.fromEntries(Object.keys(STAFF_PERMISSIONS).map(key => [key, false])) as Record<StaffPermission, boolean>;
  return kitchen ? Object.fromEntries(Object.keys(STAFF_PERMISSIONS).map(key => [key, ["pos", "cancelOrders", "exports"].includes(key) && parsed.data[key as StaffPermission]])) as Record<StaffPermission, boolean> : parsed.data;
}
