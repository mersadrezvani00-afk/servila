import { MENU_IMPORT_ROW_LIMIT, type MenuImportFileRow } from "./menu-import-file";

export const MENU_DRAFT_TEXT_LIMIT = 30_000;
export const DEFAULT_DRAFT_CATEGORY = "منوی اصلی";

export type MenuDraftRow = {
  line: number;
  name: string;
  category: string;
  price: string;
  currency: string;
};

const digit = String.raw`[0-9۰-۹٠-٩]`;
const amount = String.raw`(?:${digit}{1,3}(?:[ \u00a0]${digit}{3})+|${digit}+(?:[.,٬٫،]${digit}+)*)`;
const unit = String.raw`تومان|ریال|دلار|toman|irr|usd`;
const trailingPrice = new RegExp(String.raw`^(.+?)(?:\s+|\s*[:：|–—]\s*)(${amount})(?:\s*(${unit}))?$`, "i");
const leadingPrice = new RegExp(String.raw`^(${amount})(?:\s*(${unit}))?\s+(.+)$`, "i");
const explicitHeading = /^(?:#{1,6}\s+(.+)|([^:：]+)[:：])$/u;
const currencyNames: Record<string, string> = { تومان: "TOMAN", ریال: "IRR", دلار: "USD" };

function cleanLine(value: string) {
  return value.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, "").trim().replace(/^[•●▪◦]\s*/u, "");
}

type RecognizedLine = { text: string; words: { text: string; confidence: number }[] };

export function uncertainMenuPriceLines(lines: RecognizedLine[]) {
  return lines.filter(line => line.words.some(word => /[0-9۰-۹٠-٩]/u.test(word.text) && word.confidence < 75)).map(line => cleanLine(line.text));
}

export function parseMenuDraft(text: string, defaultCategory = DEFAULT_DRAFT_CATEGORY, uncertainPrices: string[] = []): MenuDraftRow[] {
  if (text.length > MENU_DRAFT_TEXT_LIMIT) throw new Error("متن منو بیش از ۳۰٬۰۰۰ نویسه است.");
  const rows: MenuDraftRow[] = [];
  const review = new Set(uncertainPrices);
  let category = defaultCategory.trim() || DEFAULT_DRAFT_CATEGORY;

  for (const [index, raw] of text.split(/\r?\n/).entries()) {
    const entry = cleanLine(raw);
    if (!entry) continue;
    const heading = explicitHeading.exec(entry);
    if (heading) {
      category = (heading[1] ?? heading[2]).trim();
      continue;
    }

    const trailing = trailingPrice.exec(entry);
    const leading = trailing ? null : leadingPrice.exec(entry);
    const name = (trailing?.[1] ?? leading?.[3] ?? entry).trim().replace(/\s*[-–—|:：]+$/u, "").trim();
    const currency = trailing?.[3] ?? leading?.[2] ?? "";
    const price = review.has(entry) ? "" : (trailing?.[2] ?? leading?.[1] ?? "").replace(/،/gu, "٬");
    rows.push({ line: index + 1, name, category, price, currency: currencyNames[currency] ?? currency.toUpperCase() });
    if (rows.length > MENU_IMPORT_ROW_LIMIT) throw new Error("در هر بار حداکثر ۲۵۰ آیتم می‌توانید وارد کنید.");
  }

  return rows;
}

export function menuDraftImportRows(rows: MenuDraftRow[]): MenuImportFileRow[] {
  return [
    { line: 1, cells: ["نام", "دسته", "قیمت", "واحد پول"] },
    ...rows.map(({ name, category, price, currency }, index) => ({ line: index + 2, cells: [name, category, price, currency] })),
  ];
}
