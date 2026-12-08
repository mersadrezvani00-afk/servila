"use server";

import { Prisma } from "@prisma/client";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { AppError } from "@/lib/errors";
import { readModifierGroups } from "@/lib/menu-modifiers";
import { enabledMenuLanguages, menuTextFields, readMenuTranslations, secondaryMenuLanguage, sourceMenuTexts, type MenuTranslationTexts } from "@/lib/menu-translations";
import { suggestMenuTranslation } from "@/lib/menu-translation-suggestions";
import { claimSecurityAttempt } from "@/lib/auth/security-throttle";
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
  step: z.enum(["draft", "publish", "suggest"]),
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
  const selected = form.get("languageSelection") === "multiple" ? form.getAll("languages") : form.get("language") === "fa" ? [] : [form.get("language")];
  const codes = selected.map(secondaryMenuLanguage);
  if (!slug.success || codes.some(code => !code)) return { success: false, message: "زبان منو معتبر نیست." };
  const languages = enabledMenuLanguages(codes.filter(code => code !== undefined), null);
  try {
    const access = await translationAccess(slug.data), restaurantId = access.restaurant.id;
    await prisma.$transaction(async tx => {
      await requireTranslationFeature(tx, restaurantId);
      await tx.restaurant.update({ where: { id: restaurantId }, data: { menuLanguages: languages, menuSecondaryLanguage: languages[0] ?? null } });
      await tx.auditLog.create({ data: { restaurantId, actorUserId: access.user.id, action: "menu_translation.language_changed", entityType: "Restaurant", entityId: restaurantId, metadata: { languages } } });
    });
    return { success: true, message: "زبان منو ذخیره شد." };
  } catch (error) {
    return actionFailure(error);
  }
}

async function translationRow(tx: Prisma.TransactionClient, entity: "category" | "item", where: { id: string; restaurantId: string; updatedAt: Date }) {
  const select = { name: true, description: true, menuTranslations: true };
  const row = entity === "category" ? await tx.category.findFirst({ where, select })
    : await tx.menuItem.findFirst({ where, select: { ...select, modifierGroups: true } });
  if (!row) throw translationError("متن منو یا ترجمه تغییر کرده است. صفحه را تازه کنید.");
  return { source: sourceMenuTexts({ ...row, modifierGroups: "modifierGroups" in row ? readModifierGroups(row.modifierGroups) : undefined }), states: readMenuTranslations(row.menuTranslations) };
}

async function requirePublishedLanguage(tx: Prisma.TransactionClient, restaurantId: string, language: "en" | "ar") {
  await requireTranslationFeature(tx, restaurantId);
  const restaurant = await tx.restaurant.findUniqueOrThrow({ where: { id: restaurantId }, select: { menuSecondaryLanguage: true, menuLanguages: true } });
  if (!enabledMenuLanguages(restaurant.menuLanguages, restaurant.menuSecondaryLanguage).includes(language)) throw translationError("این زبان فعال نیست. صفحه را تازه کنید.");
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
    const where = { id: entityId, restaurantId, updatedAt: new Date(version) };
    let suggestion: Awaited<ReturnType<typeof suggestMenuTranslation>> | undefined;
    if (step === "suggest") {
      await requirePublishedLanguage(prisma, restaurantId, language);
      const permitted = await claimSecurityAttempt({ scope: "menu-translation-suggestion", identifier: access.user.id, limit: 40, windowMs: 60 * 60_000 });
      if (!permitted) throw translationError("تعداد درخواست‌های ترجمه زیاد است. کمی بعد تلاش کنید.");
      const { source, states } = await translationRow(prisma, entity, where);
      const current = states[language];
      if (current && !current.draftSource && !current.published && Object.keys(menuTextFields(current.draft)).length) throw translationError("برای نگه‌داشتن ترجمه‌های قبلی، ابتدا پیش‌نویس فعلی را مرور و ذخیره کنید.");
      suggestion = await suggestMenuTranslation(source, language, current);
      if (!suggestion.added) throw translationError("برای بخش‌های باقی‌مانده پیشنهاد تازه‌ای پیدا نشد. می‌توانید متن را دستی وارد کنید.");
    }
    await prisma.$transaction(async tx => {
      await requirePublishedLanguage(tx, restaurantId, language);
      const { source, states } = await translationRow(tx, entity, where);
      const current = states[language];
      if (step === "publish") {
        if (!current) throw translationError("ابتدا پیش‌نویس را ذخیره کنید.");
        const savedSource = menuTextFields(current.draftSource ?? current.published?.source);
        const activeSource = menuTextFields(source);
        if (Object.keys(menuTextFields(current.draft)).some(key => activeSource[key] !== savedSource[key])) {
          throw translationError("متن اصلی تغییر کرده است. ترجمه را بازبینی کنید و دوباره پیش‌نویس را ذخیره کنید.");
        }
      }
      const draft = suggestion?.draft ?? (step === "publish" ? current?.draft ?? {} : draftTexts(form, source));
      states[language] = { draft, draftSource: source, published: step === "publish" ? { texts: draft, source } : current?.published ?? null };
      const data = { menuTranslations: states as Prisma.InputJsonObject };
      const changed = entity === "category" ? await tx.category.updateMany({ where, data }) : await tx.menuItem.updateMany({ where, data });
      if (changed.count !== 1) throw translationError("ترجمه هم‌زمان تغییر کرده است. صفحه را تازه کنید.");
      await tx.auditLog.create({
        data: { restaurantId, actorUserId: access.user.id, action: step === "publish" ? "menu_translation.published" : "menu_translation.draft_saved", entityType: entity === "category" ? "Category" : "MenuItem", entityId, metadata: { language, ...(suggestion ? { suggestedFields: suggestion.added } : {}) } },
      });
    }, { isolationLevel: "Serializable" });
    return { success: true, message: step === "publish" ? "ترجمه تأیید و منتشر شد." : suggestion ? "پیشنهاد ترجمه در پیش‌نویس ذخیره شد. متن را بازبینی کنید." : "پیش‌نویس ترجمه ذخیره شد." };
  } catch (error) {
    return actionFailure(error);
  }
}
