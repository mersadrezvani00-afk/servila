import Link from "next/link";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { UpgradeCard } from "@/components/dashboard/upgrade-card";
import { readModifierGroups, type ModifierGroup } from "@/lib/menu-modifiers";
import { enabledMenuLanguages, menuLanguages, menuTranslationCoverage, readMenuTranslations, secondaryMenuLanguage, secondaryMenuLanguages, sourceMenuTexts, type SecondaryMenuLanguage } from "@/lib/menu-translations";
import { formatLocalizedNumber } from "@/lib/localization";
import { getRestaurantPlanFeatureState } from "@/lib/plan-features";
import { prisma } from "@/lib/prisma";
import { requireAdminCrossTenantAccess, requireRestaurantOwner } from "@/lib/tenant";
import { saveMenuLanguage, saveMenuTranslation } from "./actions";

export default async function MenuTranslationsPage({ params, searchParams }: { params: Promise<{ restaurantSlug: string }>; searchParams?: Promise<{ lang?: string }> }) {
  const [{ restaurantSlug }, query] = await Promise.all([params, searchParams]);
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
      menuLanguages: true,
      categories: { orderBy: { sortOrder: "asc" }, select: {
        id: true, name: true, description: true, updatedAt: true, menuTranslations: true,
        menuItems: { orderBy: { sortOrder: "asc" }, select: {
          id: true, name: true, description: true, updatedAt: true, menuTranslations: true, modifierGroups: true,
        } },
      } },
    },
  });
  const enabled = enabledMenuLanguages(restaurant.menuLanguages, restaurant.menuSecondaryLanguage);
  const requested = secondaryMenuLanguage(query?.lang);
  const language = requested && enabled.includes(requested) ? requested : enabled[0];
  const translationsPath = `/dashboard/${restaurantSlug}/menu/translations`;
  const entries = restaurant.categories.flatMap(category => [{ source: sourceMenuTexts(category), translations: category.menuTranslations }, ...category.menuItems.map(item => ({
    source: sourceMenuTexts({ ...item, modifierGroups: readModifierGroups(item.modifierGroups) }), translations: item.menuTranslations,
  }))]);
  return (
    <main className="space-y-5" dir="rtl">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-2xl font-bold">ترجمهٔ منو</h1><p className="mt-2 text-sm text-muted-foreground">پیش‌نویس را مرور کنید و برای نمایش به مهمان تأیید کنید.</p></div>
        <Button asChild variant="outline"><Link href={`/dashboard/${restaurantSlug}/menu`}>بازگشت به منو</Link></Button>
      </header>
      <Card>
        <CardHeader><CardTitle>زبان‌های منوی مهمان</CardTitle></CardHeader>
        <CardContent>
          <ActionForm action={saveMenuLanguage} className="[&>fieldset]:flex [&>fieldset]:flex-wrap [&>fieldset]:items-end [&>fieldset]:gap-3">
            <input name="restaurantSlug" type="hidden" value={restaurantSlug} />
            <input name="languageSelection" type="hidden" value="multiple" />
            {secondaryMenuLanguages.map(code => <label className="inline-flex min-h-11 items-center gap-2 px-2" key={code}>
              <input name="languages" type="checkbox" value={code} defaultChecked={enabled.includes(code)} />
              <span lang={code} dir={menuLanguages[code].direction}>{menuLanguages[code].label}</span>
            </label>)}
            <Button className="min-h-11" type="submit">ذخیرهٔ زبان‌ها</Button>
          </ActionForm>
        </CardContent>
      </Card>
      {enabled.length ? (
        <nav aria-label="ویرایش ترجمه‌های هر زبان" className="flex flex-wrap gap-2">
          {enabled.map(code => {
            const coverage = entries.reduce((sum, entry) => {
              const row = menuTranslationCoverage(readMenuTranslations(entry.translations)[code], entry.source);
              return { approved: sum.approved + row.approved, total: sum.total + row.total };
            }, { approved: 0, total: 0 });
            return <Button asChild variant={code === language ? "default" : "outline"} className="min-h-11" key={code}>
              <Link href={`${translationsPath}?lang=${code}`} aria-current={code === language ? "page" : undefined}>
                <span lang={code} dir={menuLanguages[code].direction}>{menuLanguages[code].label}</span>
                <span>{formatLocalizedNumber(coverage.approved)} از {formatLocalizedNumber(coverage.total)} تأییدشده</span>
              </Link>
            </Button>;
          })}
        </nav>
      ) : null}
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
  const coverage = menuTranslationCoverage(state, sourceMenuTexts({ ...row, modifierGroups: groups }));
  const review = (field: string) => coverage.staleFields.includes(field) ? <span className="text-xs text-muted-foreground"> · نیازمند بازبینی</span> : null;
  const version = row.updatedAt.toISOString(), direction = menuLanguages[language].direction;
  const fields = { restaurantSlug, entity, entityId: row.id, language, version };
  const inputs = Object.entries(fields).map(([name, value]) => <input key={name} name={name} type="hidden" value={value} />);
  return (
    <div className="mt-4 space-y-3">
      <p className="text-sm text-muted-foreground">{formatLocalizedNumber(coverage.approved)} از {formatLocalizedNumber(coverage.total)} بخش تأییدشده{coverage.stale ? ` · ${formatLocalizedNumber(coverage.stale)} بخش نیازمند بازبینی` : ""}</p>
      <ActionForm action={saveMenuTranslation} key={version} className="[&>fieldset]:space-y-3">
        {inputs}<input type="hidden" name="step" value="draft" />
        <Label>نام ترجمه‌شده{review("name")}<Input className="mt-2" name="name" maxLength={120} defaultValue={draft?.name ?? ""} placeholder={row.name} dir={direction} lang={language} /></Label>
        <Label>توضیح ترجمه‌شده{review("description")}<textarea className="mt-2 block min-h-20 w-full rounded-lg border bg-background p-2 text-sm" name="description" maxLength={2000} defaultValue={draft?.description ?? ""} placeholder={row.description ?? undefined} dir={direction} lang={language} /></Label>
        {groups?.map(group => (
          <fieldset className="space-y-3 rounded-lg border p-3" key={group.id}>
            <legend className="px-1 text-sm font-medium">{group.name}</legend>
            <Label>ترجمهٔ نام گروه{review(`group-${group.id}`)}<Input className="mt-2" name={`group-${group.id}`} maxLength={120} defaultValue={draft?.groups?.[group.id]?.name ?? ""} placeholder={group.name} dir={direction} lang={language} /></Label>
            {group.options.map(option => <Label key={option.id}>ترجمهٔ {option.name}{review(`group-${group.id}/option-${option.id}`)}<Input className="mt-2" name={`option-${option.id}`} maxLength={120}
              defaultValue={draft?.groups?.[group.id]?.options?.[option.id] ?? ""} placeholder={option.name} dir={direction} lang={language} /></Label>)}
          </fieldset>
        ))}
        <Button type="submit" variant="outline">ذخیرهٔ پیش‌نویس</Button>
      </ActionForm>
      <ActionForm action={saveMenuTranslation}>
        {inputs}<input type="hidden" name="step" value="suggest" />
        <Button type="submit" variant="outline">پیشنهاد ترجمه برای پیش‌نویس</Button>
      </ActionForm>
      <p className="text-xs text-muted-foreground">قبل از دریافت پیشنهاد، تغییرهای دستی را ذخیره کنید.</p>
      {state ? <ActionForm action={saveMenuTranslation}>
        {inputs}<input type="hidden" name="step" value="publish" />
        <Button type="submit">تأیید و انتشار</Button>
      </ActionForm> : null}
    </div>
  );
}
