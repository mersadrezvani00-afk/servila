"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/action-form";
import { Input } from "@/components/ui/input";
import { channels, parseOrderFile } from "@/lib/channel-import";
import { importOrder } from "./actions";

export function ImportForm({
  slug,
  items,
}: {
  slug: string;
  items: { slug: string; name: string; priceInCents: number }[];
}) {
  const [raw, setRaw] = useState("");
  const rows = parseOrderFile(raw)?.map((line) => ({ ...line, item: items.find((item) => item.slug === line.slug) }));
  const valid = rows?.every((line) => line.item?.priceInCents === line.expectedUnitPriceInCents);
  return (
    <ActionForm action={importOrder.bind(null, slug)} className="grid gap-4 rounded-xl border p-4">
      <details>
        <summary className="cursor-pointer">شناسه و قیمت آیتم‌ها برای تهیهٔ فایل</summary>
        {items.map((item) => (
          <p key={item.slug}>
            {item.name}{" "}
            <bdi>
              {item.slug},1,{item.priceInCents}
            </bdi>
          </p>
        ))}
      </details>
      <label>
        کانال{" "}
        <select name="channel" className="rounded border bg-background p-2">
          {Object.entries(channels).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label>
        شمارهٔ مرجع مبدأ
        <Input name="reference" dir="ltr" required maxLength={64} pattern="[A-Za-z0-9_\\-]+" />
      </label>
      <label>
        فایل CSV، حداکثر ۵۰ سطر و ۱۶ کیلوبایت
        <Input
          type="file"
          accept=".csv,text/csv"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            setRaw(file && file.size <= 16384 ? await file.text() : "");
          }}
        />
      </label>
      <textarea
        name="csv"
        dir="ltr"
        required
        className="rounded-md border p-3"
        rows={5}
        maxLength={16384}
        placeholder={"slug,quantity,unitPriceMinor\ncoffee,2,100000"}
        value={raw}
        onChange={(e) => setRaw(e.target.value)}
      />
      {raw && !rows && <p role="alert">ستون‌ها، مقدار عددی و نبود آیتم تکراری را بررسی کنید.</p>}
      {rows?.map((line) => (
        <p key={line.slug}>
          {line.item?.name ?? line.slug} × {line.quantity} ·{" "}
          {line.item?.priceInCents === line.expectedUnitPriceInCents
            ? line.quantity * line.expectedUnitPriceInCents
            : "شناسه یا قیمت نامعتبر"}
        </p>
      ))}
      <label>
        <input key={raw} name="confirmed" type="checkbox" value="yes" required /> ثبت واقعی به صورت پرداخت‌نشده را تأیید
        می‌کنم.
      </label>
      <Button type="submit" disabled={!valid}>
        ثبت در صندوق و آشپزخانه
      </Button>
    </ActionForm>
  );
}
