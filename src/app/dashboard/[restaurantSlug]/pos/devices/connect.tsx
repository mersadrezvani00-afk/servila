"use client";
import { useActionState, useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { deviceKinds } from "@/lib/device-options";
import { connectDevice } from "./actions";
export function Connect({ slug, categories }: { slug: string; categories: { id: string; name: string }[] }) {
  const [kind, setKind] = useState("KITCHEN");
  const [result, send, pending] = useActionState<{ message: string; token?: string }, FormData>(
    async (previous, form) => {
      const result = await connectDevice(previous, form);
      window.dispatchEvent(new Event("servila-device-update"));
      return result;
    },
    {
      message: "",
    },
  );
  return (
    <form action={send} className="space-y-3">
      <input type="hidden" name="restaurantSlug" value={slug} />
      <label className="block">
        نام دستگاه
        <Input name="label" placeholder="مثلاً چاپگر بار سرد" required minLength={2} maxLength={64} />
      </label>
      <label className="block">
        کاربرد
        <select
          name="kind"
          className="w-full rounded-lg border bg-background p-2"
          value={kind}
          onChange={(e) => setKind(e.target.value)}
        >
          {Object.entries(deviceKinds).map(([v, t]) => (
            <option key={v} value={v}>
              {t}
            </option>
          ))}
        </select>
      </label>
      {kind === "KITCHEN" && (
        <fieldset className="flex flex-wrap gap-3">
          <legend className="mb-2">دسته‌های ایستگاه · بدون انتخاب، همهٔ اقلام چاپ می‌شوند.</legend>
          {categories.map((c) => (
            <label key={c.id}>
              <input type="checkbox" name="categoryIds" value={c.id} /> {c.name}
            </label>
          ))}
        </fieldset>
      )}
      <Button disabled={pending}>صدور کلید اتصال</Button>
      <p role="status">{result.message}</p>
      {result.token && (
        <code dir="ltr" className="block select-all break-all rounded-lg border p-3">
          {result.token}
        </code>
      )}
    </form>
  );
}
