// Development-only component fixture: does not authenticate or contact the API.
// Vite's production entry excludes qa/, including from APK and PWA outputs.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { TableBrowser } from "../src/components/TableBrowser";
import type { Table } from "../src/types";
import "../src/styles.css";

const ready = [3, 12, 18, 27];
const busy = [2, 5, 6, 7, 9, 10, 13, 16, 17, 20, 22, 24, 26, 30];

function Fixture() {
  const [count, setCount] = useState(30), [width, setWidth] = useState(483);
  const [canOrder, setCanOrder] = useState(true), [longName, setLongName] = useState(false), [secondReady, setSecondReady] = useState(false);
  const [picked, setPicked] = useState(""), [compare, setCompare] = useState(false), [hideControls, setHideControls] = useState(false);
  const tables: Table[] = Array.from({ length: count }, (_, index) => {
    const number = index + 1, isReady = ready.includes(number) || number === 2 && secondReady;
    return { id: `qa-table-${number}`, name: longName && number === 2 ? "میز بزرگ کنار پنجره سالن اصلی" : String(number), code: `table-${number}`, capacity: 4,
      status: "ACTIVE", activeOrderCount: isReady ? 2 : busy.includes(number) ? 1 : 0, readyCount: isReady ? 1 : 0, updatedAt: "2026-10-19T00:00:00Z" };
  });
  return <>
    {!hideControls ? <aside className="fixture-controls" style={{ padding: 12, background: "white", display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", fontSize: 12 }}>
      <label>تعداد میز<select aria-label="تعداد میز آزمایشی" value={count} onChange={event => setCount(Number(event.target.value))}>{[0, 1, 2, 3, 4, 5, 6, 7, 9, 10, 12, 30, 60].map(value => <option key={value} value={value}>{value}</option>)}</select></label>
      <label>عرض بخش<select aria-label="عرض بخش آزمایشی" value={width} onChange={event => setWidth(Number(event.target.value))}>{[286, 320, 341, 356, 390, 483, 734, 1124].map(value => <option key={value} value={value}>{value}</option>)}</select></label>
      <label><input type="checkbox" checked={longName} onChange={event => setLongName(event.target.checked)} />نام بلند</label>
      <label><input type="checkbox" checked={canOrder} onChange={event => setCanOrder(event.target.checked)} />مجوز سفارش</label>
      <label><input type="checkbox" checked={compare} onChange={event => setCompare(event.target.checked)} />مقایسه طرح</label>
      <button type="button" onClick={() => setSecondReady(value => !value)}>تغییر وضعیت میز ۲</button>
      <button type="button" onClick={() => setHideControls(true)}>پنهان کردن تنظیمات بررسی</button>
      <p role="status">{picked ? `انتخاب برای سفارش: ${picked}` : "داده آزمایشی؛ بدون اتصال دیتابیس"}</p>
    </aside> : <button type="button" onClick={() => setHideControls(false)} style={{ position: "fixed", left: 8, bottom: 8, fontSize: 10, zIndex: 100 }}>تنظیمات بررسی</button>}
    <div style={{ display: "flex", justifyContent: "center", alignItems: "flex-start", gap: 24, margin: "18px auto", width: compare ? width * 2 + 24 : width }}>
      {compare ? <img src="/design/compact-tables-reference.png" alt="طرح تأییدشده" style={{ width, height: "auto", flexShrink: 0 }} /> : null}
      <main className="fixture-board" style={{ width, padding: compare ? "0 12.5px" : 0, margin: 0, maxWidth: "none", flexShrink: 0 }}>
        <TableBrowser tables={tables} canOrder={canOrder} onPickTable={id => setPicked(id)} />
      </main>
    </div>
  </>;
}

const root = createRoot(document.getElementById("root")!);
root.render(<Fixture />);
if (import.meta.hot) import.meta.hot.dispose(() => root.unmount());
