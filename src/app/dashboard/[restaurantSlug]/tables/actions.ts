"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  actionError,
  actionSuccess,
  type ActionResult,
  unexpectedActionError,
} from "@/lib/action-result";
import { AppError } from "@/lib/errors";
import { assertRestaurantPlanLimit } from "@/lib/plan-limits";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { prisma } from "@/lib/prisma";
import {
  qrPrintTemplateSchema,
  type QrPrintTemplate,
} from "@/lib/qr-print-templates";
import { toSafeSlug } from "@/lib/slug";
import { requireStaffFeatureAccess } from "@/lib/staff-permissions";

const restaurantSlugSchema = z.string().trim().min(2).max(120).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const tableCodeSchema = z.string().trim().min(1).max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const optionalCuidSchema = z.string().trim().cuid().optional().nullable();

const tableSchema = z.object({
  restaurantSlug: restaurantSlugSchema,
  tableId: optionalCuidSchema,
  name: z.string().trim().min(1).max(80),
  code: tableCodeSchema,
});

const tableActionSchema = z.object({
  restaurantSlug: restaurantSlugSchema,
  tableId: z.string().trim().cuid(),
});

function toString(value: FormDataEntryValue | null) {
  return typeof value === "string" ? value.trim() : "";
}

async function requireOwnerContext(restaurantSlug: string) {
  return requireStaffFeatureAccess(restaurantSlug, "tables");
}

function refreshTables(restaurantSlug: string) {
  revalidatePath(`/dashboard/${restaurantSlug}/tables`);
  revalidatePath(`/m/${restaurantSlug}/main`);
}

async function assertUniqueTableCode(restaurantId: string, code: string, currentId?: string | null) {
  const existing = await prisma.table.findFirst({
    where: {
      restaurantId,
      code,
      ...(currentId ? { id: { not: currentId } } : {}),
    },
    select: { id: true },
  });

  if (existing) throw new Error("Table code already exists.");
}

async function saveTableAction(formData: FormData) {
  const result = tableSchema.safeParse({
    restaurantSlug: toString(formData.get("restaurantSlug")),
    tableId: toString(formData.get("tableId")) || null,
    name: toString(formData.get("name")),
    code: toSafeSlug(toString(formData.get("code")), ""),
  });

  if (!result.success) throw new Error("Invalid table input.");

  const data = result.data;
  const access = await requireOwnerContext(data.restaurantSlug);
  await assertRestaurantPlanFeature(prisma, access.restaurant.id, "tableManagement");
  await assertUniqueTableCode(access.restaurant.id, data.code, data.tableId);

  if (data.tableId) {
    const updated = await prisma.table.updateMany({
      where: {
        id: data.tableId,
        restaurantId: access.restaurant.id,
      },
      data: {
        name: data.name,
        code: data.code,
      },
    });

    if (updated.count !== 1) throw new Error("Table not found.");
  } else {
    await prisma.$transaction(
      async (transaction) => {
        await assertRestaurantPlanLimit(transaction, access.restaurant.id, "tables");
        await transaction.table.create({
          data: {
            restaurantId: access.restaurant.id,
            name: data.name,
            code: data.code,
            status: "ACTIVE",
          },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  refreshTables(access.restaurant.slug);
}

async function toggleTableStatusAction(formData: FormData) {
  const result = tableActionSchema.safeParse({
    restaurantSlug: toString(formData.get("restaurantSlug")),
    tableId: toString(formData.get("tableId")),
  });

  if (!result.success) throw new Error("Invalid table input.");

  const access = await requireOwnerContext(result.data.restaurantSlug);
  await assertRestaurantPlanFeature(prisma, access.restaurant.id, "tableManagement");
  const table = await prisma.table.findFirst({
    where: { id: result.data.tableId, restaurantId: access.restaurant.id },
    select: { id: true, status: true },
  });

  if (!table) throw new Error("Table not found.");

  await prisma.$transaction(async (transaction) => {
    const nextStatus = table.status === "ACTIVE" ? "DISABLED" : "ACTIVE";
    await transaction.table.updateMany({
      where: { id: table.id, restaurantId: access.restaurant.id },
      data: { status: nextStatus },
    });

    if (nextStatus === "DISABLED") {
      await transaction.tableSession.updateMany({
        where: { tableId: table.id, restaurantId: access.restaurant.id, status: "ACTIVE" },
        data: { status: "CLOSED", endedAt: new Date(), lastActivityAt: new Date() },
      });
    }
  });

  refreshTables(access.restaurant.slug);
}

async function resetTableSessionAction(formData: FormData) {
  const result = tableActionSchema.safeParse({
    restaurantSlug: toString(formData.get("restaurantSlug")),
    tableId: toString(formData.get("tableId")),
  });

  if (!result.success) throw new Error("Invalid table input.");

  const access = await requireOwnerContext(result.data.restaurantSlug);
  await assertRestaurantPlanFeature(prisma, access.restaurant.id, "tableManagement");

  await prisma.tableSession.updateMany({
    where: {
      tableId: result.data.tableId,
      restaurantId: access.restaurant.id,
      status: "ACTIVE",
    },
    data: {
      status: "CLOSED",
      endedAt: new Date(),
      lastActivityAt: new Date(),
    },
  });

  refreshTables(access.restaurant.slug);
}

async function deleteTableAction(formData: FormData) {
  const result = tableActionSchema.safeParse({
    restaurantSlug: toString(formData.get("restaurantSlug")),
    tableId: toString(formData.get("tableId")),
  });

  if (!result.success) throw new Error("Invalid table input.");

  const access = await requireOwnerContext(result.data.restaurantSlug);
  await assertRestaurantPlanFeature(prisma, access.restaurant.id, "tableManagement");

  await prisma.table.deleteMany({
    where: {
      id: result.data.tableId,
      restaurantId: access.restaurant.id,
    },
  });

  refreshTables(access.restaurant.slug);
}

async function runTableAction(
  scope: string,
  successMessage: string,
  task: () => Promise<void>,
): Promise<ActionResult> {
  try {
    await task();
    return actionSuccess(successMessage);
  } catch (error) {
    if (error instanceof Error) {
      const expected: Record<string, string> = {
        "Invalid table input.": "اطلاعات میز معتبر نیست.",
        "Table code already exists.": "کد میز قبلاً استفاده شده است.",
        "Table not found.": "میز پیدا نشد.",
      };
      if (expected[error.message]) return actionError(expected[error.message]);
      if (error.message.startsWith("Plan limit reached:")) {
        return actionError("سقف تعداد میزهای پلن فعلی تکمیل شده است.");
      }
    }
    if (error instanceof AppError && error.code === "SUB_403") {
      return actionError(
        "این قابلیت در پلن فعلی فعال نیست. برای استفاده، پلن را ارتقا دهید.",
        "PLAN_FEATURE_DISABLED",
      );
    }
    return unexpectedActionError(scope, error);
  }
}

export async function saveTable(formData: FormData) {
  return runTableAction("save-table", "میز ذخیره شد.", () =>
    saveTableAction(formData),
  );
}

export async function toggleTableStatus(formData: FormData) {
  return runTableAction("toggle-table-status", "وضعیت میز تغییر کرد.", () =>
    toggleTableStatusAction(formData),
  );
}

export async function resetTableSession(formData: FormData) {
  return runTableAction("reset-table-session", "نشست میز بازنشانی شد.", () =>
    resetTableSessionAction(formData),
  );
}

export async function deleteTable(formData: FormData) {
  return runTableAction("delete-table", "میز حذف شد.", () =>
    deleteTableAction(formData),
  );
}

export async function saveQrPrintTemplate(input: {
  restaurantSlug: string;
  template: QrPrintTemplate;
}): Promise<ActionResult> {
  try {
    const slug = restaurantSlugSchema.parse(input.restaurantSlug);
    const template = qrPrintTemplateSchema.parse(input.template);
    const access = await requireOwnerContext(slug);
    await assertRestaurantPlanFeature(prisma, access.restaurant.id, "qr");

    await prisma.themeSetting.upsert({
      where: { restaurantId: access.restaurant.id },
      create: {
        qrPrintTemplate: template,
        restaurantId: access.restaurant.id,
      },
      update: { qrPrintTemplate: template },
    });
    revalidatePath(`/dashboard/${slug}/tables`);
    return actionSuccess("قالب چاپ QR ذخیره شد.");
  } catch (error) {
    if (error instanceof z.ZodError) {
      return actionError("قالب انتخاب‌شده معتبر نیست.", "INVALID_QR_TEMPLATE");
    }
    if (error instanceof AppError && error.code === "SUB_403") {
      return actionError(
        "این قابلیت در پلن فعلی فعال نیست. برای استفاده، پلن را ارتقا دهید.",
        "PLAN_FEATURE_DISABLED",
      );
    }
    return unexpectedActionError("save-qr-print-template", error);
  }
}
