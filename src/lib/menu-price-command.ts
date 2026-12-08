import { toLatinDigits } from "./mobile-phone";
import { normalizeMenuSearch } from "./menu-search";
import { parseShiftMoney } from "./pos-shifts";

export type MenuPriceCommand =
  | { kind: "item"; name: string; amount: number }
  | { kind: "category"; name: string; percent: number };

export function parseMenuPriceCommand(text: string, currency: string): MenuPriceCommand | null {
  const value = toLatinDigits(text.trim().replace(/[،.!؟]+$/u, "")).replace(/[يى]/g, "ی").replace(/ك/g, "ک");
  if (value.length > 180) return null;
  const percent = /^قیمت\s+(.+?)\s+(\d{1,3})\s*(?:درصد|٪|%)\s+(افزایش|کاهش)(?:\s+بده)?$/u.exec(value);
  if (percent) {
    const points = Number(percent[2]);
    if (points < 1 || points > 100) return null;
    return { kind: "category", name: percent[1], percent: percent[3] === "افزایش" ? points : -points };
  }
  const fixed = /^قیمت\s+(.+?)\s+(?:را\s+)?([\d,٬]+(?:[٫.]\d{1,2})?)(?:\s+(هزار|میلیون))?(?:\s+(تومان|ریال|دلار))?(?:\s+(?:کن|بگذار|بزن))?$/u.exec(value);
  if (!fixed) return null;
  const explicitUnit = fixed[4] === "تومان" ? "TOMAN" : fixed[4] === "ریال" ? "IRR" : fixed[4] === "دلار" ? "USD" : null;
  if (explicitUnit && explicitUnit !== currency.toUpperCase()) return null;
  const amount = parseShiftMoney(fixed[2], currency);
  if (amount === null) return null;
  const converted = amount * (fixed[3] === "میلیون" ? 1_000_000 : fixed[3] === "هزار" ? 1000 : 1);
  return Number.isSafeInteger(converted) && converted <= 100_000_000 ? { kind: "item", name: fixed[1], amount: converted } : null;
}

export function matchesPriceCommand(command: MenuPriceCommand, name: string) {
  const normalized = normalizeMenuSearch(command.name);
  const term = command.kind === "category" ? normalized.replace(/ها$/u, "") : normalized;
  return Boolean(term && normalizeMenuSearch(name).includes(term));
}
