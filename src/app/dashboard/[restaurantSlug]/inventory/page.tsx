import {Suppliers} from "./suppliers";
import {DocumentForm} from "./document-form";
import Link from "next/link";
import { FeatureGate } from "@/components/dashboard/feature-gate";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { prisma } from "@/lib/prisma";
import { requireRestaurantOwner, requireAdminCrossTenantAccess } from "@/lib/tenant";
import { INVENTORY_UNITS, inventoryDay, readInventoryRecipe } from "@/lib/inventory-options";
import { readModifierGroups } from "@/lib/menu-modifiers";
import { formatLocalizedDateTime, formatLocalizedNumber, formatMoneyFromMinorUnits } from "@/lib/localization";
import { lowStockWhere } from "@/lib/restaurant-followup";
import type { InventoryResource } from "@prisma/client";
import { saveInventoryResource } from "./actions";
import { RecipeEditor } from "./recipe-editor";

export const dynamic = "force-dynamic";
export default async function InventoryPage({ params, searchParams }: { params: Promise<{ restaurantSlug: string }>; searchParams: Promise<{ low?: string }> }) {
  const [{ restaurantSlug }, query] = await Promise.all([params, searchParams]);
  const access = await requireRestaurantOwner(restaurantSlug);
  if (access.isSuperAdmin) await requireAdminCrossTenantAccess("View restaurant inventory", access.restaurant.id);
  return <FeatureGate feature="orders" restaurantId={access.restaurant.id} restaurantSlug={restaurantSlug}><Content ownerId={access.user.id} id={access.restaurant.id} slug={restaurantSlug} lowOnly={query.low === "1"} /></FeatureGate>;
}
async function Content({ ownerId,id, slug, lowOnly }: { ownerId:string; id: string; slug: string; lowOnly: boolean }) {
  const restaurant = await prisma.restaurant.findUniqueOrThrow({ where: { id }, select: { currency: true, locale: true, timezone: true } });
  const day = inventoryDay(new Date(), restaurant.timezone);
  const [resources, items, movements, allocations] = await Promise.all([
    prisma.inventoryResource.findMany({ where: lowOnly ? lowStockWhere(id, day) : { restaurantId: id }, orderBy: [{ isActive: "desc" }, { name: "asc" }], take: 500 }),
    prisma.menuItem.findMany({ where: { restaurantId: id, ...(lowOnly ? { isAvailable: true, category: { isActive: true } } : {}) }, select: { id: true, name: true, priceInCents: true, inventoryRecipe: true, modifierGroups: true, updatedAt: true }, orderBy: { name: "asc" } }),
    lowOnly ? [] : prisma.inventoryMovement.findMany({ where: { restaurantId: id }, include: { resource: { select: { name: true, warehouse:true, unit: true } } }, orderBy: { createdAt: "desc" }, take: 30 }),
    lowOnly ? [] : prisma.inventoryAllocation.groupBy({ by: ["status", "currency"], where: { restaurantId: id, createdAt: { gte: new Date(Date.now() - 30 * 86400000) } }, _sum: { costInCents: true } }),
  ]);
  const number = (n: number) => formatLocalizedNumber(n, { locale: restaurant.locale, maximumFractionDigits: 3 });
  const money = (n: number) => formatMoneyFromMinorUnits(n, { currency: restaurant.currency, locale: restaurant.locale });
  const cost = (status: string) => allocations.filter(row => row.status === status && row.currency === restaurant.currency).reduce((sum, row) => sum + (row._sum.costInCents ?? BigInt(0)), BigInt(0));
  const relatedItems = new Map<string, string[]>();
  if (lowOnly) {
    const resourceIds = new Set(resources.map(({ id }) => id));
    for (const item of items) {
      const recipe = readInventoryRecipe(item.inventoryRecipe);
      const usedIds = new Set([...recipe.base, ...recipe.options.flatMap(option => option.entries)].map(entry => entry.resourceId));
      for (const resourceId of usedIds) {
        if (!resourceIds.has(resourceId)) continue;
        const names = relatedItems.get(resourceId) ?? [];
        names.push(item.name);
        relatedItems.set(resourceId, names);
      }
    }
  }
  const inventoryHref = `/dashboard/${slug}/inventory`;
  return <div className="space-y-6" dir="rtl"><header><h1 className="text-2xl font-bold">موجودی و دستور مصرف</h1><p className="mt-2 text-sm leading-6 text-muted-foreground">موجودی روزانه و مواد اولیه؛ کسر اتمیک مشترک در منوی مشتری و صندوق. آیتم‌های بدون دستور مصرف محدود نمی‌شوند.</p></header>
    {!lowOnly && <Suppliers id={id} slug={slug} currency={restaurant.currency}/>}
    {!lowOnly && <DocumentForm ownerId={ownerId} id={id} slug={slug} currency={restaurant.currency} items={resources}/>}
    <div className="flex flex-wrap gap-2">
      <Button asChild variant={lowOnly ? "outline" : "default"}><Link aria-current={lowOnly ? undefined : "page"} href={inventoryHref}>همهٔ منابع</Link></Button>
      <Button asChild variant={lowOnly ? "default" : "outline"}><Link aria-current={lowOnly ? "page" : undefined} href={`${inventoryHref}?low=1`}>کمبود موجودی</Link></Button>
    </div>
    {!lowOnly ? <><div className="grid gap-3 sm:grid-cols-3">{[["منبع فعال", number(resources.filter(row => row.isActive).length)], ["هزینهٔ تخصیص‌یافتهٔ ۳۰ روز", money(Number(cost("DEDUCTED")))], ["هزینهٔ ضایعات لغو", money(Number(cost("WASTED")))]].map(([label, value]) => <Card key={label}><CardContent className="p-4"><p className="text-sm text-muted-foreground">{label}</p><p className="mt-2 text-xl font-semibold">{value}</p></CardContent></Card>)}</div>
    <p className="text-xs leading-6 text-muted-foreground">هزینه برآوردی بر اساس قیمت منبع در زمان سفارش است؛ سود خالص حسابداری نیست و هزینهٔ نیروی کار و هزینه‌های ثابت را شامل نمی‌شود.</p></> : null}
    <Card><CardHeader><CardTitle>{lowOnly ? "منابع نیازمند رسیدگی" : "منابع موجودی"}</CardTitle><CardDescription>{lowOnly ? `${number(resources.length)} منبع با ماندهٔ پایین یا شمارش روزانهٔ انجام‌نشده. برای ثبت شمارش، منبع را باز کنید.` : "روزانه‌ها باید هر روز با شمارش واقعی تنظیم شوند؛ ماندهٔ روز قبل خودکار قابل فروش نمی‌شود. تغییر واحد پس از ساخت مجاز نیست."}</CardDescription></CardHeader><CardContent className="space-y-3">
      {!lowOnly ? <details className="rounded-xl border p-4"><summary className="min-h-11 cursor-pointer font-semibold text-primary">افزودن موجودی آماده یا مادهٔ اولیه</summary><ResourceForm slug={slug} currency={restaurant.currency} /></details> : null}
      {!resources.length ? <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">{lowOnly ? "منبعی با کمبود یا شمارش عقب‌افتاده وجود ندارد." : "منبعی نساخته‌اید؛ از گزینهٔ بالا شروع کنید و سپس آن را به آیتم وصل کنید."}</p> : resources.map(resource => {
        const relatedNames = relatedItems.get(resource.id);
        return <details className="rounded-xl border p-4" key={resource.id}><summary className="flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-2"><span><span className="font-semibold">{resource.name} · {resource.warehouse} {!resource.isActive ? "(غیرفعال)" : ""}</span>{relatedNames?.length ? <span className="block text-xs text-muted-foreground">آیتم‌های مرتبط · {relatedNames.join("، ")}</span> : null}</span><span className={resource.quantityMilli <= resource.lowStockMilli || (resource.daily && resource.dayKey !== day) ? "text-destructive" : "text-muted-foreground"}>{number(resource.quantityMilli / 1000)} {INVENTORY_UNITS[resource.unit as keyof typeof INVENTORY_UNITS]}{resource.daily && resource.dayKey !== day ? " — نیاز به شمارش امروز" : ""}</span></summary><ResourceForm slug={slug} currency={restaurant.currency} resource={resource} /></details>;
      })}
    </CardContent></Card>
    {!lowOnly ? <><Card><CardHeader><CardTitle>دستور مصرف آیتم، سایز و افزودنی</CardTitle><CardDescription>برای سایزهای بزرگ می‌توانید مصرف اضافه نسبت به پایه تعیین کنید. قیمت فروش از تنظیمات فعلی منو خوانده می‌شود.</CardDescription></CardHeader><CardContent><RecipeEditor slug={slug} currency={restaurant.currency} resources={resources.filter(row => row.isActive).map(row => ({ id: row.id, name: row.name+" · "+row.warehouse, unitCostInCents: row.unitCostInCents, unit: row.unit as keyof typeof INVENTORY_UNITS }))} items={items.map(item => ({ id: item.id, name: item.name, priceInCents: item.priceInCents, version: item.updatedAt.toISOString(), recipe: readInventoryRecipe(item.inventoryRecipe), options: readModifierGroups(item.modifierGroups).flatMap(group => group.options.map(option => ({ id: option.id, name: `${group.name} — ${option.name}` }))) }))} /></CardContent></Card>
    <Card><CardHeader><CardTitle>آخرین ۳۰ گردش موجودی</CardTitle></CardHeader><CardContent><div className="overflow-x-auto"><table className="w-full min-w-[580px] text-right text-sm"><thead><tr className="border-b"><th className="p-3">منبع</th><th>تغییر</th><th>مانده</th><th>دلیل</th><th>زمان</th></tr></thead><tbody>{movements.map(row => <tr className="border-b" key={row.id}><td className="p-3">{row.resource.name} · {row.resource.warehouse}</td><td dir="ltr">{number(row.deltaMilli / 1000)}</td><td>{number(row.balanceMilli / 1000)}</td><td>{row.reason}</td><td>{formatLocalizedDateTime(row.createdAt, { timeZone: restaurant.timezone })}</td></tr>)}</tbody></table>{!movements.length ? <p className="p-4 text-muted-foreground">هنوز گردشی ثبت نشده است.</p> : null}</div></CardContent></Card></> : null}
  </div>;
}
function ResourceForm({ slug, currency, resource }: { slug: string; currency: string; resource?: InventoryResource }) {
  return <ActionForm action={saveInventoryResource} className="mt-4 space-y-4"><input type="hidden" name="restaurantSlug" value={slug} /><input type="hidden" name="id" value={resource?.id ?? ""} /><input type="hidden" name="version" value={resource?.updatedAt.toISOString() ?? ""} />
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"><Field label="نام" name="name" defaultValue={resource?.name ?? ""} required maxLength={80} />
      <Field label="نام انبار" name="warehouse" defaultValue={resource?.warehouse??"اصلی"} readOnly={!!resource} required maxLength={50}/>
      <div className="space-y-2"><Label>نوع منبع<select aria-label="نوع منبع" className="mt-2 min-h-11 w-full rounded-lg border bg-background px-3" name={resource ? undefined : "kind"} disabled={!!resource} defaultValue={resource?.kind ?? "PREPARED"}><option value="PREPARED">موجودی آماده</option><option value="INGREDIENT">مادهٔ اولیه</option></select></Label>{resource ? <input type="hidden" name="kind" value={resource.kind} /> : null}</div>
      <div className="space-y-2"><Label>واحد<select aria-label="واحد موجودی" className="mt-2 min-h-11 w-full rounded-lg border bg-background px-3" name={resource ? undefined : "unit"} disabled={!!resource} defaultValue={resource?.unit ?? "UNIT"}>{Object.entries(INVENTORY_UNITS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Label>{resource ? <input type="hidden" name="unit" value={resource.unit} /> : null}</div>
      <Field label="ماندهٔ واقعی موجودی" name="quantity" inputMode="decimal" defaultValue={String((resource?.quantityMilli ?? 0) / 1000)} required /><Field label="هشدار موجودی کمتر از" name="lowStock" inputMode="decimal" defaultValue={String((resource?.lowStockMilli ?? 0) / 1000)} required /><Field label={`هزینهٔ هر واحد (${currency})`} name="unitCost" inputMode="decimal" defaultValue={String((resource?.unitCostInCents ?? 0) / (currency === "USD" ? 100 : 1))} required />
    </div><div className="flex flex-wrap gap-4"><Label className="flex min-h-11 items-center gap-2"><input className="size-5 accent-primary" type="checkbox" name="daily" defaultChecked={resource?.daily ?? false} /> فقط موجودی امروز</Label><Label className="flex min-h-11 items-center gap-2"><input className="size-5 accent-primary" type="checkbox" name="isActive" defaultChecked={resource?.isActive ?? true} /> فعال</Label></div>
    <Field label="دلیل شمارش یا اصلاح" name="reason" required minLength={3} maxLength={200} placeholder="مثلاً شمارش ابتدای روز، خرید مواد یا اصلاح انبار" /><Button type="submit" className="min-h-11">ثبت موجودی و سابقه</Button>
  </ActionForm>;
}
function Field({ label, ...props }: React.ComponentProps<typeof Input> & { label: string }) { return <div className="space-y-2"><Label className="block">{label}<Input className="mt-2 min-h-11" {...props} /></Label></div>; }
