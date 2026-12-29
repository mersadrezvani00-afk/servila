"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { lastCaller } from "./actions";
export function Caller({ slug, apply }: { slug: string; apply: (phone: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function load() {
    setBusy(true);
    try {
      const phone = await lastCaller(slug);
      if (!phone) {
        setMessage("تماسی در دو دقیقهٔ اخیر ثبت نشده است.");
        return;
      }
      apply(phone);
      setMessage("شماره به فرم اضافه شد. آن را با تماس‌گیرنده تطبیق دهید.");
    } catch {
      setMessage("شناسهٔ تماس در دسترس نیست. شماره را دستی وارد کنید.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-1">
      <Button variant="outline" type="button" disabled={busy} onClick={load}>
        آخرین تماس
      </Button>
      {message && (
        <p role="status" className="text-xs">
          {message}
        </p>
      )}
    </div>
  );
}
