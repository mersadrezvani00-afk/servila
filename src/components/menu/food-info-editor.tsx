"use client";

import { useId, useState } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { foodInfoSchema, foodInfoTerms, readFoodInfo, type FoodInfo } from "@/lib/menu-food-info";

const fields = [
  ["ingredients", "مواد تشکیل‌دهنده"],
  ["contains", "آلرژن‌های موجود (اعلام رستوران)"],
  ["doesNotContain", "موادی که نبودشان اعلام شده"],
  ["labels", "برچسب‌های غذایی"],
] as const;
type Draft = Record<keyof FoodInfo, string>;

function foodLists(draft: Draft): FoodInfo {
  return { ingredients: foodInfoTerms(draft.ingredients), contains: foodInfoTerms(draft.contains),
    doesNotContain: foodInfoTerms(draft.doesNotContain), labels: foodInfoTerms(draft.labels) };
}

export function FoodInfoEditor({ value, name, onChange }: { value: unknown; name?: string; onChange?: (info: FoodInfo | undefined) => void }) {
  const id = useId();
  const [draft, setDraft] = useState<Draft>(() => {
    const info = readFoodInfo(value);
    return { ingredients: info?.ingredients.join("، ") ?? "", contains: info?.contains.join("، ") ?? "",
      doesNotContain: info?.doesNotContain.join("، ") ?? "", labels: info?.labels.join("، ") ?? "" };
  });
  const info = foodLists(draft);
  const valid = foodInfoSchema.safeParse(info);
  return <div className="space-y-3">
    {name ? <input name={name} type="hidden" value={JSON.stringify(Object.values(info).some(values => values.length) ? info : null)} /> : null}
    <p className="text-xs leading-6 text-muted-foreground">موارد را با ویرگول جدا کنید. خانهٔ خالی به‌عنوان «اطلاعات ثبت نشده» نمایش داده می‌شود.</p>
    <div className="grid gap-3 sm:grid-cols-2">
      {fields.map(([key, label]) => <div className="space-y-2" key={key}>
        <Label htmlFor={`${id}-${key}`}>{label}</Label>
        <Input id={`${id}-${key}`} maxLength={1300} value={draft[key]} onChange={event => {
          const next = { ...draft, [key]: event.target.value };
          const lists = foodLists(next);
          setDraft(next);
          onChange?.(Object.values(lists).some(values => values.length) ? lists : undefined);
        }} />
      </div>)}
    </div>
    {!valid.success ? <p className="text-xs text-destructive" role="alert">{valid.error.issues.find(issue => issue.path[0] === "doesNotContain")?.message ?? "هر فهرست حداکثر ۲۰ مورد و هر مورد حداکثر ۶۰ نویسه دارد."}</p> : null}
  </div>;
}
