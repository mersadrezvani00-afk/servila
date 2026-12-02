"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { AppError } from "@/lib/errors";
import { readModifierGroups } from "@/lib/menu-modifiers";
import { readMenuTranslations, secondaryMenuLanguage, sourceMenuTexts, type MenuTranslationTexts } from "@/lib/menu-translations";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { prisma } from "@/lib/prisma";
import { requireAdminCrossTenantAccess, requireRestaurantOwner } from "@/lib/tenant";

const slugSchema = z.string().trim().min(1).max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const translationInput = z.object({
  restaurantSlug: slugSchema,
  entity: z.enum(["category", "item"]),
  entityId: z.string().cuid(),
  language: z.enum(["en", "ar"]),
  version: z.string().datetime(),
  step: z.enum(["draft", "publish"]),
});

function translationError(message: string) {
  return new AppError({ code: "MENU_TRANSLATION", module: "order", severity: "LOW", message, status: 409 });
}

async function translationAccess(restaurantSlug: string) {
  const access = await requireRestaurantOwner(restaurantSlug);
  if (access.isSuperAdmin) await requireAdminCrossTenantAccess("Manage menu translations", access.restaurant.id);
  return access;
}

async function requireTranslationFeature(tx: Prisma.TransactionClient, restaurantId: string) {
  const [platform] = await Promise.all([
    tx.platformSetting.findUnique({ where: { key: "platform" }, select: { enableMultiLanguage: true } }),
    assertRestaurantPlanFeature(tx, restaurantId, "menuSettings"),
    assertRestaurantPlanFeature(tx, restaurantId, "multiLanguage"),
  ]);
  if (!platform?.enableMultiLanguage) throw translationError("منوی چندزبانه در پلتفرم غیرفعال است.");
}

function refreshMenu(restaurantSlug: string) {
  revalidatePath(`/dashboard/${restaurantSlug}/menu/translations`);
  revalidatePath(`/m/${restaurantSlug}/main`);
}

function actionFailure(error: unknown): ActionResult {
  const message = error instanceof AppError && error.code === "SUB_403"
    ? "ترجمهٔ منو در پلن فعلی در دسترس نیست."
    : error instanceof AppError && error.code === "MENU_TRANSLATION"
      ? error.message
      : "ترجمه ذخیره نشد. صفحه را تازه کنید و دوباره تلاش کنید.";
  return { success: false, message };
}

export async function saveMenuLanguage(form: FormData): Promise<ActionResult> {
  const slug = slugSchema.safeParse(form.get("restaurantSlug"));
  const language = form.get("language") === "fa" ? null : secondaryMenuLanguage(form.get("language"));
  if (!slug.success || language === undefined) return { success: false, message: "زبان دوم معتبر نیست." };
  try {
    const access = await translationAccess(slug.data), restaurantId = access.restaurant.id;
    await prisma.$transaction(async tx => {
      await requireTranslationFeature(tx, restaurantId);
      await tx.restaurant.update({ where: { id: restaurantId }, data: { menuSecondaryLanguage: language } });
      await tx.auditLog.create({ data: { restaurantId, actorUserId: access.user.id, action: "menu_translation.language_changed", entityType: "Restaurant", entityId: restaurantId, metadata: { language } } });
    });
    refreshMenu(slug.data);
    return { success: true, message: "زبان منو ذخیره شد." };
  } catch (error) {
    return actionFailure(error);
  }
}

function draftTexts(form: FormData, source: MenuTranslationTexts) {
  const text = (field: string, max = 120) => {
    const parsed = z.string().trim().max(max).safeParse(form.get(field) ?? "");
    if (!parsed.success) throw translationError("طول متن ترجمه از حد مجاز بیشتر است.");
    return parsed.data;
  };
  const name = text("name"), description = text("description", 2000);
  const groups = Object.fromEntries(Object.entries(source.groups ?? {}).flatMap(([groupId, group]) => {
    const groupName = text(`group-${groupId}`);
    const options = Object.fromEntries(Object.keys(group.options ?? {}).flatMap(id => {
      const value = text(`option-${id}`);
      return value ? [[id, value]] : [];
    }));
    return groupName || Object.keys(options).length ? [[groupId, { ...(groupName ? { name: groupName } : {}), options }]] : [];
  }));
  return { ...(name ? { name } : {}), ...(description ? { description } : {}), ...(Object.keys(groups).length ? { groups } : {}) };
}

export async function saveMenuTranslation(form: FormData): Promise<ActionResult> {
  const parsed = translationInput.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { success: false, message: "اطلاعات ترجمه معتبر نیست." };
  const { restaurantSlug, entity, entityId, language, version, step } = parsed.data;
  try {
    const access = await translationAccess(restaurantSlug), restaurantId = access.restaurant.id;
    await prisma.$transaction(async tx => {
      await requireTranslationFeature(tx, restaurantId);
      const restaurant = await tx.restaurant.findUniqueOrThrow({ where: { id: restaurantId }, select: { menuSecondaryLanguage: true } });
      if (restaurant.menuSecondaryLanguage !== language) throw translationError("زبان دوم تغییر کرده است. صفحه را تازه کنید.");
      const where = { id: entityId, restaurantId, updatedAt: new Date(version) };
      const select = { name: true, description: true, menuTranslations: true };
      const row = entity === "category" ? await tx.category.findFirst({ where, select })
        : await tx.menuItem.findFirst({ where, select: { ...select, modifierGroups: true } });
      if (!row) throw translationError("متن منو یا ترجمه تغییر کرده است. صفحه را تازه کنید.");

      const source = sourceMenuTexts({ ...row, modifierGroups: "modifierGroups" in row ? readModifierGroups(row.modifierGroups) : undefined });
      const states = readMenuTranslations(row.menuTranslations), current = states[language];
      if (step === "publish" && !current) throw translationError("ابتدا پیش‌نویس را ذخیره کنید.");
      const draft = step === "draft" ? draftTexts(form, source) : current!.draft;
      states[language] = { draft, published: step === "publish" ? { texts: draft, source } : current?.published ?? null };
      const data = { menuTranslations: states as Prisma.InputJsonObject };
      const changed = entity === "category" ? await tx.category.updateMany({ where, data }) : await tx.menuItem.updateMany({ where, data });
      if (changed.count !== 1) throw translationError("ترجمه هم‌زمان تغییر کرده است. صفحه را تازه کنید.");
      await tx.auditLog.create({
        data: { restaurantId, actorUserId: access.user.id, action: step === "publish" ? "menu_translation.published" : "menu_translation.draft_saved", entityType: entity === "category" ? "Category" : "MenuItem", entityId, metadata: { language } },
      });
    }, { isolationLevel: "Serializable" });
    refreshMenu(restaurantSlug);
    return { success: true, message: step === "draft" ? "پیش‌نویس ترجمه ذخیره شد." : "ترجمه تأیید و منتشر شد." };
  } catch (error) {
    return actionFailure(error);
  }
}
