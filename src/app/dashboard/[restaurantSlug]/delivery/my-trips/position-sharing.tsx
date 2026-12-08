"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { pushCourierPosition } from "./actions";

export function PositionSharing({ slug, orderId }: { slug: string; orderId: string }) {
  const [sending, setSending] = useState(false);
  const [status, setStatus] = useState("");
  const last = useRef(0);
  const inFlight = useRef(false);

  useEffect(() => {
    if (!sending) return;
    if (!navigator.geolocation) {
      setStatus("در این مرورگر ارسال موقعیت در دسترس نیست.");
      setSending(false);
      return;
    }
    let active = true;
    last.current = 0;
    const id = navigator.geolocation.watchPosition(async position => {
      if (!active || inFlight.current || Date.now() - last.current < 15000) return;
      last.current = Date.now();
      inFlight.current = true;
      try {
        const result = await pushCourierPosition(slug, orderId, {
          lat: position.coords.latitude, lng: position.coords.longitude, accuracy: position.coords.accuracy, sampledAt: position.timestamp,
        });
        if (!active) return;
        if (result.error) {
          setStatus(result.error);
          if (result.closed) setSending(false);
        } else if (result.saved) setStatus("آخرین موقعیت به‌روز شد.");
      } catch {
        if (active) setStatus("ارسال موقعیت موقتاً قطع شده است. اتصال را بررسی کنید.");
      } finally { inFlight.current = false; }
    }, error => {
      if (!active) return;
      setStatus(error.code === 1 ? "دسترسی به موقعیت را در مرورگر فعال کنید." : "موقعیت هنوز دریافت نشده است.");
      if (error.code === 1) setSending(false);
    }, { enableHighAccuracy: false, maximumAge: 10000, timeout: 15000 });
    return () => { active = false; navigator.geolocation.clearWatch(id); };
  }, [sending, orderId, slug]);

  return <div className="space-y-2">
    <Button type="button" variant="outline" onClick={() => { setStatus(sending ? "ارسال موقعیت متوقف شد." : "در انتظار دریافت موقعیت…"); setSending(!sending); }}>
      {sending ? "توقف ارسال موقعیت" : "ارسال موقعیت در این سفر"}
    </Button>
    <p className="text-sm text-muted-foreground">برای ارسال موقعیت صفحهٔ سفر را باز نگه دارید.</p>
    {status ? <p role="status" className="text-sm">{status}</p> : null}
  </div>;
}
