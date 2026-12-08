"use client";

import { useState, type ChangeEvent, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatLocalizedNumber } from "@/lib/localization";
import { DEFAULT_DRAFT_CATEGORY, MENU_DRAFT_TEXT_LIMIT, menuDraftImportRows, parseMenuDraft, type MenuDraftRow } from "@/lib/menu-draft";
import type { MenuImportFileRow } from "@/lib/menu-import-file";

type Props = {
  disabled: boolean;
  onChange: () => void;
  onPreview: (rows: MenuImportFileRow[]) => void;
};

const fields = [
  ["name", "نام آیتم"],
  ["category", "دسته"],
  ["price", "قیمت"],
] as const;

export function MenuDraftForm({ disabled, onChange, onPreview }: Props) {
  const [source, setSource] = useState("");
  const [category, setCategory] = useState(DEFAULT_DRAFT_CATEGORY);
  const [language, setLanguage] = useState<"fas" | "eng">("fas");
  const [rows, setRows] = useState<MenuDraftRow[]>([]);
  const [uncertainPrices, setUncertainPrices] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [progress, setProgress] = useState<number>();
  const busy = disabled || progress !== undefined;

  function prepare(text: string, categoryName: string, pricesToReview: string[]) {
    onChange();
    setRows([]);
    setError("");
    try {
      const draft = parseMenuDraft(text, categoryName, pricesToReview);
      if (!draft.length) { setError("دست‌کم یک سطر آیتم وارد کنید."); return; }
      setRows(draft);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "آماده‌سازی پیش‌نویس انجام نشد.");
    }
  }

  async function readPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file || busy) return;
    setProgress(0);
    setError("");
    try {
      const { readMenuPhoto } = await import("@/lib/menu-photo-reader");
      const extracted = await readMenuPhoto(file, language, setProgress);
      if (extracted.text.length > MENU_DRAFT_TEXT_LIMIT) throw new Error("متن عکس بیش از حد طولانی است. عکس را به چند بخش تقسیم کنید.");
      setSource(extracted.text);
      setUncertainPrices(extracted.uncertainPrices);
      prepare(extracted.text, category, extracted.uncertainPrices);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "خواندن عکس انجام نشد.");
    } finally {
      setProgress(undefined);
    }
  }

  function changeRow(line: number, field: keyof Omit<MenuDraftRow, "line">, value: string) {
    onChange();
    setRows(current => current.map(row => row.line === line ? { ...row, [field]: value } : row));
  }

  function assignCategoryFromRow(heading: MenuDraftRow) {
    if (heading.name.trim().length < 2 || heading.name.trim().length > 120) return;
    onChange();
    setRows(current => {
      const start = current.findIndex(row => row.line === heading.line);
      if (start < 0) return current;
      const next = current.findIndex((row, index) => index > start && row.category !== heading.category);
      const end = next === -1 ? current.length : next;
      return [...current.slice(0, start), ...current.slice(start + 1, end).map(row => ({ ...row, category: heading.name.trim() })), ...current.slice(end)];
    });
  }

  function preview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (rows.length && !busy) onPreview(menuDraftImportRows(rows));
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle role="heading" aria-level={2}>عکس یا متن منو</CardTitle>
        <CardDescription>عکس در همین مرورگر خوانده می‌شود. نام و قیمت هر آیتم را پیش از پیش‌نمایش بررسی کنید.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="draft-photo">عکس منو</Label>
            <Input id="draft-photo" type="file" accept="image/jpeg,image/png,image/webp" className="min-h-11" aria-describedby="draft-photo-hint" onChange={readPhoto} />
            <p id="draft-photo-hint" className="text-xs text-muted-foreground">JPG، PNG یا WebP تا ۸ مگابایت.</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="draft-language">زبان خواندن عکس</Label>
            <select id="draft-language" value={language} onChange={event => setLanguage(event.target.value === "eng" ? "eng" : "fas")} className="min-h-11 w-full rounded-md border border-input bg-background px-3 text-sm">
              <option value="fas">فارسی</option><option value="eng">انگلیسی</option>
            </select>
          </div>
        </fieldset>
        {progress !== undefined ? <p role="status" className="text-sm text-muted-foreground">{progress ? `در حال خواندن عکس · ${formatLocalizedNumber(progress)}٪` : "در حال آماده‌سازی خواندن عکس…"}</p> : null}
        <form className="space-y-3" onSubmit={event => { event.preventDefault(); prepare(source, category, uncertainPrices); }}>
          <div className="space-y-2">
            <Label htmlFor="draft-source">متن منو</Label>
            <textarea id="draft-source" disabled={busy} aria-describedby="draft-source-hint" maxLength={MENU_DRAFT_TEXT_LIMIT} rows={5} className="w-full rounded-md border border-input bg-background p-3 text-sm" value={source} onChange={event => { setSource(event.target.value); setRows([]); setError(""); onChange(); }} />
            <p id="draft-source-hint" className="text-xs leading-6 text-muted-foreground">هر آیتم را در یک سطر بنویسید، مثل «اسپرسو ۱۲۰٬۰۰۰ تومان». برای دسته، یک سطر جدا مانند «نوشیدنی:» بنویسید.</p>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-48 flex-1 space-y-2">
              <Label htmlFor="draft-category">دستهٔ پیش‌فرض</Label>
              <Input id="draft-category" disabled={busy} maxLength={120} className="min-h-11" value={category} onChange={event => { setCategory(event.target.value); setRows([]); onChange(); }} />
            </div>
            <Button type="submit" variant="outline" disabled={busy || !source.trim()} className="min-h-11">ساخت پیش‌نویس از متن</Button>
          </div>
        </form>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        {rows.length ? (
          <form onSubmit={preview} className="space-y-3">
            <p className="text-sm text-muted-foreground" role="status">{formatLocalizedNumber(rows.length)} ردیف آمادهٔ بازبینی است. قیمت‌های خالی را تکمیل کنید.</p>
            {rows.map(row => (
              <fieldset key={row.line} disabled={busy} className="grid gap-3 rounded-lg border p-3 sm:grid-cols-[2fr_1fr_1fr_1fr_auto] sm:items-end">
                <legend className="px-1 text-sm font-medium">سطر {formatLocalizedNumber(row.line)}</legend>
                {fields.map(([field, label]) => (
                  <div key={field} className="space-y-2">
                    <Label htmlFor={`draft-${row.line}-${field}`}>{label}</Label>
                    <Input id={`draft-${row.line}-${field}`} required className="min-h-11" inputMode={field === "price" ? "decimal" : undefined} maxLength={field === "price" ? 32 : 120} value={row[field]} onChange={event => changeRow(row.line, field, event.target.value)} />
                  </div>
                ))}
                <div className="space-y-2">
                  <Label htmlFor={`draft-${row.line}-currency`}>واحد پول</Label>
                  <select id={`draft-${row.line}-currency`} value={row.currency} onChange={event => changeRow(row.line, "currency", event.target.value)} className="min-h-11 w-full rounded-md border border-input bg-background px-2 text-sm">
                    <option value="">واحد رستوران</option><option value="TOMAN">تومان</option><option value="IRR">ریال</option><option value="USD">دلار</option>
                  </select>
                </div>
                <Button type="button" variant="outline" className="min-h-11" aria-label={`حذف سطر ${formatLocalizedNumber(row.line)}`} onClick={() => { onChange(); setRows(current => current.filter(entry => entry.line !== row.line)); }}>حذف</Button>
                {!row.price && row.name.trim().length >= 2 && row.name.trim().length <= 120 ? (
                  <Button type="button" variant="ghost" className="min-h-11 justify-self-start sm:col-span-full" onClick={() => assignCategoryFromRow(row)}>استفاده به‌عنوان عنوان دسته</Button>
                ) : null}
              </fieldset>
            ))}
            <Button type="submit" disabled={busy} className="min-h-11">پیش‌نمایش تغییرات</Button>
          </form>
        ) : null}
      </CardContent>
    </Card>
  );
}
