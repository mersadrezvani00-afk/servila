import { z } from "zod";

import { normalizeMenuSearch } from "@/lib/menu-search";

const terms = z.array(z.string().trim().min(1).max(60).refine(value => normalizeMenuSearch(value) !== "")).max(20).default([]);
export const foodInfoSchema = z.object({ ingredients: terms, contains: terms, doesNotContain: terms, labels: terms }).strict().superRefine((info, context) => {
  const contains = new Set([...info.ingredients, ...info.contains].map(normalizeMenuSearch));
  if (info.doesNotContain.some(term => contains.has(normalizeMenuSearch(term)))) {
    context.addIssue({ code: "custom", path: ["doesNotContain"], message: "وجود و نبود یک ماده را هم‌زمان وارد نکنید." });
  }
});

export type FoodInfo = z.infer<typeof foodInfoSchema>;

export function readFoodInfo(value: unknown): FoodInfo | undefined {
  const result = foodInfoSchema.safeParse(value);
  return result.success && Object.values(result.data).some(terms => terms.length > 0) ? result.data : undefined;
}

export function foodInfoTerms(text: string) {
  const unique = new Map<string, string>();
  for (const term of text.split(/[,،\n]+/).map(value => value.trim())) {
    const key = normalizeMenuSearch(term);
    if (key && !unique.has(key)) unique.set(key, term);
  }
  return [...unique.values()];
}

export function matchesFoodInfo(info: FoodInfo | undefined, label: string, absent: string) {
  return (!label || info?.labels.some(term => normalizeMenuSearch(term) === label) === true) &&
    (!absent || info?.doesNotContain.some(term => normalizeMenuSearch(term) === absent) === true);
}
