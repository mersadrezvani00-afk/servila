import "server-only";

import { Prisma, type RestaurantLaunchRequestStatus } from "@prisma/client";
import { z } from "zod";
import { toLatinDigits } from "@/lib/mobile-phone";
import { prisma } from "@/lib/prisma";

export const launchServices = {
  MENU_ENTRY: "ورود آیتم‌ها و قیمت‌ها",
  BRAND_DESIGN: "طراحی و شخصی‌سازی منو",
  QR_PREPARATION: "آماده‌سازی فایل QR و استند",
  CONSULTATION: "هماهنگی عکاسی یا طراحی لوگو",
} as const;

export const launchRequestLabels: Record<RestaurantLaunchRequestStatus, string> = {
  REQUESTED: "در انتظار بررسی",
  IN_PROGRESS: "در حال راه‌اندازی",
  READY: "آمادهٔ تحویل",
  DELIVERED: "تحویل داده شد",
  CANCELLED: "لغو شد",
};

export const openLaunchStatuses = ["REQUESTED", "IN_PROGRESS", "READY"] as const;
export const launchTransitions = {
  REQUESTED: ["IN_PROGRESS", "CANCELLED"],
  IN_PROGRESS: ["READY", "CANCELLED"],
  READY: ["IN_PROGRESS", "DELIVERED", "CANCELLED"],
  DELIVERED: [],
  CANCELLED: [],
} satisfies Record<RestaurantLaunchRequestStatus, RestaurantLaunchRequestStatus[]>;

const statuses = z.enum(["REQUESTED", "IN_PROGRESS", "READY", "DELIVERED", "CANCELLED"]);
const service = z.enum(["MENU_ENTRY", "BRAND_DESIGN", "QR_PREPARATION", "CONSULTATION"]);
const requestDetails = z.object({
  businessType: z.enum(["رستوران", "کافه", "فست‌فود", "مجموعهٔ دیگر"]),
  branchCount: z.coerce.number().int().min(1).max(100),
  contactPhone: z.string().regex(/^\+?[0-9]{7,15}$/u),
  services: z.array(service).min(1).max(4).transform(values => [...new Set(values)]),
  notes: z.string().max(1500),
});
type LaunchRequestDraft = z.output<typeof requestDetails> & { fileName?: string; fileData?: Uint8Array<ArrayBuffer> };

export async function readLaunchRequest(form: FormData): Promise<{ data: LaunchRequestDraft } | { error: string }> {
  const contactPhone = toLatinDigits(String(form.get("contactPhone") ?? "")).replace(/[\s()-]/gu, "");
  const input = requestDetails.safeParse({
    businessType: form.get("businessType"), branchCount: toLatinDigits(String(form.get("branchCount") ?? "")), contactPhone,
    services: form.getAll("services"), notes: String(form.get("notes") ?? "").trim(),
  });
  if (!input.success) return { error: "نوع مجموعه، راه تماس و دست‌کم یک خدمت را وارد کنید." } as const;
  const file = form.get("menuFile");
  if (file instanceof File && file.size > 0) {
    const extension = /\.(csv|xlsx|png|jpe?g|webp)$/i.exec(file.name)?.[1].toLowerCase();
    if (!extension || file.size > 512 * 1024) return { error: "یک فایل Excel، CSV، JPG، PNG یا WebP تا ۵۱۲ کیلوبایت انتخاب کنید." } as const;
    return { data: { ...input.data, fileName: `menu-source.${extension}`, fileData: new Uint8Array(await file.arrayBuffer()) } } as const;
  }
  return { data: input.data } as const;
}

export async function createLaunchRequest(restaurantId: string, actorUserId: string, input: LaunchRequestDraft) {
  try {
    await prisma.$transaction(async tx => {
      const request = await tx.restaurantLaunchRequest.create({ data: { ...input, restaurantId }, select: { id: true } });
      await tx.auditLog.create({ data: { actorUserId, restaurantId, action: "launch_request.created", entityType: "RestaurantLaunchRequest", entityId: request.id } });
    });
    return true;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return false;
    throw error;
  }
}

export async function advanceLaunchRequest(form: FormData, actorUserId: string) {
  const input = z.object({ id: z.string().cuid(), previous: statuses, next: statuses, revision: z.iso.datetime(), notes: z.string().max(1500) }).safeParse({
    id: form.get("id"), previous: form.get("previous"), next: form.get("next"), revision: form.get("revision"), notes: String(form.get("staffNotes") ?? "").trim(),
  });
  if (!input.success) return false;
  const { id, previous, next, revision, notes } = input.data;
  const allowed: readonly RestaurantLaunchRequestStatus[] = launchTransitions[previous];
  if (!allowed.includes(next)) return false;

  return prisma.$transaction(async tx => {
    const request = await tx.restaurantLaunchRequest.findUnique({ where: { id }, select: { restaurantId: true } });
    if (!request) return false;
    const claimed = await tx.restaurantLaunchRequest.updateMany({ where: { id, status: previous, updatedAt: new Date(revision) }, data: { status: next, staffNotes: notes } });
    if (!claimed.count) return false;
    await tx.auditLog.create({ data: { actorUserId, restaurantId: request.restaurantId, action: "launch_request.status_changed", entityType: "RestaurantLaunchRequest", entityId: id, metadata: { previous, next } } });
    return true;
  });
}
