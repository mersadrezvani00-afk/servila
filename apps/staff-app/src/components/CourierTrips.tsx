import { useCallback, useEffect, useRef, useState } from "react";
import type { Session } from "../types";
import { api, ApiError } from "../lib/api";
import { number } from "../lib/format";
import { Alert, Button } from "./ui";

type Trip = {
  id: string; status: string; orderNumber: number; deliveryStatus: string; deliveryAddress: string | null; customerPhone: string | null;
  point?: { lat: number; lng: number };
};

export function CourierTrips({ session, server, online }: { session: Session; server: string; online: boolean }) {
  const [trips, setTrips] = useState<Trip[]>([]);
  const [busy, setBusy] = useState<string>();
  const [tracking, setTracking] = useState<string>();
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const last = useRef(0);
  const load = useCallback(async () => {
    if (!online) return;
    try {
      const result = await api<{ trips: Trip[] }>(server, "courier", session);
      setTrips(result.trips);
      setTracking(current => current && result.trips.some(trip => trip.id === current && trip.deliveryStatus === "OUT_FOR_DELIVERY") ? current : undefined);
      setError("");
    } catch (cause) { setError((cause as Error).message); }
  }, [server, session, online]);
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 15000);
    return () => clearInterval(timer);
  }, [load]);
  useEffect(() => {
    if (!tracking) return;
    if (!navigator.geolocation) { setError("موقعیت دستگاه در دسترس نیست."); setTracking(undefined); return; }
    let active = true;
    let inFlight = false;
    last.current = 0;
    const watcher = navigator.geolocation.watchPosition(async point => {
      if (!active || !online || inFlight || Date.now() - last.current < 15000) return;
      last.current = Date.now();
      inFlight = true;
      try {
        const result = await api<{ saved: boolean }>(server, `courier/${tracking}/position`, session, "POST", {
          lat: point.coords.latitude, lng: point.coords.longitude, accuracy: point.coords.accuracy, sampledAt: point.timestamp,
        });
        if (active && result.saved) setMessage("موقعیت ارسال شد.");
      } catch (cause) {
        if (!active) return;
        setError((cause as Error).message);
        if (cause instanceof ApiError && [401, 403, 409].includes(cause.status)) setTracking(undefined);
      } finally { inFlight = false; }
    }, cause => {
      if (!active) return;
      setError(cause.code === 1 ? "اجازهٔ موقعیت دستگاه را فعال کنید." : "موقعیت تازه دریافت نشد.");
      if (cause.code === 1) setTracking(undefined);
    }, { maximumAge: 10000, timeout: 15000 });
    return () => { active = false; navigator.geolocation.clearWatch(watcher); };
  }, [tracking, session, server, online]);
  async function advance(trip: Trip, next: "OUT_FOR_DELIVERY" | "DELIVERED") {
    if (busy || !online) return;
    setBusy(trip.id);
    try {
      await api(server, `courier/${trip.id}/status`, session, "POST", { next });
      if (next === "DELIVERED" && tracking === trip.id) setTracking(undefined);
      setMessage(next === "DELIVERED" ? "تحویل ثبت شد." : "خروج از رستوران ثبت شد.");
      await load();
    } catch (cause) { setError((cause as Error).message); }
    finally { setBusy(undefined); }
  }
  return <section className="page-stack" aria-label="سفرهای پیک">
    {error ? <Alert>{error}</Alert> : null}
    {message ? <Alert kind="info">{message}</Alert> : null}
    {!trips.length ? <p>سفر بازی به حساب شما تخصیص داده نشده است.</p> : trips.map(trip => {
      const traveling = trip.deliveryStatus === "OUT_FOR_DELIVERY";
      return <article className="card form-stack" key={trip.id}>
        <h2>سفارش {number(trip.orderNumber)}</h2>
        <p>{trip.deliveryAddress}</p>
        {trip.customerPhone ? <a href={`tel:${trip.customerPhone.replace(/[^+0-9]/g, "")}`}>تماس با مشتری</a> : null}
        {trip.point ? <a target="_blank" rel="noreferrer" href={`https://www.openstreetmap.org/?mlat=${trip.point.lat}&mlon=${trip.point.lng}#map=17/${trip.point.lat}/${trip.point.lng}`}>نقطهٔ تحویل روی نقشه</a> : null}
        {traveling ? <Button tone="secondary" onClick={() => setTracking(tracking === trip.id ? undefined : trip.id)}>
          {tracking === trip.id ? "توقف ارسال موقعیت" : "ارسال موقعیت این سفر"}
        </Button> : null}
        {traveling || ["READY", "COMPLETED"].includes(trip.status) ? <Button busy={busy === trip.id} disabled={!online} onClick={() => void advance(trip, traveling ? "DELIVERED" : "OUT_FOR_DELIVERY")}>
          {traveling ? "تحویل انجام شد" : "سفارش را دریافت کردم"}
        </Button> : <p className="small muted">منتظر آماده‌شدن سفارش</p>}
      </article>;
    })}
  </section>;
}
