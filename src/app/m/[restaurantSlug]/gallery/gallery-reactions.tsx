"use client";

import { Heart } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Reaction = { kind: "like"; liked: boolean } | { kind: "comment"; comment: string } | { kind: "report"; reason: string };

export function GalleryReactions({ slug, photoId, likes, reasons }: { slug: string; photoId: string; likes: number; reasons: Record<string, string> }) {
  const [liked, setLiked] = useState(false);
  const [count, setCount] = useState(likes);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>();
  const [browser, setBrowser] = useState<string>();
  useEffect(() => {
    if (!crypto.randomUUID) return;
    try {
      const key = "servila:gallery:browser";
      const known = localStorage.getItem(key);
      const id = known ?? crypto.randomUUID();
      if (!known) localStorage.setItem(key, id);
      setBrowser(id);
      setLiked(localStorage.getItem(`servila:gallery:like:${photoId}`) === "1");
    } catch {
      setBrowser(crypto.randomUUID());
    }
  }, [photoId]);

  async function send(input: Reaction) {
    if (!browser || pending) return;
    setPending(true);
    setNotice(undefined);
    try {
      const response = await fetch(`/api/public/${encodeURIComponent(slug)}/gallery/${photoId}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...input, browser }), cache: "no-store",
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.saved) {
        setNotice({ text: result?.message ?? result?.error?.message ?? "درخواست انجام نشد. دوباره تلاش کنید.", error: true });
        return;
      }
      if (input.kind === "like") {
        setCount(result.likes);
        setLiked(input.liked);
        try { localStorage.setItem(`servila:gallery:like:${photoId}`, input.liked ? "1" : "0"); } catch { /* The current page still shows the result. */ }
      } else setNotice({ text: input.kind === "comment" ? "نظر در صف بررسی ثبت شد." : "گزارش به مجموعه رسید." });
    } catch { setNotice({ text: "ارتباط برقرار نشد. دوباره تلاش کنید.", error: true }); }
    finally { setPending(false); }
  }

  function submit(event: FormEvent<HTMLFormElement>, kind: "comment" | "report") {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (kind === "comment") void send({ kind, comment: String(form.get("comment")) });
    else void send({ kind, reason: String(form.get("reason")) });
  }
  return <div className="space-y-2">
    <Button variant="outline" size="sm" type="button" aria-pressed={liked} disabled={!browser || pending} onClick={() => void send({ kind: "like", liked: !liked })}>
      <Heart aria-hidden="true" fill={liked ? "currentColor" : "none"} /> پسندیدن · {count.toLocaleString("fa-IR")}
    </Button>
    <details>
      <summary className="min-h-11 cursor-pointer py-2 text-sm">ثبت نظر یا گزارش عکس</summary>
      <div className="space-y-3">
        <form onSubmit={event => submit(event, "comment")} className="flex flex-wrap items-end gap-2">
          <label className="grid flex-1 gap-1 text-sm">نظر قابل انتشار<Input name="comment" required maxLength={250} /></label>
          <Button type="submit" size="sm" disabled={!browser || pending}>ارسال نظر</Button>
        </form>
        <form onSubmit={event => submit(event, "report")} className="flex flex-wrap items-end gap-2">
          <label className="grid flex-1 gap-1 text-sm">دلیل گزارش
            <select name="reason" required className="h-9 rounded-md border bg-background px-2">
              <option value="">انتخاب کنید</option>{Object.entries(reasons).map(([key, value]) => <option value={key} key={key}>{value}</option>)}
            </select>
          </label>
          <Button type="submit" size="sm" variant="outline" disabled={!browser || pending}>گزارش عکس</Button>
        </form>
      </div>
    </details>
    {notice ? <p role={notice.error ? "alert" : "status"} className={notice.error ? "text-sm text-destructive" : "text-sm text-primary"}>{notice.text}</p> : null}
  </div>;
}
