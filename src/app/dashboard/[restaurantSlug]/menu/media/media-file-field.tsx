"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatLocalizedNumber } from "@/lib/localization";
import { maxMenuMediaBytes, menuMediaFormats, type MenuMediaKind } from "@/lib/menu-media";

type Asset = { id: string; sizeBytes: number };

export function MediaFileField({ slug, itemId, kind, existing }: { slug: string; itemId?: string; kind: MenuMediaKind; existing?: Asset }) {
  const id = useId();
  const [file, setFile] = useState<File>();
  const [asset, setAsset] = useState(existing);
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  const format = menuMediaFormats[kind];

  async function save(method: "PUT" | "DELETE") {
    if (busy || (method === "PUT" && !file)) return;
    if (method === "PUT" && file && (file.size === 0 || file.size > maxMenuMediaBytes || !file.name.toLowerCase().endsWith(`.${format.extension}`))) {
      setFeedback(`یک فایل .${format.extension} با حجم کمتر از ۸ مگابایت انتخاب کنید.`);
      return;
    }
    setBusy(true);
    setFeedback("");
    try {
      const query = new URLSearchParams({ kind });
      if (itemId) query.set("item", itemId);
      if (asset) query.set("previous", asset.id);
      const response = await fetch(`/api/dashboard/${encodeURIComponent(slug)}/menu-media?${query}`, { method, body: method === "PUT" ? file : undefined });
      const result = await response.json().catch(() => null) as { error?: string; media?: Asset | null } | null;
      if (!response.ok || !result) throw new Error(result?.error ?? "ذخیرهٔ فایل انجام نشد.");
      setAsset(result.media ?? undefined);
      setFile(undefined);
      setFeedback(method === "PUT" ? "فایل بارگذاری شد." : "فایل حذف شد.");
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "عملیات انجام نشد.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset className="space-y-3 rounded-xl border p-4" disabled={busy}>
      <Label htmlFor={id}>{format.label}</Label>
      <Input id={id} type="file" accept={`.${format.extension}`} aria-describedby={`${id}-size`} className="min-h-11" onChange={event => {
        setFile(event.target.files?.[0]);
        event.target.value = "";
        setFeedback("");
      }} />
      <p id={`${id}-size`} className="text-sm text-muted-foreground">{file ? <bdi>{file.name}</bdi> : "حداکثر ۸ مگابایت"}{asset ? ` · فایل فعلی ${formatLocalizedNumber(asset.sizeBytes / 1024, { maximumFractionDigits: 1 })} کیلوبایت` : ""}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" className="min-h-11" onClick={() => void save("PUT")} disabled={!file}>{asset ? "جایگزینی فایل" : "بارگذاری فایل"}</Button>
        {asset ? <Button type="button" className="min-h-11" variant="outline" onClick={() => void save("DELETE")}>حذف فایل</Button> : null}
      </div>
      <p role="status" className="text-sm" aria-live="polite">{busy ? "در حال ذخیرهٔ فایل…" : feedback}</p>
    </fieldset>
  );
}
