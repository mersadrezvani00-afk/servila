"use client";

import { useId, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FoodInfoEditor } from "@/components/menu/food-info-editor";
import { MAX_ITEM_PRICE, MAX_MODIFIER_GROUPS, MAX_MODIFIER_OPTIONS, modifierGroupsSchema, readModifierGroups, type ModifierGroup } from "@/lib/menu-modifiers";

export function ModifierGroupsEditor({ value }: { value?: unknown }) {
  const prefix = useId();
  const [groups, setGroups] = useState<ModifierGroup[]>(() => readModifierGroups(value));
  const validation = modifierGroupsSchema.safeParse(groups);
  function update(id: string, patch: Partial<ModifierGroup>) {
    setGroups((current) => current.map((group) => group.id === id ? { ...group, ...patch } : group));
  }
  function addGroup(required: boolean) {
    setGroups((current) => [...current, {
      id: crypto.randomUUID(), name: required ? "سایز" : "افزودنی",
      minSelections: required ? 1 : 0, maxSelections: required ? 1 : 2,
      options: (required ? ["کوچک", "بزرگ"] : ["افزودنی اول", "افزودنی دوم"]).map((name) => ({
        id: crypto.randomUUID(), name, priceInCents: 0, isAvailable: true,
      })),
    }]);
  }
  return (
    <section className="space-y-4 rounded-2xl border bg-muted/10 p-4" aria-label="سایز و افزودنی‌های آیتم">
      <input name="modifierGroups" type="hidden" value={JSON.stringify(groups)} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold">۴. سایز و افزودنی‌ها</h3>
          <p className="mt-1 max-w-xl text-sm leading-6 text-muted-foreground">قیمت هر گزینه به مبلغ پایه آیتم اضافه می‌شود؛ با همان واحد فیلد مبلغ پایه (برای دلار و یورو، سنت). برای سایز کوچک قیمت اضافه را صفر و برای بزرگ، اختلاف قیمت را وارد کنید.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button className="min-h-11" disabled={groups.length >= MAX_MODIFIER_GROUPS} onClick={() => addGroup(true)} type="button" variant="outline"><Plus aria-hidden="true" className="size-4" />گروه سایز</Button>
          <Button className="min-h-11" disabled={groups.length >= MAX_MODIFIER_GROUPS} onClick={() => addGroup(false)} type="button" variant="outline"><Plus aria-hidden="true" className="size-4" />گروه افزودنی</Button>
        </div>
      </div>
      {!groups.length ? <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">این آیتم انتخاب اضافه ندارد و مثل قبل با مبلغ پایه سفارش داده می‌شود.</p> : null}
      {groups.map((group, index) => (
        <fieldset key={group.id} className="min-w-0 space-y-4 rounded-xl border bg-background p-4">
          <legend className="px-2 text-sm font-semibold">گروه {index + 1}</legend>
          <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
            <label className="space-y-2 text-sm" htmlFor={`${prefix}-${group.id}-name`}><span>نام گروه</span><Input className="min-h-11" id={`${prefix}-${group.id}-name`} maxLength={80} onChange={(event) => update(group.id, { name: event.target.value })} required value={group.name} /></label>
            <Button aria-label={`حذف گروه ${group.name}`} className="min-h-11 self-end" onClick={() => setGroups((current) => current.filter((entry) => entry.id !== group.id))} type="button" variant="ghost"><Trash2 aria-hidden="true" className="size-4" />حذف گروه</Button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-2 text-sm" htmlFor={`${prefix}-${group.id}-min`}><span>حداقل انتخاب (صفر = اختیاری)</span><Input className="min-h-11" id={`${prefix}-${group.id}-min`} min={0} max={MAX_MODIFIER_OPTIONS} type="number" value={group.minSelections} onChange={(event) => update(group.id, { minSelections: Number(event.target.value) })} required /></label>
            <label className="space-y-2 text-sm" htmlFor={`${prefix}-${group.id}-max`}><span>حداکثر انتخاب (یک = تک‌انتخابی)</span><Input className="min-h-11" id={`${prefix}-${group.id}-max`} min={1} max={group.options.length} type="number" value={group.maxSelections} onChange={(event) => update(group.id, { maxSelections: Number(event.target.value) })} required /></label>
          </div>
          <div className="space-y-3">
            {group.options.map((option) => (
              <div key={option.id} className="grid gap-3 rounded-xl border bg-muted/10 p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
                <label className="space-y-2 text-sm" htmlFor={`${prefix}-${option.id}-name`}><span>نام گزینه</span><Input className="min-h-11" id={`${prefix}-${option.id}-name`} maxLength={80} required value={option.name} onChange={(event) => update(group.id, { options: group.options.map((entry) => entry.id === option.id ? { ...entry, name: event.target.value } : entry) })} /></label>
                <label className="space-y-2 text-sm" htmlFor={`${prefix}-${option.id}-price`}><span>مبلغ اضافه</span><Input className="min-h-11" id={`${prefix}-${option.id}-price`} min={0} max={MAX_ITEM_PRICE} step={1} type="number" required value={option.priceInCents} onChange={(event) => update(group.id, { options: group.options.map((entry) => entry.id === option.id ? { ...entry, priceInCents: Number(event.target.value) } : entry) })} /></label>
                <div className="flex items-center justify-between gap-3 sm:self-end">
                  <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm"><input className="size-5 accent-primary" checked={option.isAvailable} type="checkbox" onChange={(event) => update(group.id, { options: group.options.map((entry) => entry.id === option.id ? { ...entry, isAvailable: event.target.checked } : entry) })} />موجود</label>
                  <Button aria-label={`حذف گزینه ${option.name}`} className="size-11 shrink-0" disabled={group.options.length === 1} onClick={() => { const options = group.options.filter((entry) => entry.id !== option.id); update(group.id, { options, maxSelections: Math.min(group.maxSelections, options.length) }); }} size="icon" type="button" variant="ghost"><Trash2 aria-hidden="true" className="size-4" /></Button>
                </div>
                <details className="rounded-lg border px-3 py-2 sm:col-span-3">
                  <summary className="cursor-pointer text-sm font-medium">اطلاعات غذایی {option.name || "این گزینه"}</summary>
                  <div className="mt-3"><FoodInfoEditor value={option.foodInfo} onChange={foodInfo => update(group.id, { options: group.options.map(entry => entry.id === option.id ? { ...entry, foodInfo } : entry) })} /></div>
                </details>
              </div>
            ))}
          </div>
          <Button className="min-h-11" disabled={group.options.length >= MAX_MODIFIER_OPTIONS} onClick={() => update(group.id, { options: [...group.options, { id: crypto.randomUUID(), name: "", priceInCents: 0, isAvailable: true }] })} type="button" variant="outline"><Plus aria-hidden="true" className="size-4" />افزودن گزینه</Button>
          <p className="text-xs leading-6 text-muted-foreground">{group.minSelections > 0 ? "انتخاب این گروه اجباری است." : "انتخاب این گروه اختیاری است."} ترتیب گروه‌ها و گزینه‌ها در منو و POS یکسان است. حذف یا ناموجود کردن گزینه، سفارش‌های ثبت‌شده قبلی را تغییر نمی‌دهد.</p>
        </fieldset>
      ))}
      {!validation.success ? <p className="rounded-xl border border-destructive/30 p-3 text-sm text-destructive" role="alert">نام گروه‌ها و گزینه‌ها، قیمت‌ها، حداقل/حداکثر و موجودی گزینه‌های اجباری را بررسی و کامل کنید.</p> : null}
    </section>
  );
}
