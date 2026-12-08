"use server";

import { createHmac, timingSafeEqual } from "node:crypto";
import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { matchesPriceCommand, parseMenuPriceCommand, type MenuPriceCommand } from "@/lib/menu-price-command";
import { readModifierGroups, validateModifierPrices } from "@/lib/menu-modifiers";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { prisma } from "@/lib/prisma";
import { assertStaffPermission, requireStaffFeatureAccess } from "@/lib/staff-permissions";

const limit = 200;
const lifetime = 10 * 60_000;
const commandError = "قالب فرمان، نام و واحد مبلغ را بررسی کنید.";
class PriceChangeError extends Error {}
const candidateFields = { id: true, name: true } as const;

async function priceAccess(slug: string) {
  const access = await requireStaffFeatureAccess(slug, "menu");
  await assertRestaurantPlanFeature(prisma, access.restaurant.id, "menuSettings");
  return access;
}

async function pricePlan(db: Prisma.TransactionClient, restaurantId: string, command: MenuPriceCommand, target: string) {
  if (command.kind === "category") {
    const category = await db.category.findFirst({ where: { id: target, restaurantId }, select: candidateFields });
    if (!category || !matchesPriceCommand(command, category.name)) throw new PriceChangeError("دستهٔ انتخاب‌شده با فرمان سازگار نیست.");
  }
  const items = await db.menuItem.findMany({
    where: { restaurantId, ...(command.kind === "category" ? { categoryId: target } : { id: target }) },
    orderBy: { id: "asc" }, take: limit + 1,
    select: { id: true, name: true, priceInCents: true, modifierGroups: true, updatedAt: true },
  });
  if (!items.length || items.length > limit) throw new PriceChangeError("پیش‌نمایش به ۱ تا ۲۰۰ آیتم نیاز دارد.");
  if (command.kind === "item" && !matchesPriceCommand(command, items[0].name)) throw new PriceChangeError("آیتم انتخاب‌شده با فرمان سازگار نیست.");
  const rows = items.map(item => {
    const amount = command.kind === "item" ? command.amount : Math.round(item.priceInCents * (100 + command.percent) / 100);
    try { validateModifierPrices(amount, readModifierGroups(item.modifierGroups)); }
    catch { throw new PriceChangeError(`مبلغ یا افزودنی‌های «${item.name}» از محدودهٔ مجاز خارج است.`); }
    return { id: item.id, name: item.name, before: item.priceInCents, amount, version: item.updatedAt.toISOString() };
  });
  if (!rows.some(row => row.before !== row.amount)) throw new PriceChangeError("قیمت هیچ آیتمی تغییر نمی‌کند.");
  return rows;
}

function seal(payload: unknown) {
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (!secret || secret.length < 32) throw new PriceChangeError("امضای پیش‌نمایش در سرور در دسترس نیست.");
  return createHmac("sha256", secret).update(JSON.stringify(["menu-price-command", payload])).digest("hex");
}

export async function findPriceCommandTargets(slug: string, text: string) {
  const { restaurant } = await priceAccess(slug);
  const { currency } = await prisma.restaurant.findUniqueOrThrow({ where: { id: restaurant.id }, select: { currency: true } });
  const command = typeof text === "string" ? parseMenuPriceCommand(text, currency) : null;
  if (!command) return { error: commandError };
  const where = { restaurantId: restaurant.id };
  const options = command.kind === "item"
    ? await prisma.menuItem.findMany({ where, select: { ...candidateFields, category: { select: { name: true } } }, orderBy: { name: "asc" } })
    : await prisma.category.findMany({ where, select: candidateFields, orderBy: { name: "asc" } });
  const matches = options.filter(option => matchesPriceCommand(command, option.name));
  if (!matches.length) return { error: "آیتم یا دسته‌ای با این نام پیدا نشد." };
  if (matches.length > 30) return { error: "نام دقیق‌تری وارد کنید تا گزینه‌ها محدود شوند." };
  return { targets: matches };
}

export async function previewPriceCommand(slug: string, text: string, target: string) {
  const { restaurant, user } = await priceAccess(slug);
  const { currency } = await prisma.restaurant.findUniqueOrThrow({ where: { id: restaurant.id }, select: { currency: true } });
  const command = typeof text === "string" ? parseMenuPriceCommand(text, currency) : null;
  if (!command || !z.cuid().safeParse(target).success) return { error: commandError };
  try {
    const rows = await pricePlan(prisma, restaurant.id, command, target);
    const expiresAt = Date.now() + lifetime;
    return { currency, rows, expiresAt, proof: seal([restaurant.id, user.id, currency, command, target, expiresAt, rows]) };
  } catch (error) {
    if (error instanceof PriceChangeError) return { error: error.message };
    throw error;
  }
}

export async function applyPriceCommand(slug: string, input: { text: string; target: string; expiresAt: number; proof: string }) {
  const access = await priceAccess(slug);
  const parsed = z.object({ text: z.string().max(180), target: z.cuid(), expiresAt: z.number().int(), proof: z.string().regex(/^[a-f0-9]{64}$/) }).safeParse(input);
  if (!parsed.success || parsed.data.expiresAt <= Date.now() || parsed.data.expiresAt > Date.now() + lifetime) return { error: "پیش‌نمایش تازه بگیرید." };
  const { text, target, expiresAt, proof } = parsed.data;
  try {
    const count = await prisma.$transaction(async tx => {
      await assertStaffPermission(access, "menu", tx);
      const { currency } = await tx.restaurant.findUniqueOrThrow({ where: { id: access.restaurant.id }, select: { currency: true } });
      const command = parseMenuPriceCommand(text, currency);
      if (!command) throw new PriceChangeError(commandError);
      const rows = await pricePlan(tx, access.restaurant.id, command, target);
      const current = seal([access.restaurant.id, access.user.id, currency, command, target, expiresAt, rows]);
      if (!timingSafeEqual(Buffer.from(current, "hex"), Buffer.from(proof, "hex"))) throw new PriceChangeError("قیمت یا دسته‌بندی عوض شده است. پیش‌نمایش تازه بگیرید.");
      const changes = rows.filter(row => row.amount !== row.before);
      for (const row of changes) {
        const result = await tx.menuItem.updateMany({ where: { id: row.id, restaurantId: access.restaurant.id, updatedAt: new Date(row.version) }, data: { priceInCents: row.amount } });
        if (!result.count) throw new PriceChangeError("قیمت تغییر کرده است. پیش‌نمایش تازه بگیرید.");
      }
      await tx.auditLog.create({ data: { restaurantId: access.restaurant.id, actorUserId: access.user.id, action: "menu.price_command_applied",
        entityId: target, entityType: command.kind === "category" ? "Category" : "MenuItem",
        metadata: { changes: changes.map(({ id, before, amount }) => ({ id, before, amount })) },
      } });
      return changes.length;
    }, { isolationLevel: "Serializable", timeout: 15_000 });
    revalidatePath(`/dashboard/${access.restaurant.slug}/menu`);
    revalidatePath(`/m/${access.restaurant.slug}/[menuSlug]`, "page");
    return { count };
  } catch (error) {
    if (error instanceof PriceChangeError) return { error: error.message };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "قیمت هم‌زمان تغییر کرده است. پیش‌نمایش تازه بگیرید." };
    throw error;
  }
}
