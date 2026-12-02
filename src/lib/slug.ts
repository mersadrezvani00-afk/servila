const persianCharacterMap: Record<string, string> = {
  آ: "a",
  ا: "a",
  أ: "a",
  إ: "a",
  ب: "b",
  پ: "p",
  ت: "t",
  ث: "s",
  ج: "j",
  چ: "ch",
  ح: "h",
  خ: "kh",
  د: "d",
  ذ: "z",
  ر: "r",
  ز: "z",
  ژ: "zh",
  س: "s",
  ش: "sh",
  ص: "s",
  ض: "z",
  ط: "t",
  ظ: "z",
  ع: "a",
  غ: "gh",
  ف: "f",
  ق: "q",
  ک: "k",
  ك: "k",
  گ: "g",
  ل: "l",
  م: "m",
  ن: "n",
  و: "v",
  ه: "h",
  ی: "y",
  ي: "y",
  ء: "",
  ئ: "y",
  ؤ: "v",
  ة: "h",
};

export function toSafeSlug(value: string, fallback = "restaurant") {
  const transliterated = value
    .trim()
    .split("")
    .map((character) => persianCharacterMap[character] ?? character)
    .join("");

  const slug = transliterated
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/(^-|-$)/g, "");

  return slug || fallback;
}

export async function createUniqueSlug(
  value: string,
  exists: (slug: string) => Promise<boolean>,
  fallback = "restaurant",
) {
  const baseSlug = toSafeSlug(value, fallback);
  let nextSlug = baseSlug;
  let suffix = 1;

  while (await exists(nextSlug)) {
    nextSlug = `${baseSlug}-${suffix}`;
    suffix += 1;
  }

  return nextSlug;
}
