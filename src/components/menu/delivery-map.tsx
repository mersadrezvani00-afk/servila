"use client";
/* eslint-disable @next/next/no-img-element */

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, LocateFixed, Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { geoPointSchema, type GeoPoint } from "@/lib/delivery-geo";

const tileSize = 256, height = 280;
const defaultCenter = { lat: 35.7, lng: 51.4 };
const zoomDefault = 13;
const world = (zoom: number) => tileSize * 2 ** zoom;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

function screen(point: GeoPoint, zoom: number) {
  const sine = Math.sin(point.lat * Math.PI / 180);
  return { x: (point.lng + 180) / 360 * world(zoom), y: (0.5 - Math.log((1 + sine) / (1 - sine)) / (4 * Math.PI)) * world(zoom) };
}

function location(x: number, y: number, zoom: number) {
  return {
    lat: Number(clamp(Math.atan(Math.sinh(Math.PI * (1 - 2 * y / world(zoom)))) * 180 / Math.PI, -85, 85).toFixed(6)),
    lng: Number(clamp(x / world(zoom) * 360 - 180, -180, 180).toFixed(6)),
  };
}

export function DeliveryMap({ polygons, point, onChoose, label }: {
  polygons: GeoPoint[][]; point?: GeoPoint; onChoose: (point: GeoPoint) => void; label: string;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const pressed = useRef<{ x: number; y: number } | null>(null);
  const [width, setWidth] = useState(360);
  const [zoom, setZoom] = useState(zoomDefault);
  const [center, setCenter] = useState(point ?? polygons[0]?.[0] ?? defaultCenter);
  const [coords, setCoords] = useState("");
  const [error, setError] = useState("");
  const anchor = screen(center, zoom);
  const origin = { x: anchor.x - width / 2, y: anchor.y - height / 2 };
  const tiles = [];
  for (let y = Math.floor(origin.y / tileSize); y <= Math.floor((origin.y + height) / tileSize); y++) {
    for (let x = Math.floor(origin.x / tileSize); x <= Math.floor((origin.x + width) / tileSize); x++) {
      if (x >= 0 && y >= 0 && x < 2 ** zoom && y < 2 ** zoom) tiles.push({ x, y });
    }
  }
  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const resize = new ResizeObserver(() => setWidth(element.clientWidth));
    resize.observe(element);
    return () => resize.disconnect();
  }, []);
  useEffect(() => {
    const context = overlay.current?.getContext("2d");
    if (!context) return;
    const local = (value: GeoPoint) => {
      const p = screen(value, zoom);
      return { x: p.x - origin.x, y: p.y - origin.y };
    };
    context.clearRect(0, 0, width, height);
    for (const polygon of polygons) {
      if (!polygon.length) continue;
      const [first, ...rest] = polygon.map(local);
      context.beginPath(); context.moveTo(first.x, first.y);
      for (const p of rest) context.lineTo(p.x, p.y);
      if (polygon.length >= 3) {
        context.closePath();
        context.fillStyle = "#136e5260"; context.fill();
      }
      context.lineWidth = 3; context.strokeStyle = "#157f60"; context.stroke();
      for (const p of [first, ...rest]) {
        context.beginPath(); context.arc(p.x, p.y, 4, 0, Math.PI * 2); context.fillStyle = "#157f60"; context.fill();
      }
    }
    if (point) {
      const p = local(point);
      context.beginPath(); context.arc(p.x, p.y, 8, 0, Math.PI * 2);
      context.fillStyle = "#c04431"; context.fill();
      context.lineWidth = 3; context.strokeStyle = "#fff"; context.stroke();
    }
  }, [origin.x, origin.y, point, polygons, width, zoom]);

  function choose(point: GeoPoint) {
    setError("");
    onChoose(point);
  }
  function move(x: number, y: number) {
    setCenter(location(anchor.x + x, anchor.y + y, zoom));
  }
  function pointerUp(event: PointerEvent<HTMLDivElement>) {
    const start = pressed.current;
    pressed.current = null;
    if (!start) return;
    const dx = event.clientX - start.x, dy = event.clientY - start.y;
    if (Math.hypot(dx, dy) > 6) { move(-dx, -dy); return; }
    const box = event.currentTarget.getBoundingClientRect();
    choose(location(origin.x + event.clientX - box.left, origin.y + event.clientY - box.top, zoom));
  }
  function keys(event: KeyboardEvent<HTMLDivElement>) {
    const directions: Record<string, [number, number]> = { ArrowLeft: [-80, 0], ArrowRight: [80, 0], ArrowUp: [0, -80], ArrowDown: [0, 80] };
    if (directions[event.key]) { event.preventDefault(); move(...directions[event.key]); }
    if (event.key === " " || event.key === "Enter") { event.preventDefault(); choose(center); }
  }
  function useCoordinates() {
    const [lat, lng, extra] = coords.trim().split(/[,،\s]+/).map(Number);
    const candidate = geoPointSchema.safeParse({ lat, lng });
    if (!candidate.success || extra !== undefined) { setError("مختصات را به صورت عرض، طول با ارقام لاتین وارد کنید."); return; }
    setCenter(candidate.data);
    choose(candidate.data);
  }

  return <div className="space-y-3">
    <div className="relative overflow-hidden rounded-lg border bg-muted" dir="ltr">
      <div ref={viewport} tabIndex={0} aria-label={label} className="relative touch-none outline-offset-[-2px]" style={{ height }}
        onKeyDown={keys}
        onPointerDown={event => { pressed.current = { x: event.clientX, y: event.clientY }; event.currentTarget.setPointerCapture(event.pointerId); }}
        onPointerCancel={() => { pressed.current = null; }} onPointerUp={pointerUp}>
        {tiles.map(({ x, y }) => <img key={`${zoom}/${x}/${y}`} alt="" draggable={false} className="pointer-events-none absolute max-w-none"
          width={tileSize} height={tileSize} style={{ left: x * tileSize - origin.x, top: y * tileSize - origin.y }}
          src={`https://tile.openstreetmap.org/${zoom}/${x}/${y}.png`} referrerPolicy="strict-origin-when-cross-origin" />)}
        <canvas className="pointer-events-none absolute inset-0" aria-hidden="true" width={width} height={height} ref={overlay} />
        <div aria-hidden="true" className="pointer-events-none absolute start-1/2 top-1/2 size-4 -translate-1/2 rounded-full border-2 border-black/60 bg-white/50" />
      </div>
      <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener" className="absolute bottom-0 end-0 bg-white px-1.5 py-0.5 text-[10px] text-black underline">© OpenStreetMap contributors</a>
    </div>
    <div className="flex flex-wrap items-center gap-2" aria-label="کنترل نقشه">
      <Button variant="outline" size="icon" aria-label="بزرگ‌نمایی" type="button" disabled={zoom >= 19} onClick={() => setZoom(zoom + 1)}><Plus /></Button>
      <Button variant="outline" size="icon" aria-label="کوچک‌نمایی" type="button" disabled={zoom <= 4} onClick={() => setZoom(zoom - 1)}><Minus /></Button>
      <Button variant="outline" size="icon" aria-label="جابجایی به شمال" type="button" onClick={() => move(0, -100)}><ArrowUp /></Button>
      <Button variant="outline" size="icon" aria-label="جابجایی به جنوب" type="button" onClick={() => move(0, 100)}><ArrowDown /></Button>
      <Button variant="outline" size="icon" aria-label="جابجایی به شرق" type="button" onClick={() => move(100, 0)}><ArrowRight /></Button>
      <Button variant="outline" size="icon" aria-label="جابجایی به غرب" type="button" onClick={() => move(-100, 0)}><ArrowLeft /></Button>
      <Button variant="outline" type="button" onClick={() => navigator.geolocation?.getCurrentPosition(
        value => { const found = { lat: value.coords.latitude, lng: value.coords.longitude }; setCenter(found); choose(found); },
        () => setError("دریافت موقعیت ممکن نیست. نقطه را روی نقشه انتخاب کنید."),
      )}><LocateFixed aria-hidden="true" />موقعیت فعلی</Button>
    </div>
    <div className="flex flex-wrap items-end gap-2">
      <label className="grid gap-1 text-xs">عرض و طول جغرافیایی
        <input dir="ltr" className="min-h-10 rounded-md border bg-background px-2" placeholder="35.7000, 51.4000" value={coords} onChange={event => setCoords(event.target.value)} />
      </label>
      <Button type="button" variant="outline" onClick={useCoordinates}>انتخاب مختصات</Button>
    </div>
    {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
  </div>;
}
