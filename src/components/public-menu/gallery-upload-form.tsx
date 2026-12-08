"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function GalleryUploadForm({ endpoint, token, slug, existing }: {
  endpoint: string; token: string; slug: string; existing: "PENDING" | "PUBLISHED" | "REJECTED" | "REMOVED" | null;
}) {
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const body = new FormData(event.currentTarget);
    body.set("token", token);
    const file = body.get("file");
    if (!(file instanceof File) || !file.size || file.size > 3_000_000) { setError("یک عکس تا ۳ مگابایت انتخاب کنید."); return; }
    setError("");
    setPending(true);
    try {
      const response = await fetch(`${endpoint}/gallery`, { method: "POST", body, referrerPolicy: "no-referrer", cache: "no-store" });
      if (!response.ok) { const result = await response.json(); setError(result.message ?? result.error?.message ?? "ارسال عکس انجام نشد."); return; }
      setSent(true);
    } catch { setError("ارسال عکس تأیید نشد. دوباره تلاش کنید."); }
    finally { setPending(false); }
  }
  return <section className="space-y-3 rounded-xl border bg-card p-5">
    <h2 className="text-lg font-bold">عکس تجربهٔ سفارش</h2>
    {sent || existing === "PENDING" ? <p role="status" className="text-sm">عکس شما در صف بررسی مجموعه است.</p> :
      existing === "PUBLISHED" ? <Link className="text-sm text-primary underline" href={`/m/${slug}/gallery`}>مشاهدهٔ گالری مشتریان</Link> :
      <form className="space-y-3" onSubmit={submit}>
        <label className="grid gap-2 text-sm">عکس JPEG، PNG یا WebP تا ۳ مگابایت
          <Input type="file" name="file" accept="image/jpeg,image/png,image/webp" required />
        </label>
        <label className="grid gap-2 text-sm">توضیح عکس<Input name="caption" maxLength={250} /></label>
        <label className="flex items-start gap-2 text-sm leading-6">
          <input required name="consent" value="yes" type="checkbox" className="mt-1.5 size-4 shrink-0" />
          <span>اجازه می‌دهم عکس و توضیح پس از بررسی در گالری عمومی نمایش داده شوند.</span>
        </label>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        <Button type="submit" disabled={pending}>{pending ? "در حال ارسال…" : "ارسال عکس"}</Button>
      </form>}
  </section>;
}
