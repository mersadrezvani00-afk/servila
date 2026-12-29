"use client";
import Link from "next/link";
import { useRef } from "react";
import type { DeviceSnapshot } from "@/lib/device-status";
import { useDevices } from "./use-devices";
import { DeviceConnection, LiveIndicator } from "./overview";
import { deviceKinds, deviceStates } from "@/lib/device-options";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ActionForm } from "@/components/ui/action-form";
import { Connect } from "./connect";
import { operateDevice } from "./actions";

const panel = "space-y-3 rounded-2xl border bg-card p-5 text-sm leading-7";
const label = (s: string) => deviceKinds[s as keyof typeof deviceKinds];
export function DeviceBoard({
  slug,
  initial,
  owner,
  categories,
}: {
  slug: string;
  initial: DeviceSnapshot;
  owner: boolean;
  categories: { id: string; name: string }[];
}) {
  const { data, state } = useDevices(slug, initial);
  const keys = useRef(new Map<string, string>());
  async function request(form: FormData) {
    const id = String(form.get("deviceId"));
    const key = keys.current.get(id) ?? crypto.randomUUID();
    keys.current.set(id, key);
    form.set("requestKey", key);
    const result = await operateDevice(form);
    if (result.success) keys.current.delete(id);
    else window.dispatchEvent(new Event("servila-device-update"));
    return result;
  }
  if (!data) return <LiveIndicator state={state} />;
  const offline = state === "offline";
  const { order, pending, history, devices } = data;
  const orderId = order?.id;
  const rial = order?.rial ?? 0;
  const base = "/dashboard/" + slug + "/pos";
  const common = <input type="hidden" name="restaurantSlug" value={slug} />;
  return (
    <div dir="rtl" className="mx-auto max-w-4xl space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">تجهیزات صندوق</h1>
        <Button asChild variant="outline">
          <Link href={base + "/bills"}>صورتحساب‌ها</Link>
        </Button>
      </header>
      <p className="text-sm leading-7">
        برای ارسال مبلغ یا چاپ دستی، فاکتور را در صورتحساب‌ها انتخاب کنید. اگر رابط نصب نشده، از چاپ مرورگر و ثبت دستی
        کارت‌خوان پس از مشاهدهٔ رسید موفق استفاده کنید.
      </p>
      {order && (
        <section className={panel}>
          <h2 className="text-lg font-bold">سفارش {order.orderNumber.toLocaleString("fa-IR")}</h2>
          {devices
            .filter((d) => !["CHANNEL", "CALLER"].includes(d.kind))
            .map((d) => {
              const sale = d.kind === "TERMINAL" || d.kind === "MANUAL";
              const blocked =
                sale &&
                (rial <= 0 ||
                  order.split ||
                  pending.some((j) => j.orderId === orderId) ||
                  ["CANCELLED", "REJECTED", "DRAFT", "AWAITING_PAYMENT"].includes(order.status));
              if (blocked) return null;
              const busy = d.kind === "TERMINAL" && pending.some((j) => j.deviceId === d.id);
              return (
                <ActionForm onSuccess="none" key={d.id} action={request} className="flex flex-wrap items-center gap-3">
                  {common}
                  <input type="hidden" name="op" value="request" />
                  <input type="hidden" name="orderId" value={order.id} />
                  <input type="hidden" name="deviceId" value={d.id} />
                  {sale && <input type="hidden" name="expectedRial" value={rial} />}
                  {d.label} <DeviceConnection device={d} offline={offline} />
                  <Button
                    disabled={offline || busy || (d.kind === "TERMINAL" && d.connection !== "online")}
                    variant={sale ? "default" : "outline"}
                  >
                    {busy
                      ? "درگیر درخواست قبلی"
                      : sale
                        ? (d.kind === "MANUAL" ? "ثبت دستی " : "ارسال ") + rial.toLocaleString("fa-IR") + " ریال"
                        : d.kind === "KITCHEN"
                          ? "چاپ دستی تیکت"
                          : "چاپ صورتحساب"}
                  </Button>
                </ActionForm>
              );
            })}
        </section>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold">پیگیری درخواست‌ها</h2>
        <LiveIndicator state={state} />
      </div>
      {!pending.length && !history.length && <p className={panel}>درخواستی ثبت نشده است.</p>}
      {pending.map((j) => {
        const locked = j.status === "SENT";
        const fields = (
          <>
            {common}
            <input type="hidden" name="jobId" value={j.id} />
          </>
        );
        return (
          <section key={j.id + ":" + j.status} className={panel}>
            <h3 className="font-bold">
              {j.device.label} · سفارش {j.order.orderNumber} · {Number(j.amountRial).toLocaleString("fa-IR")} ریال
            </h3>
            <p>
              {deviceStates[j.status]} · {new Date(j.createdAt).toLocaleString("fa-IR", { timeZone: "Asia/Tehran" })}
            </p>
            {locked ? (
              <p>نتیجه خودکار نمایش داده می‌شود. تا دو دقیقه برای پاسخ صبر کنید و مبلغ را دوباره نفرستید.</p>
            ) : (
              <>
                {j.status !== "WAITING" && (
                  <ActionForm onSuccess="none" action={operateDevice} className="space-y-2">
                    <input type="hidden" name="op" value="paid" />
                    {fields}
                    <label>
                      شمارهٔ پیگیری رسید موفق
                      <Input
                        dir="ltr"
                        required
                        name="reference"
                        defaultValue={j.reference ?? ""}
                        readOnly={!!j.reference}
                        maxLength={32}
                        minLength={4}
                      />
                    </label>
                    <label className="block">
                      <input type="checkbox" required name="confirmed" /> مبلغ و موفقیت تراکنش را روی دستگاه بررسی کردم.
                    </label>
                    <Button disabled={offline}>ثبت وصول کارت‌خوان</Button>
                  </ActionForm>
                )}
                {j.status !== "APPROVED" && (
                  <ActionForm onSuccess="none" action={operateDevice} className="flex flex-wrap items-center gap-3">
                    {fields}
                    <input type="hidden" name="op" value="cancel" />
                    <label>
                      <input required type="checkbox" name="confirmed" /> بررسی کردم وجهی دریافت نشده است.
                    </label>
                    <Button disabled={offline} variant="outline">
                      بستن بدون دریافت
                    </Button>
                  </ActionForm>
                )}
              </>
            )}
          </section>
        );
      })}
      {history.length > 0 && (
        <div className={panel}>
          <p>تحویل به مسیر چاپ، خروج کاغذ را تأیید نمی‌کند. پیش از چاپ مجدد دستگاه را بررسی کنید.</p>
          {history.map((j) => (
            <p key={j.id} className="border-t pt-2">
              {j.device.label} · سفارش {j.order.orderNumber} · {deviceStates[j.status]}{" "}
              {j.reference && " · " + j.reference} ·{" "}
              {new Date(j.createdAt).toLocaleString("fa-IR", { timeZone: "Asia/Tehran" })}
            </p>
          ))}
        </div>
      )}
      <section className={panel}>
        <h2 className="font-bold">دستگاه‌های شعبه</h2>
        {!devices.length && <p>هنوز دستگاهی متصل نشده است.</p>}
        {devices.map((d) => (
          <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
            <div>
              <strong>{d.label}</strong> <DeviceConnection device={d} offline={offline} /> · {label(d.kind)}{" "}
              {categories
                .filter((c) => d.categoryIds.includes(c.id))
                .map((c) => c.name)
                .join("، ")}
              <p className="text-muted-foreground">
                {d.kind === "MANUAL"
                  ? "ثبت با رسید"
                  : d.lastSeenAt
                    ? "آخرین اتصال " + new Date(d.lastSeenAt).toLocaleString("fa-IR", { timeZone: "Asia/Tehran" })
                    : "در انتظار اتصال"}
              </p>
            </div>
            {owner && (
              <ActionForm onSuccess="none" action={operateDevice}>
                {common}
                <input type="hidden" name="deviceId" value={d.id} />
                <input type="hidden" name="op" value="revoke" />
                <label>
                  <input type="checkbox" required /> قطع اتصال{" "}
                </label>
                <Button disabled={offline} variant="outline">
                  حذف اتصال
                </Button>
              </ActionForm>
            )}
          </div>
        ))}
      </section>
      {owner && (
        <section className={panel}>
          <h2 className="text-lg font-bold">افزودن رابط</h2>
          <p>
            برای هر ایستگاه یک کلید بسازید. چاپ خودکار از سفارش‌های جدیدِ آمادهٔ ارسال به آشپزخانه آغاز می‌شود.
            سفارش‌های نقدی آفلاین را دستی تحویل دهید. اتصال بانکی نیازمند رابط مجاز شرکت پرداخت است.
          </p>
          <Connect slug={slug} categories={categories} />
        </section>
      )}
    </div>
  );
}
