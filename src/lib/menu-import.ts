import "server-only";

import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";

import { MENU_IMPORT_CELL_LIMIT, MENU_IMPORT_COLUMN_LIMIT, MENU_IMPORT_ROW_LIMIT } from "@/lib/menu-import-file";
import { MAX_ITEM_PRICE, modifierGroupsSchema, readModifierGroups, validateModifierPrices, type ModifierGroup } from "@/lib/menu-modifiers";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { assertRestaurantPlanLimit } from "@/lib/plan-limits";
import { parseShiftMoney } from "@/lib/pos-shifts";
import { prisma } from "@/lib/prisma";
import { normalizeMenuSearch } from "@/lib/public-menu";
import { toSafeSlug } from "@/lib/slug";
import { assertStaffPermission } from "@/lib/staff-permissions";
import type { RestaurantAccess } from "@/lib/tenant";

const id = z.string().cuid();
const slugSchema = z.string().max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const nameSchema = z.string().trim().min(2).max(120);
const priceSchema = z.number().int().min(0).max(MAX_ITEM_PRICE);
const version = z.string().datetime();

export const menuImportRowsSchema = z.array(z.object({
  line: z.number().int().min(1).max(1_048_576),
  cells: z.array(z.string().max(MENU_IMPORT_CELL_LIMIT)).max(MENU_IMPORT_COLUMN_LIMIT),
  issue: z.string().max(200).optional(),
}).strict()).min(2).max(MENU_IMPORT_ROW_LIMIT + 1).refine(rows => rows.every((row, index) => index === 0 || row.line > rows[index - 1].line));

const categorySnapshot = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("existing"), id, name: z.string(), slug: z.string(), version }),
  z.object({ kind: z.literal("new"), name: nameSchema, slug: slugSchema }),
]);
const changesSchema = z.array(z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("update"), id, version, oldPrice: priceSchema, price: priceSchema }),
  z.object({ kind: z.literal("create"), name: nameSchema, slug: slugSchema, description: z.string().max(1000),
    price: priceSchema, isAvailable: z.boolean(), modifiers: modifierGroupsSchema, category: categorySnapshot,
  }),
])).min(1).max(MENU_IMPORT_ROW_LIMIT);
type Change = z.infer<typeof changesSchema>[number];
type CategorySnapshot = z.infer<typeof categorySnapshot>;
type Status = "create" | "update" | "unchanged" | "duplicate" | "error";

export type MenuImportPreviewRow = { line: number; status: Status; name: string; category?: string; oldPrice?: number; price?: number; message?: string;
  description?: string; isAvailable?: boolean; modifiers?: ModifierGroup[] };
export type MenuImportPreview = { rows: MenuImportPreviewRow[]; currency: string; batchId?: string };
export type MenuImportResult = { created: number; updated: number; categories: number; alreadyApplied: boolean };

class MenuImportError extends Error {
  constructor(message: string, readonly status: "duplicate" | "error" = "error") { super(message); }
}

const columnNames = {
  id: ["id", "شناسه", "شناسه آیتم"], slug: ["slug", "نامک"], name: ["name", "نام", "نام آیتم"],
  categoryName: ["categoryName", "دسته", "نام دسته"], categorySlug: ["categorySlug", "نامک دسته"],
  priceInCents: ["priceInCents", "قیمت در کوچک‌ترین واحد"], price: ["price", "قیمت"], currency: ["currency", "واحد پول"],
  isAvailable: ["isAvailable", "وضعیت", "موجود"], description: ["description", "توضیح", "توضیحات"],
  modifierGroups: ["modifierGroups"], addons: ["addons", "افزودنی‌ها", "افزودنی"],
};
type Column = keyof typeof columnNames;
const aliases = new Map(Object.entries(columnNames).flatMap(([key, values]) => values.map(value => [normalizeMenuSearch(value), key as Column] as const)));
const currencyAliases = new Map([["تومان", "TOMAN"], ["ریال", "IRR"], ["دلار", "USD"]]);

function checked<Schema extends z.ZodTypeAny>(schema: Schema, value: unknown, message: string): z.output<Schema> {
  const result = schema.safeParse(value);
  if (!result.success) throw new MenuImportError(message);
  return result.data;
}

function rowPrice(minor: string, display: string, currency: string) {
  if (!minor && !display) throw new MenuImportError("قیمت وارد نشده است.");
  if (minor && display) throw new MenuImportError("قیمت را فقط در یکی از دو ستون قیمت قرار دهید.");
  return checked(priceSchema, parseShiftMoney(minor || display, minor ? "IRR" : currency), "قیمت معتبر نیست یا از سقف مجاز بیشتر است.");
}

function rowStatus(value: string) {
  const normalized = normalizeMenuSearch(value).replace(/[۰٠]/g, "0").replace(/[۱١]/g, "1");
  if (["", "true", "1", "فعال", "موجود", "بله"].includes(normalized)) return true;
  if (["false", "0", "غیرفعال", "ناموجود", "خیر"].includes(normalized)) return false;
  throw new MenuImportError("وضعیت را «موجود» یا «ناموجود» وارد کنید.");
}

function rowModifiers(json: string, addons: string, currency: string, price: number): ModifierGroup[] {
  if (json && addons) throw new MenuImportError("افزودنی را فقط در یکی از ستون‌های افزودنی‌ها یا modifierGroups وارد کنید.");
  try {
    const options = addons ? addons.split(/[|؛]/).map(value => {
      const [name, amount, extra] = value.split("=").map(field => field.trim());
      if (!name || !amount || extra !== undefined) throw new Error("Invalid addon format");
      return { id: randomUUID(), name, priceInCents: rowPrice("", amount, currency), isAvailable: true };
    }) : [];
    if (new Set(options.map(option => normalizeMenuSearch(option.name))).size !== options.length) throw new Error("Duplicate addon");
    const groups = json ? readModifierGroups(JSON.parse(json)) : options.length
      ? readModifierGroups([{ id: randomUUID(), name: "افزودنی", minSelections: 0, maxSelections: options.length, options }]) : [];
    validateModifierPrices(price, groups);
    return groups;
  } catch {
    throw new MenuImportError("افزودنی یا مبلغ آن درست نیست. از قالب «نام=مبلغ | نام=مبلغ» استفاده کنید.");
  }
}

type Category = { id: string; name: string; slug: string; updatedAt: Date };
const itemNameKey = (category: string, name: string) => `${category}:${normalizeMenuSearch(name)}`;
function resolveCategory(categories: Category[], label: string, requestedSlug: string): CategorySnapshot {
  const name = label ? checked(nameSchema, label, "نام دسته باید بین ۲ و ۱۲۰ نویسه باشد.") : "";
  const outputSlug = requestedSlug ? checked(slugSchema, requestedSlug, "نامک دسته باید حروف انگلیسی، رقم یا خط تیره داشته باشد.") : "";
  if (!name && !outputSlug) throw new MenuImportError("نام دسته را وارد کنید.");
  const normalized = normalizeMenuSearch(name);
  const matches = outputSlug ? categories.filter(category => category.slug === outputSlug) : categories.filter(category => normalizeMenuSearch(category.name) === normalized);
  if (matches.length > 1) throw new MenuImportError("چند دسته این نام را دارند. نامک دسته را در فایل مشخص کنید.");
  const category = matches[0];
  if (category) {
    if (name && normalizeMenuSearch(category.name) !== normalized) throw new MenuImportError("نام و نامک واردشده به یک دسته تعلق ندارند.");
    return { kind: "existing", id: category.id, name: category.name, slug: category.slug, version: category.updatedAt.toISOString() };
  }
  if (!name) throw new MenuImportError("دسته پیدا نشد. برای ایجاد دستهٔ تازه نام آن را وارد کنید.");
  if (outputSlug && categories.some(category => normalizeMenuSearch(category.name) === normalized)) throw new MenuImportError("این دسته با نامک دیگری در منو وجود دارد.", "duplicate");
  const newSlug = outputSlug || toSafeSlug(name, "category").slice(0, 80).replace(/-$/, "");
  if (categories.some(category => category.slug === newSlug)) throw new MenuImportError("این نامک دسته تکراری است. نامک دیگری تعیین کنید.", "duplicate");
  return { kind: "new", name, slug: newSlug };
}

type Draft = { row: MenuImportPreviewRow; change?: Change; keys: string[] };

export async function previewRestaurantMenuImport(access: RestaurantAccess, rows: z.infer<typeof menuImportRowsSchema>): Promise<MenuImportPreview> {
  const restaurantId = access.restaurant.id;
  const [header, ...body] = rows;
  const columns = header.cells.map(text => aliases.get(normalizeMenuSearch(text)));
  const used = columns.filter(column => column !== undefined);
  if (header.issue || new Set(used).size !== used.length || (!used.includes("price") && !used.includes("priceInCents"))) {
    throw new MenuImportError("ردیف اول باید عنوان ستون‌ها و یکی از ستون‌های قیمت را داشته باشد. عنوان‌های تکراری را حذف کنید.");
  }

  const [restaurant, categories, items] = await Promise.all([
    prisma.restaurant.findUniqueOrThrow({ where: { id: restaurantId }, select: { currency: true } }),
    prisma.category.findMany({ where: { restaurantId }, select: { id: true, name: true, slug: true, updatedAt: true } }),
    prisma.menuItem.findMany({ where: { restaurantId }, select: { id: true, name: true, slug: true, priceInCents: true, modifierGroups: true, updatedAt: true, category: { select: { slug: true, name: true } } } }),
  ]);
  const { currency } = restaurant;
  const byId = new Map(items.map(item => [item.id, item]));
  const usedSlugs = new Set(items.map(item => item.slug));
  const usedNames = new Set(items.map(item => itemNameKey(item.category.slug, item.name)));

  const drafts = body.map(({ line, cells, issue }): Draft => {
    const read = (name: Column) => (cells[columns.indexOf(name)] ?? "").trim();
    const label = read("name"), itemId = read("id");
    try {
      if (issue) throw new MenuImportError(issue);
      if (cells.slice(columns.length).some(cell => cell.trim())) throw new MenuImportError("تعداد خانه‌های ردیف از سربرگ بیشتر است.");
      const suppliedCurrency = read("currency");
      const currencyAlias = currencyAliases.get(suppliedCurrency);
      if (suppliedCurrency && (currencyAlias ?? suppliedCurrency.toUpperCase()) !== currency) throw new MenuImportError("واحد پول فایل با واحد پول رستوران یکسان نیست.");
      const price = rowPrice(read("priceInCents"), read("price"), currency);
      if (itemId) {
        const existing = byId.get(itemId);
        if (!existing) throw new MenuImportError("شناسهٔ آیتم در منوی این رستوران پیدا نشد.");
        validateModifierPrices(price, readModifierGroups(existing.modifierGroups));
        const status = price === existing.priceInCents ? "unchanged" : "update";
        return { row: { line, status, name: existing.name, category: existing.category.name, oldPrice: existing.priceInCents, price },
          change: status === "update" ? { kind: "update", id: existing.id, version: existing.updatedAt.toISOString(), oldPrice: existing.priceInCents, price } : undefined, keys: [`id:${existing.id}`] };
      }

      const name = checked(nameSchema, label, "نام آیتم باید بین ۲ و ۱۲۰ نویسه باشد.");
      const category = resolveCategory(categories, read("categoryName"), read("categorySlug"));
      const itemSlug = read("slug") || toSafeSlug(name, "item").slice(0, 80).replace(/-$/, "");
      checked(slugSchema, itemSlug, "نامک آیتم معتبر نیست.");
      const nameKey = itemNameKey(category.slug, name);
      if (usedSlugs.has(itemSlug) || usedNames.has(nameKey)) throw new MenuImportError("این آیتم در منو وجود دارد. برای تغییر قیمت شناسهٔ آن را وارد کنید.", "duplicate");
      const description = checked(z.string().max(1000), read("description"), "توضیح آیتم حداکثر ۱۰۰۰ نویسه است.");
      const isAvailable = rowStatus(read("isAvailable"));
      const modifiers = rowModifiers(read("modifierGroups"), read("addons"), currency, price);
      return { row: { line, status: "create", name, category: category.name, price, description, isAvailable, modifiers, message: category.kind === "new" ? "دستهٔ تازه نیز ساخته می‌شود." : undefined },
        change: { kind: "create", name, slug: itemSlug, price, description, isAvailable, modifiers, category },
        keys: [`slug:${itemSlug}`, `name:${nameKey}`] };
    } catch (error) {
      return { row: { line, status: error instanceof MenuImportError ? error.status : "error", name: label || "—", message: error instanceof MenuImportError ? error.message : "قیمت با تنظیمات آیتم سازگار نیست." }, keys: [] };
    }
  });

  const keyCounts = new Map<string, number>(), categoryNames = new Map<string, Set<string>>();
  for (const { keys, change } of drafts) {
    for (const key of keys) keyCounts.set(key, (keyCounts.get(key) ?? 0) + 1);
    if (change?.kind === "create" && change.category.kind === "new") {
      const names = categoryNames.get(change.category.slug) ?? new Set<string>();
      names.add(normalizeMenuSearch(change.category.name));
      categoryNames.set(change.category.slug, names);
    }
  }
  for (const draft of drafts) {
    const categoryConflict = draft.change?.kind === "create" && (categoryNames.get(draft.change.category.slug)?.size ?? 0) > 1;
    if (!categoryConflict && !draft.keys.some(key => (keyCounts.get(key) ?? 0) > 1)) continue;
    draft.row = { ...draft.row, status: "duplicate", message: categoryConflict ? "نامک یکسان برای نام‌های متفاوت دسته وارد شده است." : "این آیتم در چند ردیف فایل تکرار شده است." };
    draft.change = undefined;
  }
  const preview: MenuImportPreview = { rows: drafts.map(draft => draft.row), currency };
  const changes = drafts.flatMap(draft => draft.change ? [draft.change] : []);
  if (!changes.length || preview.rows.some(row => row.status === "error" || row.status === "duplicate")) return preview;
  const batch = await prisma.menuImportBatch.create({ data: { restaurantId, actorUserId: access.user.id, currency, changes, expiresAt: new Date(Date.now() + 30 * 60_000) }, select: { id: true } });
  return { ...preview, batchId: batch.id };
}

function resultFor(changes: Change[], alreadyApplied: boolean): MenuImportResult {
  const creates = changes.filter(change => change.kind === "create");
  return { created: creates.length, updated: changes.length - creates.length,
    categories: new Set(creates.filter(change => change.category.kind === "new").map(change => change.category.slug)).size, alreadyApplied };
}

export async function applyRestaurantMenuImport(access: RestaurantAccess, batchId: string): Promise<MenuImportResult> {
  const restaurantId = access.restaurant.id, actorUserId = access.user.id;
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM "Restaurant" WHERE id=${restaurantId} FOR UPDATE`;
        await assertStaffPermission(access, "menu", tx);
        await assertRestaurantPlanFeature(tx, restaurantId, "menuSettings");
        const batch = await tx.menuImportBatch.findFirst({ where: { id: batchId, restaurantId, actorUserId } });
        if (!batch) throw new MenuImportError("پیش‌نمایش برای این کاربر یا رستوران پیدا نشد.");
        const changes = checked(changesSchema, batch.changes, "پیش‌نمایش معتبر نیست. فایل را دوباره بررسی کنید.");
        if (batch.appliedAt) return resultFor(changes, true);
        if (batch.expiresAt <= new Date()) throw new MenuImportError("مهلت پیش‌نمایش پایان یافت. فایل را دوباره بررسی کنید.");
        const restaurant = await tx.restaurant.findUniqueOrThrow({ where: { id: restaurantId }, select: { currency: true } });
        if (restaurant.currency !== batch.currency) throw new MenuImportError("واحد پول رستوران تغییر کرده است. پیش‌نمایش تازه بگیرید.");
        const claimed = await tx.menuImportBatch.updateMany({ where: { id: batch.id, appliedAt: null }, data: { appliedAt: new Date() } });
        if (claimed.count !== 1) return resultFor(changes, true);

        const creates = changes.filter(change => change.kind === "create");
        const categoryRefs = [...new Map(creates.map(change => [change.category.slug, change.category])).values()];
        await assertRestaurantPlanLimit(tx, restaurantId, "categories", null, categoryRefs.filter(category => category.kind === "new").length);
        await assertRestaurantPlanLimit(tx, restaurantId, "menuItems", null, creates.length);

        const categoryIds = new Map<string, string>();
        for (const category of categoryRefs) {
          const stored = category.kind === "new" ? await tx.category.create({ data: { restaurantId, name: category.name, slug: category.slug }, select: { id: true } })
            : await tx.category.findFirst({ where: { id: category.id, restaurantId, updatedAt: new Date(category.version) }, select: { id: true } });
          if (!stored) throw new MenuImportError("یکی از دسته‌ها بعد از پیش‌نمایش تغییر کرده است. فایل را دوباره بررسی کنید.");
          categoryIds.set(category.slug, stored.id);
        }
        if (creates.length) {
          const existing = await tx.menuItem.findMany({ where: { restaurantId, categoryId: { in: [...categoryIds.values()] } }, select: { name: true, categoryId: true } });
          const existingNames = new Set(existing.map(item => itemNameKey(item.categoryId, item.name)));
          if (creates.some(item => existingNames.has(itemNameKey(categoryIds.get(item.category.slug)!, item.name)))) throw new MenuImportError("پس از پیش‌نمایش، آیتم هم‌نام در همان دسته ثبت شده است.");
          await tx.menuItem.createMany({ data: creates.map(item => ({ restaurantId, categoryId: categoryIds.get(item.category.slug)!, name: item.name, slug: item.slug,
            priceInCents: item.price, description: item.description || null, isAvailable: item.isAvailable, modifierGroups: item.modifiers })) });
        }
        for (const change of changes) {
          if (change.kind !== "update") continue;
          const updated = await tx.menuItem.updateMany({ where: { id: change.id, restaurantId, updatedAt: new Date(change.version), priceInCents: change.oldPrice }, data: { priceInCents: change.price } });
          if (updated.count !== 1) throw new MenuImportError("یکی از آیتم‌ها بعد از پیش‌نمایش تغییر کرده است. فایل را دوباره بررسی کنید.");
        }

        const result = resultFor(changes, false);
        await tx.auditLog.create({ data: { restaurantId, actorUserId, action: "menu.import_applied", entityType: "MenuImportBatch", entityId: batch.id,
          metadata: { created: result.created, updated: result.updated, categories: result.categories } } });
        return result;
      }, { isolationLevel: "Serializable", timeout: 20_000 });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034" && attempt < 2) continue;
      throw error;
    }
  }
}

export function menuImportErrorMessage(error: unknown) {
  if (error instanceof MenuImportError) return error.message;
  if (error instanceof Error && error.message.startsWith("Plan limit reached")) return "تعداد آیتم یا دسته از ظرفیت پلن بیشتر است.";
  if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2002" || error.code === "P2034")) return "منو هم‌زمان تغییر کرده است. فایل را دوباره پیش‌نمایش کنید.";
  return "ورود گروهی انجام نشد. پیش‌نمایش را دوباره بررسی کنید.";
}
