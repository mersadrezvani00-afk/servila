"use client";
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { INVENTORY_UNITS, parseInventoryQuantity, type InventoryRecipe } from "@/lib/inventory-options";
import { saveInventoryRecipe } from "./actions";
import { formatMoneyFromMinorUnits } from "@/lib/localization";

type Item = { id: string; name: string; priceInCents: number; version: string; recipe: InventoryRecipe; options: { id: string; name: string }[] };
type Resource = { id: string; name: string; unitCostInCents: number; unit: keyof typeof INVENTORY_UNITS };
type Row = { key: number; resourceId: string; optionId: string; quantity: string };
const selectClass = "min-h-11 w-full rounded-lg border bg-background px-3 text-sm focus-visible:ring-2 focus-visible:ring-ring";
export function RecipeEditor({ slug, items, resources, currency }: { slug: string; items: Item[]; resources: Resource[]; currency: string }) {
  const [selected, setSelected] = useState(items[0]?.id ?? "");
  const item = items.find(item => item.id === selected);
  return <div className="space-y-4">
    <div className="space-y-2"><Label htmlFor="recipe-item">آیتم منو</Label><select className={selectClass} id="recipe-item" value={selected} onChange={event => setSelected(event.target.value)}><option value="">انتخاب آیتم</option>{items.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></div>
    {item ? <RecipeForm key={`${item.id}:${item.version}`} slug={slug} item={item} resources={resources} currency={currency} /> : <p className="text-sm text-muted-foreground">ابتدا آیتمی در منو بسازید.</p>}
  </div>;
}
function RecipeForm({ slug, item, resources, currency }: { slug: string; item: Item; resources: Resource[]; currency: string }) {
  const entries = [...item.recipe.base.map(entry => ({ ...entry, optionId: "" })), ...item.recipe.options.flatMap(option => option.entries.map(entry => ({ ...entry, optionId: option.optionId })))];
  const [rows, setRows] = useState<Row[]>(entries.map((entry, key) => ({ key, resourceId: entry.resourceId, optionId: entry.optionId, quantity: String(entry.quantityMilli / 1000) })));
  const [next, setNext] = useState(entries.length);
  const recipe: InventoryRecipe = { base: [], options: [] };
  let valid = true;
  for (const row of rows) {
    const quantity = parseInventoryQuantity(row.quantity);
    if (!row.resourceId || !quantity) { valid = false; continue; }
    const entry = { resourceId: row.resourceId, quantityMilli: quantity };
    if (!row.optionId) recipe.base.push(entry);
    else { let option = recipe.options.find(option => option.optionId === row.optionId); if (!option) { option = { optionId: row.optionId, entries: [] }; recipe.options.push(option); } option.entries.push(entry); }
  }
  const change = (key: number, field: keyof Omit<Row, "key">, value: string) => setRows(rows.map(row => row.key === key ? { ...row, [field]: value } : row));
  const baseCost = recipe.base.reduce((sum, entry) => sum + BigInt(entry.quantityMilli) * BigInt(resources.find(resource => resource.id === entry.resourceId)?.unitCostInCents ?? 0) / BigInt(1000), BigInt(0));
  const money = (value: bigint) => value > BigInt(Number.MAX_SAFE_INTEGER) || value < -BigInt(Number.MAX_SAFE_INTEGER) ? "بیش از سقف نمایش عدد" : formatMoneyFromMinorUnits(Number(value), { currency });
  return <ActionForm action={saveInventoryRecipe} className="space-y-4">
    <input type="hidden" name="restaurantSlug" value={slug} /><input type="hidden" name="menuItemId" value={item.id} /><input type="hidden" name="version" value={item.version} /><input type="hidden" name="recipe" value={JSON.stringify(recipe)} />
    <p className="text-sm leading-6 text-muted-foreground">مصرف پایه برای یک عدد آیتم است. مصرف هر سایز یا افزودنی فقط هنگام انتخاب همان گزینه اضافه می‌شود. نبود دستور مصرف، رفتار قبلی آیتم را حفظ می‌کند.</p>
    {rows.map(row => <div className="grid items-end gap-3 rounded-xl border p-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_8rem_auto]" key={row.key}>
      <div className="space-y-2"><Label htmlFor={`resource-${row.key}`}>منبع</Label><select required className={selectClass} id={`resource-${row.key}`} value={row.resourceId} onChange={event => change(row.key, "resourceId", event.target.value)}><option value="">انتخاب</option>{resources.map(resource => <option key={resource.id} value={resource.id}>{resource.name} ({INVENTORY_UNITS[resource.unit]})</option>)}</select></div>
      <div className="space-y-2"><Label htmlFor={`option-${row.key}`}>زمان مصرف</Label><select className={selectClass} id={`option-${row.key}`} value={row.optionId} onChange={event => change(row.key, "optionId", event.target.value)}><option value="">همیشه؛ مصرف پایه</option>{item.options.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}</select></div>
      <div className="space-y-2"><Label htmlFor={`quantity-${row.key}`}>مقدار برای یک آیتم</Label><Input className="min-h-11" id={`quantity-${row.key}`} inputMode="decimal" required value={row.quantity} onChange={event => change(row.key, "quantity", event.target.value)} /></div>
      <Button className="min-h-11" type="button" variant="outline" aria-label="حذف ردیف مصرف" onClick={() => setRows(rows.filter(item => item.key !== row.key))}><Trash2 className="size-4" /></Button>
    </div>)}
    {!rows.length ? <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">این آیتم فعلاً محدودیت موجودی ندارد.</p> : null}
    {recipe.base.length ? <div className="space-y-2 rounded-xl bg-muted/40 p-4 text-sm"><p>هزینهٔ منابع پایهٔ تعریف‌شده: {money(baseCost)}</p><p>فروش پایه: {money(BigInt(item.priceInCents))} · حاشیهٔ برآوردی منابع پایه: {money(BigInt(item.priceInCents) - baseCost)}</p><p className="text-xs leading-6 text-muted-foreground">فقط مواد تعریف‌شده در این دستور؛ مصرف سایز/افزودنی، مالیات، تخفیف، ضایعات، دستمزد و هزینه‌های ثابت در حاشیهٔ پایه منظور نشده‌اند. سود خالص نیست.</p></div> : null}
    <div className="flex flex-wrap gap-2"><Button className="min-h-11" type="button" variant="outline" disabled={rows.length >= 100 || !resources.length} onClick={() => { setRows([...rows, { key: next, resourceId: "", optionId: "", quantity: "1" }]); setNext(next + 1); }}><Plus className="size-4" /> افزودن مصرف</Button><Button className="min-h-11" disabled={!valid} type="submit">ذخیرهٔ دستور مصرف</Button></div>
  </ActionForm>;
}
