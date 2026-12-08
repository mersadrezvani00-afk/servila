"use client";

import { useState, useTransition, type FormEvent } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatLocalizedNumber, formatMoneyFromMinorUnits } from "@/lib/localization";
import { readMenuImportFile, type MenuImportFileRow } from "@/lib/menu-import-file";
import type { MenuImportPreview, MenuImportResult } from "@/lib/menu-import";
import { confirmMenuImport, previewMenuImport } from "./actions";
import { MenuDraftForm } from "./menu-draft-form";

const template = "\uFEFFشناسه,دسته,نام,قیمت,وضعیت,افزودنی‌ها\r\n,غذاهای آزمایشی,خوراک آزمایشی,۱۸۰۰۰۰,موجود,زیتون=۱۰۰۰۰ | لیمو=۰\r\n";
const statusLabel = { create: "ایجاد", update: "تغییر قیمت", unchanged: "بدون تغییر", duplicate: "تکراری", error: "خطادار" };

export function MenuImportForm({ restaurantSlug }: { restaurantSlug: string }) {
  const [preview, setPreview] = useState<MenuImportPreview>();
  const [result, setResult] = useState<MenuImportResult>();
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  function clearPreview() { setPreview(undefined); setResult(undefined); setConfirmed(false); setError(""); }

  async function inspectRows(rows: MenuImportFileRow[]) {
    const input = JSON.stringify(rows);
    if (new TextEncoder().encode(input).byteLength > 750_000) throw new Error("حجم ردیف‌های فایل بیش از حد مجاز است.");
    const response = await previewMenuImport(restaurantSlug, input);
    if (response.success && response.data) setPreview(response.data);
    else setError(response.message);
  }

  function startPreview(readRows: () => MenuImportFileRow[] | Promise<MenuImportFileRow[]>) {
    clearPreview();
    startTransition(async () => {
      try {
        await inspectRows(await readRows());
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "خواندن ردیف‌های منو انجام نشد.");
      }
    });
  }

  function inspect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const upload = new FormData(event.currentTarget).get("menuFile");
    clearPreview();
    if (!(upload instanceof File) || !upload.size) { setError("یک فایل منو انتخاب کنید."); return; }
    startPreview(() => readMenuImportFile(upload));
  }

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!preview?.batchId || !confirmed || pending) return;
    const { batchId } = preview;
    setError("");
    startTransition(async () => {
      try {
        const response = await confirmMenuImport(restaurantSlug, batchId, confirmed);
        if (response.success && response.data) setResult(response.data);
        else setError(response.message);
      } catch {
        setError("نتیجهٔ ثبت دریافت نشد. همان پیش‌نمایش را دوباره تأیید کنید.");
      }
    });
  }

  return (
    <div className="space-y-5" aria-busy={pending}>
      <Card>
        <CardHeader>
          <CardTitle>فایل Excel یا CSV</CardTitle>
          <CardDescription>حداکثر ۲۵۰ ردیف و ۵۱۲ کیلوبایت. برای Excel از نخستین برگه استفاده می‌شود.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form className="flex flex-wrap items-end gap-3" onSubmit={inspect}>
            <div className="min-w-56 flex-1 space-y-2">
              <Label htmlFor="menu-import-file">فایل منو</Label>
              <Input accept=".csv,.xlsx" disabled={pending} id="menu-import-file" name="menuFile" onChange={clearPreview} required type="file" />
            </div>
            <Button disabled={pending} type="submit">{pending && !preview ? "در حال بررسی…" : "پیش‌نمایش فایل"}</Button>
            <Button asChild variant="outline"><a download="menu-import-template.csv" href={`data:text/csv;charset=utf-8,${encodeURIComponent(template)}`}>دریافت فایل نمونه</a></Button>
          </form>
          <details className="rounded-xl border px-4 py-3 text-sm leading-7">
            <summary className="cursor-pointer font-medium">راهنمای ستون‌ها</summary>
            <ul className="mt-2 list-inside list-disc space-y-1 text-muted-foreground">
              <li>برای ایجاد، «شناسه» را خالی بگذارید و نام دسته، نام آیتم و قیمت را وارد کنید.</li>
              <li>برای تغییر قیمت، شناسهٔ ثابت آیتم را از خروجی منو بگیرید. در ردیف دارای شناسه، فقط قیمت تغییر می‌کند.</li>
              <li>«قیمت» در واحد پول رستوران و <bdi>priceInCents</bdi> در کوچک‌ترین واحد پول است. تنها یکی را پر کنید.</li>
              <li>وضعیت را «موجود» یا «ناموجود» بنویسید. برای افزودنی ساده از «نام=مبلغ | نام=مبلغ» استفاده کنید.</li>
            </ul>
          </details>
        </CardContent>
      </Card>
      <MenuDraftForm disabled={pending} onChange={clearPreview} onPreview={rows => startPreview(() => rows)} />
      {error ? <p className="rounded-xl border border-destructive/30 px-4 py-3 text-sm text-destructive" role="alert">{error}</p> : null}
      {preview ? (
        <Card>
          <CardHeader><CardTitle>پیش‌نمایش تغییرات</CardTitle><CardDescription>{formatLocalizedNumber(preview.rows.length)} ردیف بررسی شد.</CardDescription></CardHeader>
          <CardContent className="space-y-4">
            <div className="overflow-x-auto rounded-xl border">
              <table className="w-full min-w-[680px] text-right text-sm">
                <thead className="bg-muted/60"><tr><th className="px-3 py-3">ردیف</th><th className="px-3 py-3">آیتم</th><th className="px-3 py-3">دسته</th><th className="px-3 py-3">قیمت</th><th className="px-3 py-3">نتیجه</th></tr></thead>
                <tbody className="divide-y">
                  {preview.rows.map(row => <tr key={row.line}>
                    <td className="px-3 py-3">{formatLocalizedNumber(row.line)}</td>
                    <td className="px-3 py-3"><span className="font-medium">{row.name}</span>
                      {row.description ? <p className="text-xs leading-5 text-muted-foreground">{row.description}</p> : null}
                      {row.isAvailable !== undefined ? <p className="text-xs leading-5 text-muted-foreground">{row.isAvailable ? "موجود" : "ناموجود"}</p> : null}
                      {row.modifiers?.length ? <details className="mt-1 text-xs leading-5"><summary className="cursor-pointer">سایز و افزودنی</summary>
                        {row.modifiers.map(group => <div key={group.id}><p className="font-medium">{group.name}</p><ul className="list-inside list-disc text-muted-foreground">{group.options.map(option => <li key={option.id}>{option.name} · {formatMoneyFromMinorUnits(option.priceInCents, { currency: preview.currency })}{!option.isAvailable ? " · ناموجود" : ""}</li>)}</ul></div>)}
                      </details> : null}
                    </td>
                    <td className="px-3 py-3">{row.category ?? "—"}</td>
                    <td className="px-3 py-3">{row.oldPrice !== undefined ? <span className="block text-xs text-muted-foreground">قبلی · {formatMoneyFromMinorUnits(row.oldPrice, { currency: preview.currency })}</span> : null}{row.price !== undefined ? formatMoneyFromMinorUnits(row.price, { currency: preview.currency }) : "—"}</td>
                    <td className="px-3 py-3"><Badge className={row.status === "error" || row.status === "duplicate" ? "border-destructive/30 bg-destructive/10 text-destructive" : undefined} variant="outline">{statusLabel[row.status]}</Badge>{row.message ? <p className="mt-1 text-xs leading-5 text-muted-foreground">{row.message}</p> : null}</td>
                  </tr>)}
                </tbody>
              </table>
            </div>
            {result ? <p className="rounded-xl border bg-muted/40 p-4 text-sm" role="status">{result.alreadyApplied ? "این پیش‌نمایش قبلاً اعمال شد." : "تغییرات منو ثبت شد."} {formatLocalizedNumber(result.created)} آیتم ایجاد، {formatLocalizedNumber(result.updated)} قیمت به‌روز و {formatLocalizedNumber(result.categories)} دسته ایجاد شد.</p> : preview.batchId ? (
              <form className="flex flex-wrap items-center gap-3" onSubmit={apply}>
                <Label className="flex items-center gap-2"><input checked={confirmed} className="size-5 accent-primary" disabled={pending} onChange={event => setConfirmed(event.target.checked)} required type="checkbox" />تغییرات همین پیش‌نمایش را تأیید می‌کنم.</Label>
                <Button disabled={!confirmed || pending} type="submit">{pending ? "در حال اعمال…" : "اعمال تغییرات"}</Button>
              </form>
            ) : <p className="rounded-xl border bg-muted/40 p-4 text-sm">{preview.rows.some(row => row.status === "error" || row.status === "duplicate") ? "برای اعمال فایل، ردیف‌های خطادار و تکراری را اصلاح کنید." : "همهٔ قیمت‌ها به‌روزند. تغییری برای اعمال وجود ندارد."}</p>}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
