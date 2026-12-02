import { z } from "zod";
import type { ModifierGroup } from "./menu-modifiers";

export const secondaryMenuLanguages = ["en", "ar"] as const;
export type SecondaryMenuLanguage = (typeof secondaryMenuLanguages)[number];
export type MenuLanguage = "fa" | SecondaryMenuLanguage;

export const menuLanguages = {
  fa: { label: "فارسی", locale: "fa-IR", direction: "rtl" },
  en: { label: "English", locale: "en-US", direction: "ltr" },
  ar: { label: "العربية", locale: "ar", direction: "rtl" },
} as const;

export function secondaryMenuLanguage(value: unknown): SecondaryMenuLanguage | undefined {
  return secondaryMenuLanguages.find(language => language === value);
}

const groupSchema = z.object({
  name: z.string().optional(),
  options: z.record(z.string().uuid(), z.string()).optional(),
});

const textsSchema = z.object({
  name: z.string().optional(),
  description: z.string().optional(),
  groups: z.record(z.string().uuid(), groupSchema).optional(),
});

const stateSchema = z.object({
  draft: textsSchema,
  published: z.object({ texts: textsSchema, source: textsSchema }).nullable(),
});

const translationsSchema = z.object({ en: stateSchema.optional(), ar: stateSchema.optional() });

export type MenuTranslationTexts = z.infer<typeof textsSchema>;
export type MenuTranslationState = z.infer<typeof stateSchema>;

export function readMenuTranslations(value: unknown) {
  const result = translationsSchema.safeParse(value);
  return result.success ? result.data : {};
}

export function sourceMenuTexts({ name, description, modifierGroups }: {
  name: string;
  description: string | null;
  modifierGroups?: ModifierGroup[];
}): MenuTranslationTexts {
  return {
    name,
    ...(description !== null ? { description } : {}),
    ...(modifierGroups?.length ? {
      groups: Object.fromEntries(modifierGroups.map(group => [group.id, {
        name: group.name,
        options: Object.fromEntries(group.options.map(option => [option.id, option.name])),
      }])),
    } : {}),
  };
}

export function approvedMenuTexts(
  value: unknown, language: SecondaryMenuLanguage, current: MenuTranslationTexts,
): MenuTranslationTexts | undefined {
  const saved = readMenuTranslations(value)[language]?.published;
  if (!saved) return undefined;
  const { texts, source } = saved;
  const name = current.name === source.name ? texts.name : undefined;
  const description = current.description === source.description ? texts.description : undefined;
  const groups: NonNullable<MenuTranslationTexts["groups"]> = {};
  for (const [groupId, currentGroup] of Object.entries(current.groups ?? {})) {
    const reviewedGroup = source.groups?.[groupId], translatedGroup = texts.groups?.[groupId];
    if (!reviewedGroup || !translatedGroup) continue;
    const name = currentGroup.name === reviewedGroup.name ? translatedGroup.name : undefined;
    const options = Object.fromEntries(Object.entries(currentGroup.options ?? {}).flatMap(([id, option]) =>
      reviewedGroup.options?.[id] === option && translatedGroup.options?.[id] ? [[id, translatedGroup.options[id]]] : []));
    if (name || Object.keys(options).length) groups[groupId] = { ...(name ? { name } : {}), options };
  }
  if (!name && !description && !Object.keys(groups).length) return undefined;
  return { ...(name ? { name } : {}), ...(description ? { description } : {}), ...(Object.keys(groups).length ? { groups } : {}) };
}

