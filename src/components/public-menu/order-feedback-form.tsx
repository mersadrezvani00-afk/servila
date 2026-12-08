"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const scoreOptions = [1, 2, 3, 4, 5];

function RatingField({ label, name }: { label: string; name: string }) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {scoreOptions.map(score => (
          <label key={score} className="cursor-pointer">
            <input className="peer sr-only" name={name} type="radio" value={score} />
            <span className="grid size-11 place-items-center rounded-lg border text-sm peer-checked:border-primary peer-checked:bg-primary peer-checked:text-primary-foreground peer-focus-visible:ring-2 peer-focus-visible:ring-ring">
              {score.toLocaleString("fa-IR")}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function OrderFeedbackForm({
  endpoint, token, feedback,
}: {
  endpoint: string;
  token: string;
  feedback: { submitted: boolean; foods: { id: string; name: string }[] };
}) {
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!submitted && !feedback.submitted && !feedback.foods.length) return null;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError("");
    const values = new FormData(event.currentTarget);
    const service = values.get("service");
    const foods = feedback.foods.flatMap(({ id }) => {
      const value = values.get(id);
      return value === null ? [] : [{ itemId: id, rating: Number(value) }];
    });
    const comment = String(values.get("comment") ?? "").trim();
    if (service === null && !foods.length && !comment) {
      setError("یک امتیاز انتخاب کنید یا نظرتان را بنویسید.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json" },
        referrerPolicy: "no-referrer", cache: "no-store",
        body: JSON.stringify({
          token, serviceRating: service === null ? undefined : Number(service), foods,
          comment: comment || undefined, allowPublication: Boolean(comment) && values.has("allowPublication"),
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.submitted) {
        setError(result.message ?? result.error?.message ?? "بازخورد ذخیره نشد. دوباره تلاش کنید.");
        return;
      }
      setSubmitted(true);
    } catch {
      setError("بازخورد ذخیره نشد. دوباره تلاش کنید.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader><CardTitle>بازخورد سفارش</CardTitle></CardHeader>
      <CardContent>
        {submitted || feedback.submitted ? (
          <p className="text-sm text-primary" role="status">بازخورد این سفارش ثبت شد. سپاس از شما.</p>
        ) : (
          <form className="space-y-4" onSubmit={submit}>
            <p className="text-sm leading-6 text-muted-foreground">غذا و زمان سرو یا تحویل را جدا امتیاز دهید. ۱ کمترین و ۵ بیشترین امتیاز است.</p>
            <RatingField label="زمان سرو یا تحویل" name="service" />
            {feedback.foods.map(food => <RatingField key={food.id} label={food.name} name={food.id} />)}
            <label className="grid gap-2 text-sm font-medium">
              نظر دربارهٔ تجربهٔ سفارش
              <textarea name="comment" rows={3} maxLength={400} className="w-full rounded-lg border bg-background px-3 py-2" />
            </label>
            <label className="flex items-start gap-2 text-sm leading-6">
              <input name="allowPublication" type="checkbox" className="mt-1.5 size-4 shrink-0" />
              <span>اجازه می‌دهم متن نظر و امتیاز زمان سرو پس از بررسی مدیر بدون نام منتشر شوند. شماره تماس یا اطلاعات شخصی را در متن وارد نکنید.</span>
            </label>
            {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
            <Button disabled={busy} type="submit">{busy ? "در حال ثبت…" : "ثبت بازخورد"}</Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
