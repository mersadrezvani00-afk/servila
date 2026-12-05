import { z } from "zod";

const generalPermissions = {
  pos: "ثبت سفارش صندوق",
  payments: "ثبت دریافت وجه",
  discounts: "استفاده از تخفیف مشتری",
  cancelOrders: "لغو و رد سفارش",
  editOrders: "اصلاح سفارش باز و انتقال میز",
  refunds: "برگشت وجه دستی",
  shifts: "مدیریت شیفت و صندوق",
  reports: "مشاهدهٔ گزارش‌ها",
  exports: "دریافت خروجی",
  menu: "مدیریت منو",
  tables: "مدیریت میزها",
  delivery: "مدیریت ارسال",
} as const;

export const STAFF_PERMISSIONS = {
  ...generalPermissions,
  exportCustomerContact: "خروجی اطلاعات تماس و یادداشت مشتری",
} as const;
export type StaffPermission = keyof typeof STAFF_PERMISSIONS;

const generalShape = Object.fromEntries(
  Object.keys(generalPermissions).map((key) => [key, z.boolean()]),
) as Record<keyof typeof generalPermissions, z.ZodBoolean>;
export const staffPermissionSchema = z.object({
  ...generalShape,
  exportCustomerContact: z.boolean().default(false),
}).strict();

const kitchenPermissions = new Set<StaffPermission>(["pos", "cancelOrders", "exports"]);
const restrictedByDefault = new Set<StaffPermission>(["refunds", "reports", "menu", "tables", "exports", "exportCustomerContact"]);

export function staffPermissions(role: string, input: unknown): Record<StaffPermission, boolean> {
  const owner = role === "RESTAURANT_OWNER" || role === "SUPER_ADMIN";
  const kitchen = role === "KITCHEN_STAFF";
  const keys = Object.keys(STAFF_PERMISSIONS) as StaffPermission[];
  const parsed = staffPermissionSchema.safeParse(input);
  return Object.fromEntries(keys.map((key) => {
    if (owner) return [key, true];
    if (kitchen && !kitchenPermissions.has(key)) return [key, false];
    if (input == null) return [key, !restrictedByDefault.has(key)];
    return [key, parsed.success && parsed.data[key]];
  })) as Record<StaffPermission, boolean>;
}
