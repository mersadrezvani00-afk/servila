import "server-only";

import { normalizeMenuSearch } from "./menu-search";
import { matchingMenuTexts, menuTextFields, type MenuTranslationState, type MenuTranslationTexts, type SecondaryMenuLanguage } from "./menu-translations";

const terms: Record<string, [english: string, arabic: string]> = {
  "قهوه": ["Coffee", "قهوة"], "چای": ["Tea", "شاي"], "چای سیاه": ["Black tea", "شاي أسود"],
  "چای سبز": ["Green tea", "شاي أخضر"], "اسپرسو": ["Espresso", "إسبريسو"],
  "دابل اسپرسو": ["Double espresso", "إسبريسو مزدوج"], "آمریکانو": ["Americano", "أمريكانو"],
  "کاپوچینو": ["Cappuccino", "كابتشينو"], "لاته": ["Latte", "لاتيه"], "موکا": ["Mocha", "موكا"],
  "نوشیدنی": ["Drinks", "مشروبات"], "نوشیدنی گرم": ["Hot drinks", "مشروبات ساخنة"],
  "نوشیدنی سرد": ["Cold drinks", "مشروبات باردة"], "آب معدنی": ["Mineral water", "مياه معدنية"],
  "آب پرتقال": ["Orange juice", "عصير البرتقال"], "لیموناد": ["Lemonade", "ليمونادة"],
  "صبحانه": ["Breakfast", "فطور"], "املت": ["Omelette", "عجة"], "پیش غذا": ["Starters", "مقبلات"],
  "غذای اصلی": ["Main dishes", "أطباق رئيسية"], "پیتزا": ["Pizza", "بيتزا"],
  "پیتزا مارگاریتا": ["Margherita pizza", "بيتزا مارغريتا"], "همبرگر": ["Hamburger", "همبرغر"],
  "چیزبرگر": ["Cheeseburger", "تشيز برغر"], "ساندویچ": ["Sandwiches", "شطائر"],
  "پاستا": ["Pasta", "معكرونة"], "سالاد": ["Salad", "سلطة"], "سالاد سزار": ["Caesar salad", "سلطة سيزر"],
  "سوپ": ["Soup", "شوربة"], "سیب زمینی سرخ شده": ["French fries", "بطاطا مقلية"],
  "مرغ": ["Chicken", "دجاج"], "گوشت": ["Meat", "لحم"], "برنج": ["Rice", "أرز"],
  "دسر": ["Desserts", "حلويات"], "بستنی": ["Ice cream", "آيس كريم"], "کیک شکلاتی": ["Chocolate cake", "كعكة الشوكولاتة"],
  "اندازه": ["Size", "الحجم"], "سایز": ["Size", "الحجم"], "کوچک": ["Small", "صغير"],
  "متوسط": ["Medium", "متوسط"], "بزرگ": ["Large", "كبير"], "افزودنی": ["Add-ons", "إضافات"],
  "پنیر اضافه": ["Extra cheese", "جبن إضافي"], "شیر": ["Milk", "حليب"],
  "سس": ["Sauce", "صلصة"], "بدون شکر": ["No sugar", "بدون سكر"],
};
const glossary = new Map(Object.entries(terms).map(([text, translations]) => [normalizeMenuSearch(text), translations]));

async function requestTranslations(phrases: string[], language: SecondaryMenuLanguage) {
  const endpoint = process.env.MENU_TRANSLATION_SERVICE_URL?.trim();
  if (!phrases.length || !endpoint || !URL.canParse(endpoint)) return [];
  const url = new URL(endpoint);
  if (!/^https?:$/.test(url.protocol) || url.username || url.password) return [];
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ q: phrases, source: "fa", target: language, format: "text", api_key: process.env.MENU_TRANSLATION_SERVICE_KEY || undefined }),
      signal: AbortSignal.timeout(6000), redirect: "error", cache: "no-store",
    });
    if (!response.ok) return [];
    const payload: { translatedText?: unknown } = await response.json();
    const translated = payload.translatedText;
    return Array.isArray(translated) && translated.length === phrases.length ? translated : [];
  } catch {
    return [];
  }
}

export async function suggestMenuTranslation(source: MenuTranslationTexts, language: SecondaryMenuLanguage, current?: MenuTranslationState) {
  const draftSource = current?.draftSource ?? current?.published?.source;
  const reviewed = draftSource && current ? matchingMenuTexts({ texts: current.draft, source: draftSource }, source) : undefined;
  const values = { ...menuTextFields(matchingMenuTexts(current?.published, source)), ...menuTextFields(reviewed) };
  let added = 0;
  const pending: [string, string][] = [];
  for (const [key, text] of Object.entries(menuTextFields(source))) {
    if (values[key]) continue;
    const known = glossary.get(normalizeMenuSearch(text))?.[language === "en" ? 0 : 1];
    if (known) { values[key] = known; added++; }
    else if (pending.length < 50) pending.push([key, text]);
  }
  const batch = [...new Set(pending.map(([, input]) => input))];
  const suggestions = await requestTranslations(batch, language);
  const byText = new Map(batch.map((input, index) => [input, suggestions[index]]));
  for (const [key, sourceText] of pending) {
    const suggestion = byText.get(sourceText);
    if (typeof suggestion !== "string") continue;
    const text = suggestion.trim();
    if (!text || text.length > (key === "description" ? 2000 : 120) || text === sourceText.trim()) continue;
    values[key] = text;
    added++;
  }

  const draft: MenuTranslationTexts = {};
  if (values.name) draft.name = values.name;
  if (values.description) draft.description = values.description;
  for (const [id, group] of Object.entries(source.groups ?? {})) {
    const name = values[`group-${id}`];
    const options = Object.fromEntries(Object.keys(group.options ?? {}).flatMap(option => {
      const text = values[`group-${id}/option-${option}`];
      return text ? [[option, text]] : [];
    }));
    if (name || Object.keys(options).length) {
      draft.groups ??= {};
      draft.groups[id] = { ...(name ? { name } : {}), options };
    }
  }
  return { draft, added };
}
