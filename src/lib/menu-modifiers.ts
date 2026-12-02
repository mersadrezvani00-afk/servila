import { z } from "zod";
import { foodInfoSchema } from "@/lib/menu-food-info";

export const MAX_MODIFIER_GROUPS = 8;
export const MAX_MODIFIER_OPTIONS = 20;
export const MAX_ITEM_PRICE = 100_000_000;
export const MAX_ORDER_AMOUNT = 2_147_483_647;

const moneySchema = z.number().int().min(0).max(MAX_ITEM_PRICE);
const modifierOptionSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1).max(80),
  priceInCents: moneySchema,
  isAvailable: z.boolean(),
  foodInfo: foodInfoSchema.optional(),
}).strict();

export const modifierGroupsSchema = z.array(z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1).max(80),
  minSelections: z.number().int().min(0).max(MAX_MODIFIER_OPTIONS),
  maxSelections: z.number().int().min(1).max(MAX_MODIFIER_OPTIONS),
  options: z.array(modifierOptionSchema).min(1).max(MAX_MODIFIER_OPTIONS),
}).strict()).max(MAX_MODIFIER_GROUPS).superRefine((groups, ctx) => {
  const ids = new Set<string>();
  for (const [index, group] of groups.entries()) {
    const fail = (message: string) => ctx.addIssue({ code: "custom", path: [index], message });
    if (ids.has(group.id)) fail("شناسه گروه‌ها باید متفاوت باشد.");
    ids.add(group.id);
    if (group.minSelections > group.maxSelections || group.maxSelections > group.options.length) {
      fail("حداقل و حداکثر انتخاب باید با تعداد گزینه‌ها سازگار باشد.");
    }
    if (group.minSelections > group.options.filter((option) => option.isAvailable).length) {
      fail("برای گروه اجباری، گزینه موجود به تعداد حداقل انتخاب لازم است.");
    }
    const optionIds = new Set<string>();
    for (const option of group.options) {
      if (optionIds.has(option.id)) fail("شناسه گزینه‌ها در هر گروه باید متفاوت باشد.");
      optionIds.add(option.id);
    }
  }
});

export type ModifierGroup = z.infer<typeof modifierGroupsSchema>[number];
export type ModifierSelection = { groupId: string; optionId: string };
export type ModifierSnapshot = {
  version: 1;
  basePriceInCents: number;
  options: Array<ModifierSelection & { groupName: string; optionName: string; priceInCents: number }>;
};

const selectionsSchema = z.array(z.object({
  groupId: z.string().uuid(),
  optionId: z.string().uuid(),
}).strict()).max(MAX_MODIFIER_GROUPS * MAX_MODIFIER_OPTIONS);

// Optional additions preserve the old { id, quantity } cart contract.
export const modifierCartLineSchema = z.object({
  id: z.string().cuid(),
  quantity: z.coerce.number().int().min(1).max(99),
  selections: selectionsSchema.default([]),
  expectedUnitPriceInCents: moneySchema.optional(),
});
export type ModifierCartEntry = z.infer<typeof modifierCartLineSchema>;
export const modifierCartSchema = z.array(modifierCartLineSchema).min(1).max(50);

export class ModifierValidationError extends Error {
  constructor(message: string, readonly code = "ORD_210") {
    super(message);
    this.name = "ModifierValidationError";
  }
}

// Null is a legacy item, but malformed stored config must fail closed, not become free.
export function readModifierGroups(value: unknown): ModifierGroup[] {
  if (value == null) return [];
  const result = modifierGroupsSchema.safeParse(value);
  if (!result.success) throw new ModifierValidationError("تنظیمات سایز و افزودنی این آیتم معتبر نیست؛ با رستوران تماس بگیرید.");
  return result.data;
}

export function validateModifierPrices(basePrice: number, groups: ModifierGroup[]) {
  const maximum = groups.reduce((sum, group) => sum + group.options
    .map((option) => option.priceInCents).sort((a, b) => b - a)
    .slice(0, group.maxSelections).reduce((total, price) => total + price, 0), basePrice);
  if (!Number.isInteger(basePrice) || basePrice < 0 || maximum > MAX_ITEM_PRICE) {
    throw new ModifierValidationError("مبلغ پایه و افزودنی‌ها از سقف مجاز بیشتر است.");
  }
}

export function modifierLineKey(id: string, selections: ModifierSelection[] = []) {
  const keys = selections.map((entry) => `${entry.groupId}:${entry.optionId}`).sort();
  return keys.length ? `${id}|${keys.join("|")}` : id;
}

export function modifierStartingPrice(basePrice: number, config: unknown) {
  return readModifierGroups(config).reduce((sum, group) => sum + group.options
    .filter((option) => option.isAvailable).map((option) => option.priceInCents)
    .sort((a, b) => a - b).slice(0, group.minSelections).reduce((total, price) => total + price, 0), basePrice);
}

export function resolveModifiers(basePrice: number, config: unknown, input: unknown = []) {
  const groups = readModifierGroups(config);
  validateModifierPrices(basePrice, groups);
  const parsed = selectionsSchema.safeParse(input);
  if (!parsed.success) throw new ModifierValidationError("انتخاب سایز و افزودنی‌ها معتبر نیست.");
  const selections = parsed.data;
  const selectedKeys = new Set<string>();
  for (const selection of selections) {
    const key = `${selection.groupId}:${selection.optionId}`;
    if (selectedKeys.has(key)) throw new ModifierValidationError("یک گزینه را نمی‌توان دوبار انتخاب کرد.");
    selectedKeys.add(key);
    const group = groups.find((entry) => entry.id === selection.groupId);
    const option = group?.options.find((entry) => entry.id === selection.optionId);
    if (!option?.isAvailable) throw new ModifierValidationError("یکی از گزینه‌ها تغییر کرده یا ناموجود است. آیتم را دوباره انتخاب کنید.");
  }
  const snapshot: ModifierSnapshot = { version: 1, basePriceInCents: basePrice, options: [] };
  for (const group of groups) {
    const selected = group.options.filter((option) => selectedKeys.has(`${group.id}:${option.id}`));
    if (selected.length < group.minSelections || selected.length > group.maxSelections) {
      const min = group.minSelections.toLocaleString("fa-IR");
      const max = group.maxSelections.toLocaleString("fa-IR");
      throw new ModifierValidationError(`برای «${group.name}» ${group.minSelections === group.maxSelections ? `دقیقاً ${min}` : `بین ${min} و ${max}`} گزینه انتخاب کنید.`);
    }
    for (const option of selected) snapshot.options.push({
      groupId: group.id, optionId: option.id, groupName: group.name,
      optionName: option.name, priceInCents: option.priceInCents,
    });
  }
  const unitPriceInCents = snapshot.options.reduce((sum, option) => sum + option.priceInCents, basePrice);
  const summary = groups.flatMap((group) => {
    const options = snapshot.options.filter((option) => option.groupId === group.id);
    return options.length ? [`${group.name}: ${options.map((option) => option.optionName).join("، ")}`] : [];
  }).join(" · ");
  return { unitPriceInCents, snapshot, summary, selections };
}

export type ModifierCartLine = {
  key: string;
  id: string;
  name: string;
  quantity: number;
  priceInCents: number;
  selections: ModifierSelection[];
  summary: string;
};

export function makeModifierCartLine(
  item: { id: string; name: string; priceInCents: number; modifierGroups?: unknown },
  selections: ModifierSelection[] = [],
  quantity = 1,
): ModifierCartLine {
  const resolved = resolveModifiers(item.priceInCents, item.modifierGroups, selections);
  return { key: modifierLineKey(item.id, resolved.selections), id: item.id, name: item.name,
    quantity, priceInCents: resolved.unitPriceInCents, selections: resolved.selections, summary: resolved.summary };
}

export function mergeModifierCartLine(cart: ModifierCartLine[], selected: ModifierCartLine, editKey?: string) {
  const quantity = editKey ? cart.find((line) => line.key === editKey)?.quantity ?? 1 : 1;
  const remaining = editKey ? cart.filter((line) => line.key !== editKey) : cart;
  const existing = remaining.find((line) => line.key === selected.key);
  if (existing && existing.quantity + quantity > 99) throw new ModifierValidationError("حداکثر تعداد هر ترکیب ۹۹ عدد است؛ تعداد را قبل از تغییر انتخاب‌ها کاهش دهید.");
  if (!existing && remaining.length >= 50) throw new ModifierValidationError("حداکثر ۵۰ ردیف در سبد قابل ثبت است.");
  return existing
    ? remaining.map((line) => line.key === selected.key ? { ...selected, quantity: line.quantity + quantity } : line)
    : [...remaining, { ...selected, quantity }];
}

type CartMenuItem = Parameters<typeof makeModifierCartLine>[0] & { isAvailable?: boolean };

export type RestoredCartChange =
  | { kind: "removed"; sourceKey: string; id: string; name: string; summary: string; reason: "item" | "options" }
  | { kind: "updated"; sourceKey: string; lineKey: string; previousPrice?: number; currentPrice: number; previousSummary: string; optionsRemoved: boolean };

function restoreCart(value: unknown, items: Map<string, CartMenuItem>, reviewChanges: boolean) {
  const lines = new Map<string, ModifierCartLine>();
  const changes = new Map<string, RestoredCartChange>();
  if (!Array.isArray(value)) return { lines: [], changes: [] };

  for (const entry of value.slice(0, 50)) {
    const parsed = modifierCartLineSchema.safeParse(entry);
    if (!parsed.success) continue;
    const { id, selections, quantity } = parsed.data;
    const item = items.get(id);
    const sourceKey = modifierLineKey(id, selections);
    const snapshot = entry as Partial<ModifierCartLine>;
    const name = item?.name ?? (typeof snapshot.name === "string" ? snapshot.name.slice(0, 160) : "");
    const summary = typeof snapshot.summary === "string" ? snapshot.summary.slice(0, 1000) : "";
    const removed = (reason: "item" | "options") => {
      if (reviewChanges) changes.set(sourceKey, { kind: "removed", sourceKey, id, name, summary, reason });
    };
    if (!item || (reviewChanges && item.isAvailable === false)) {
      removed("item");
      continue;
    }
    try {
      const groups = reviewChanges ? readModifierGroups(item.modifierGroups) : [];
      const kept = reviewChanges ? selections.filter(selection => groups.some(group => group.id === selection.groupId &&
        group.options.some(option => option.id === selection.optionId && option.isAvailable),
      )) : selections;
      const line = makeModifierCartLine(item, kept, quantity);
      const previous = lines.get(line.key);
      lines.set(line.key, previous ? { ...line, quantity: Math.min(99, previous.quantity + line.quantity) } : line);
      if (reviewChanges) {
        const previousPrice = moneySchema.safeParse(snapshot.priceInCents ?? parsed.data.expectedUnitPriceInCents);
        const optionsRemoved = kept.length < selections.length;
        const priceChanged = previousPrice.success && previousPrice.data !== line.priceInCents;
        if (priceChanged || optionsRemoved) changes.set(sourceKey, {
          kind: "updated", sourceKey, lineKey: line.key, currentPrice: line.priceInCents,
          previousPrice: priceChanged ? previousPrice.data : undefined, previousSummary: summary, optionsRemoved,
        });
      }
    } catch {
      removed("options");
    }
  }
  return { lines: [...lines.values()], changes: [...changes.values()] };
}

// The menu remains the source of truth. Saved names and amounts are used only for change notices.
export function reviewModifierCart(value: unknown, items: Map<string, CartMenuItem>) {
  return restoreCart(value, items, true);
}

export function restoreModifierCart(value: unknown, items: Map<string, CartMenuItem>) {
  return restoreCart(value, items, false).lines;
}
