"use client";

import { useEffect, useState } from "react";
import { formatLocalizedDateTime } from "@/lib/localization";
import type { readPublicCourierPosition } from "@/lib/courier-tracking";

type Trip = NonNullable<Awaited<ReturnType<typeof readPublicCourierPosition>>>;
export function LivePosition({ initial, endpoint }: { initial: Trip; endpoint: string }) {
  const [trip, setTrip] = useState<Trip | null>(initial);
  const [warning, setWarning] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    let timer = 0;
    const refresh = async () => {
      try {
        if (!document.hidden) {
          const response = await fetch(endpoint, { cache: "no-store", referrerPolicy: "no-referrer", signal: controller.signal });
          if (response.status === 404) { setTrip(null); return; }
          if (!response.ok) throw new Error("Position unavailable");
          setTrip(await response.json());
          setWarning("");
        }
      } catch {
        if (!controller.signal.aborted) {
          setTrip(value => value ? { ...value, position: null } : null);
          setWarning("اتصال موقتاً قطع است. موقعیت تازه پس از اتصال نمایش داده می‌شود.");
        }
      }
      if (!controller.signal.aborted) timer = window.setTimeout(refresh, 12000);
    };
    timer = window.setTimeout(refresh, 12000);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [endpoint]);
  return <main dir="rtl" className="mx-auto max-w-xl space-y-4 p-5 sm:py-10">
    <h1 className="text-2xl font-bold">رهگیری پیک</h1>
    {trip ? <div className="space-y-3 rounded-xl border bg-card p-5">
      <h2 className="font-bold">{trip.name} · سفارش {trip.orderNumber.toLocaleString("fa-IR")}</h2>
      <p className="text-sm">در مسیر تحویل</p>
      {trip.receivedAt ? <p className="text-sm text-muted-foreground">آخرین دریافت {formatLocalizedDateTime(trip.receivedAt, { timeZone: trip.timezone })}</p> : null}
      {trip.position ? <a className="inline-flex min-h-11 items-center text-primary underline" target="_blank" rel="noreferrer"
        href={`https://www.openstreetmap.org/?mlat=${trip.position.lat}&mlon=${trip.position.lng}#map=16/${trip.position.lat}/${trip.position.lng}`}>مشاهدهٔ آخرین نقطه روی نقشه</a> :
        <p className="text-sm text-muted-foreground">موقعیت تازهٔ پیک در دسترس نیست.</p>}
      {warning ? <p role="status" className="text-sm">{warning}</p> : null}
    </div> : <p role="status">این پیوند رهگیری پایان یافته است.</p>}
  </main>;
}
