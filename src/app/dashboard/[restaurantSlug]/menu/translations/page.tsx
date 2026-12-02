import Link from "next/link";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { UpgradeCard } from "@/components/dashboard/upgrade-card";
import { readModifierGroups, type ModifierGroup } from "@/lib/menu-modifiers";
import { approvedMenuTexts, menuLanguages, readMenuTranslations, secondaryMenuLanguage, secondaryMenuLanguages, sourceMenuTexts, type SecondaryMenuLanguage } from "@/lib/menu-translations";
import { getRestaurantPlanFeatureState } from "@/lib/plan-features";
import { prisma } from "@/lib/prisma";
import { requireAdminCrossTenantAccess, requireRestaurantOwner } from "@/lib/tenant";
import { saveMenuLanguage, saveMenuTranslation } from "./actions";

export default async function MenuTranslationsPage({ params }: { params: Promise<{ restaurantSlug: string }> }) {
  const { restaurantSlug } = await params;
  const access = await requireRestaurantOwner(restaurantSlug), restaurantId = access.restaurant.id;
  if (access.isSuperAdmin) await requireAdminCrossTenantAccess("Read menu translations", restaurantId);
  const [platform, translations, menu] = await Promise.all([
    prisma.platformSetting.findUnique({ where: { key: "platform" }, select: { enableMultiLanguage: true } }),
    getRestaurantPlanFeatureState(prisma, restaurantId, "multiLanguage"),
    getRestaurantPlanFeatureState(prisma, restaurantId, "menuSettings"),
  ]);
  const href = `/dashboard/${restaurantSlug}/billing`;
  if (!translations.enabled) return <UpgradeCard feature="multiLanguage" href={href} />;
  if (!menu.enabled) return <UpgradeCard feature="menuSettings" href={href} />;
  if (!platform?.enableMultiLanguage) return <Card><CardHeader><CardTitle>ترجمهٔ منو</CardTitle><CardDescription>منوی چندزبانه در پلتفرم غیرفعال است.</CardDescription></CardHeader></Card>;

  const restaurant = await prisma.restaurant.findUniqueOrThrow({
    where: { id: restaurantId },
    select: {
      menuSecondaryLanguage: true,
      categories: { orderBy: { sortOrder: "asc" }, select: {
        id: true, name: true, description: true, updatedAt: true, menuTranslations: true,
        menuItems: { orderBy: { sortOrder: "asc" }, select: {
          id: true, name: true, description: true, updatedAt: true, menuTranslations: true, modifierGroups: true,
        } },
      } },
    },
  });
  const language = secondaryMenuLanguage(restaurant.menuSecondaryLanguage);
  return (
    <main className="space-y-5" dir="rtl">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-2xl font-bold">ترجمهٔ منو</h1><p className="mt-2 text-sm text-muted-foreground">پیش‌نویس را مرور کنید و برای نمایش به مهمان تأیید کنید.</p></div>
        <Button asChild variant="outline"><Link href={`/dashboard/${restaurantSlug}/menu`}>بازگشت به منو</Link></Button>
      </header>
      <Card>
        <CardHeader><CardTitle>زبان دوم منو</CardTitle></CardHeader>
        <CardContent>
          <ActionForm action={saveMenuLanguage} className="[&>fieldset]:flex [&>fieldset]:flex-wrap [&>fieldset]:items-end [&>fieldset]:gap-3">
            <input name="restaurantSlug" type="hidden" value={restaurantSlug} />
            <Label>انتخاب زبان دوم<select className="mt-2 block min-h-11 min-w-48 rounded-lg border bg-background px-3" name="language" defaultValue={language ?? "fa"}>
              <option value="fa">فقط فارسی</option>
              {secondaryMenuLanguages.map(code => <option value={code} key={code}>{menuLanguages[code].label}</option>)}
            </select></Label>
            <Button className="min-h-11" type="submit">ذخیرهٔ زبان</Button>
          </ActionForm>
        </CardContent>
      </Card>
      {language ? restaurant.categories.map(category => (
        <Card key={`${language}:${category.id}`}>
          <CardHeader><CardTitle>{category.name}</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <details className="rounded-xl border p-3">
              <summary className="cursor-pointer font-medium">ترجمهٔ دسته</summary>
              <TranslationFields entity="category" language={language} restaurantSlug={restaurantSlug} row={category} />
            </details>
            {category.menuItems.map(item => (
              <details className="rounded-xl border p-3" key={item.id}>
                <summary className="cursor-pointer font-medium">{item.name}</summary>
                <TranslationFields entity="item" language={language} restaurantSlug={restaurantSlug} row={item} groups={readModifierGroups(item.modifierGroups)} />
              </details>
            ))}
          </CardContent>
        </Card>
      )) : null}
    </main>
  );
}

function TranslationFields({ entity, row, groups, language, restaurantSlug }: {
  entity: "category" | "item";
  row: { id: string; name: string; description: string | null; updatedAt: Date; menuTranslations: unknown };
  groups?: ModifierGroup[];
  language: SecondaryMenuLanguage;
  restaurantSlug: string;
}) {
  const state = readMenuTranslations(row.menuTranslations)[language];
  const draft = state?.draft;
  const active = approvedMenuTexts(row.menuTranslations, language, sourceMenuTexts({ ...row, modifierGroups: groups }));
  const version = row.updatedAt.toISOString(), direction = menuLanguages[language].direction;
  const fields = { restaurantSlug, entity, entityId: row.id, language, version };
  const inputs = Object.entries(fields).map(([name, value]) => <input key={name} name={name} type="hidden" value={value} />);
  return (
    <div className="mt-4 space-y-3">
      <p className="text-xs text-muted-foreground">{active ? "ترجمهٔ تأییدشده در منو فعال است." : "مهمان متن فارسی را می‌بیند."} {state && JSON.stringify(state.draft) !== JSON.stringify(state.published?.texts) ? "پیش‌نویس آمادهٔ تأیید است." : ""}</p>
      <ActionForm action={saveMenuTranslation} key={version} className="[&>fieldset]:space-y-3">
        {inputs}<input type="hidden" name="step" value="draft" />
        <Label>نام ترجمه‌شده<Input className="mt-2" name="name" maxLength={120} defaultValue={draft?.name ?? ""} placeholder={row.name} dir={direction} lang={language} /></Label>
        <Label>توضیح ترجمه‌شده<textarea className="mt-2 block min-h-20 w-full rounded-lg border bg-background p-2 text-sm" name="description" maxLength={2000} defaultValue={draft?.description ?? ""} placeholder={row.description ?? undefined} dir={direction} lang={language} /></Label>
        {groups?.map(group => (
          <fieldset className="space-y-3 rounded-lg border p-3" key={group.id}>
            <legend className="px-1 text-sm font-medium">{group.name}</legend>
            <Label>ترجمهٔ نام گروه<Input className="mt-2" name={`group-${group.id}`} maxLength={120} defaultValue={draft?.groups?.[group.id]?.name ?? ""} placeholder={group.name} dir={direction} lang={language} /></Label>
            {group.options.map(option => <Label key={option.id}>ترجمهٔ {option.name}<Input className="mt-2" name={`option-${option.id}`} maxLength={120}
              defaultValue={draft?.groups?.[group.id]?.options?.[option.id] ?? ""} placeholder={option.name} dir={direction} lang={language} /></Label>)}
          </fieldset>
        ))}
        <Button type="submit" variant="outline">ذخیرهٔ پیش‌نویس</Button>
      </ActionForm>
      {state ? <ActionForm action={saveMenuTranslation}>
        {inputs}<input type="hidden" name="step" value="publish" />
        <Button type="submit">تأیید و انتشار</Button>
      </ActionForm> : null}
    </div>
  );
}
