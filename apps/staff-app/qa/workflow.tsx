// Development-only fixtures. No authentication, database writes or API requests
// on load. Use the actual app with a marked test tenant for mutation tests.
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Catalog, Order, OrderCounts, RequestItem, Session, Table, Tab } from "../src/types";
import { OrderComposer } from "../src/components/OrderComposer";
import { OrdersPanel } from "../src/components/OrdersPanel";
import { RequestsPanel } from "../src/components/RequestsPanel";
import { StaffNavigation, WorkHeader, workTitles } from "../src/components/WorkChrome";
import "../src/styles.css";
import "../src/flow.css";

const server = "http://127.0.0.1:3101";
const sources = { new: "/design/flow-v1/01-order-entry.png", orders: "/design/flow-v1/02-orders.png", requests: "/design/flow-v1/03-requests.png" };
type Page = keyof typeof sources;
const pageNames = { new: "سفارش‌گیری", orders: "سفارش‌ها", requests: "درخواست‌ها" };
const photoRoot = "/uploads/images/cmqtdqap60000c1u0szdw1c57/";
const photos = ["ffa9d975-f1a3-4677-8034-ccacd6a35610.webp", "24299286-921f-44c2-8995-33cfaf509e93.jpg", "8f3faf40-1c0b-463e-9f23-827cc7c50a8b.jpg", "b156bb45-f602-43e9-981d-b336b146646b.jpg"];

function Screen() {
  const params = new URLSearchParams(location.search);
  const initialPage = params.get("page") as Page;
  const [page, setPage] = useState<Page>(initialPage in sources ? initialPage : "new");
  const [initialTable, setInitialTable] = useState<string | null>("t7");
  const [message, setMessage] = useState("");
  const [base] = useState(Date.now);
  const empty = params.has("empty"), long = params.has("long"), manager = params.has("manager"), modifiers = params.has("modifiers"), noPos = params.has("noPos");
  const ago = (minutes: number) => new Date(base - minutes * 60_000).toISOString();
  const session: Session = {
    accessToken: "invalid-preview-token", expiresAt: ago(-60), user: { id: "qa-waiter", name: "گارسون پیش‌نمایش", email: "preview@example.invalid", role: "STAFF" },
    restaurant: { id: "qa", name: "رستوران دمو", slug: "qa" }, role: manager ? "RESTAURANT_OWNER" : "STAFF",
    permissions: { pos: !noPos, payments: manager, discounts: manager, cancelOrders: manager, editOrders: manager, refunds: manager, shifts: manager, reports: manager, exports: manager, exportCustomerContact: manager, menu: manager, tables: manager, delivery: manager },
    restaurants: [],
  };
  const tables: Table[] = [7, 12, 3].map(value => ({ id: "t" + value, name: long && value === 7 ? "میز بزرگ کنار پنجره سالن اصلی" : String(value), code: "T" + value,
    capacity: 4, status: "ACTIVE", activeOrderCount: 1, readyCount: value === 7 ? 1 : 0, updatedAt: ago(0) }));
  const menuItems = ["اسپرسو سینگل", "لاته", "موکا", "موهیتو"].map((name, index) => ({
    id: "item" + index, categoryId: index === 3 ? "cold" : "hot", name: long && index === 2 ? "موکای مخصوص با شکلات تلخ و شیر کم‌چرب" : name, description: null, priceInCents: [200000, 220000, 270000, 280000][index],
    imageUrl: photoRoot + photos[index], isAvailable: true, isOrderable: !params.has("unavailable") || index !== 3, updatedAt: ago(0),
    modifierGroups: modifiers && index === 2 ? [{ id: "milk", name: "نوع شیر", minSelections: 1, maxSelections: 1, options: [{ id: "regular", name: "معمولی", priceInCents: 0, isAvailable: true }, { id: "oat", name: "جو دوسر", priceInCents: 30000, isAvailable: true }] }] : [],
  }));
  const catalog: Catalog = { restaurant: { id: "qa", name: "رستوران دمو", slug: "qa", currency: "TOMAN", locale: "fa-IR", timezone: "Asia/Tehran", takeawayEnabled: true },
    categories: empty ? [] : [
      { id: "hot", name: "بار گرم", isActive: true, menuItems: menuItems.slice(0, 3) },
      { id: "cold", name: "بار سرد", isActive: true, menuItems: menuItems.slice(3) },
      { id: "food", name: "غذای ایرانی", isActive: true, menuItems: [] },
    ],
  };
  const orderItem = (index: number, quantity: number) => ({ id: "oi" + index, menuItemId: menuItems[index].id, itemNameSnapshot: menuItems[index].name, itemNotes: null, quantity, unitPriceInCents: menuItems[index].priceInCents });
  const orders: Order[] = empty ? [] : [
    { id: "o241", orderNumber: 241, status: "READY", note: null, customerName: null, fulfillmentType: "DINE_IN", totalInCents: 620000, createdAt: ago(12), updatedAt: ago(1), table: tables[0], items: [orderItem(0, 2), orderItem(1, 1)] },
    { id: "o240", orderNumber: 240, status: "PREPARING", note: null, customerName: null, fulfillmentType: "DINE_IN", totalInCents: 440000, createdAt: ago(18), updatedAt: ago(5), table: tables[1], items: [orderItem(1, 2)] },
    { id: "o243", orderNumber: 243, status: "PREPARING", note: null, customerName: null, fulfillmentType: "DINE_IN", totalInCents: 470000, createdAt: ago(3), updatedAt: ago(1), table: tables[2], items: [orderItem(2, 1), orderItem(0, 1)] },
  ].map(order => manager ? { ...order, remainingInCents: order.totalInCents, receivedInCents: 0, canCollect: true } : order);
  const counts: OrderCounts = { all: orders.length, active: orders.length, READY: empty ? 0 : 1, PREPARING: empty ? 0 : 2 };
  const requests: RequestItem[] = empty ? [] : [
    { id: "r1", type: "PAYMENT_REQUEST", status: "NEW", message: "لطفاً صورتحساب را بیاورید.", createdAt: ago(2), updatedAt: ago(2), table: tables[0] },
    { id: "r2", type: "CALL_WAITER", status: "NEW", message: "لطفاً به میز ما سر بزنید.", createdAt: ago(1), updatedAt: ago(1), table: tables[2] },
    { id: "r3", type: "ADD_ORDER_HELP", status: "IN_PROGRESS", message: "دربارهٔ منو سؤال داریم.", createdAt: ago(5), updatedAt: ago(3), table: tables[1] },
  ];
  const [filter, setFilter] = useState("active");
  const visibleOrders = filter === "active" || filter === "all" ? orders : orders.filter(order => order.status === filter);
  function navigate(tab: Tab) {
    if (tab in sources) {
      setPage(tab as Page); window.scrollTo(0, 0);
      parent.postMessage({ type: "staff-qa-page", page: tab }, location.origin);
    } else setMessage("این بخش در اپ اصلی بررسی می‌شود.");
  }
  return <div className="app-shell work-shell">
    <WorkHeader title={workTitles[page]!} restaurant="رستوران دمو" connected online loading={false} onRefresh={() => setMessage("تازه‌سازی پیش‌نمایش")} onAccount={() => setMessage("حساب کاربری در اپ اصلی بررسی می‌شود.")} />
    <main className="work-main">
      <OrderComposer hidden={page !== "new"} catalog={catalog} tables={tables} session={session} server={server} initialTable={initialTable} onPickTableConsumed={() => setInitialTable(null)} onCreated={() => setMessage("ثبت واقعی فقط در آزمون tenant موقت انجام می‌شود.")} />
      {page === "orders" ? <OrdersPanel orders={visibleOrders} counts={counts} session={session} server={server} currency="TOMAN" timezone="Asia/Tehran" filter={filter} onFilter={setFilter} onSuccess={setMessage} nextCursor={null} onMore={() => {}} busyMore={false} /> : null}
      {page === "requests" ? <RequestsPanel requests={requests} session={session} server={server} timezone="Asia/Tehran" onSuccess={setMessage} /> : null}
      {message ? <p role="status">{message}</p> : null}
    </main>
    <StaffNavigation manager={manager} tab={page} requestCount={0} onNavigate={navigate} />
  </div>;
}

function Board() {
  const [page, setPage] = useState<Page>("new"), [framePage, setFramePage] = useState<Page>("new");
  const [width, setWidth] = useState(390), [height, setHeight] = useState(844);
  const [compare, setCompare] = useState(true), [hide, setHide] = useState(false), [reset, setReset] = useState(0);
  const [flags, setFlags] = useState<string[]>([]);
  useEffect(() => {
    const receive = (event: MessageEvent) => { if (event.origin === location.origin && event.data?.type === "staff-qa-page" && event.data.page in sources) setPage(event.data.page); };
    window.addEventListener("message", receive); return () => window.removeEventListener("message", receive);
  }, []);
  return <>
    {!hide ? <aside dir="rtl" style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 12, background: "white", padding: 12, fontSize: 12 }}>
      <label>صفحه<select aria-label="صفحه پیش‌نمایش" value={page} onChange={event => { setPage(event.target.value as Page); setFramePage(event.target.value as Page); }}>{Object.entries(pageNames).map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select></label>
      <label>عرض<select aria-label="عرض پیش‌نمایش" value={width} onChange={event => setWidth(Number(event.target.value))}>{[320, 375, 390, 505, 844, 1124].map(value => <option key={value} value={value}>{value}</option>)}</select></label>
      <label>ارتفاع<select aria-label="ارتفاع پیش‌نمایش" value={height} onChange={event => setHeight(Number(event.target.value))}>{[390, 759, 844, 1000].map(value => <option key={value} value={value}>{value}</option>)}</select></label>
      <label><input type="checkbox" checked={compare} onChange={event => setCompare(event.target.checked)} />مقایسه طرح</label>
      {[["empty", "حالت خالی"], ["long", "نام بلند"], ["manager", "مدیر"], ["modifiers", "انتخاب‌های غذا"], ["unavailable", "آیتم ناموجود"], ["noPos", "بدون مجوز سفارش"]].map(([flag, label]) => <label key={flag}><input type="checkbox" checked={flags.includes(flag)} onChange={event => setFlags(values => event.target.checked ? [...values, flag] : values.filter(value => value !== flag))} />{label}</label>)}
      <button onClick={() => setReset(value => value + 1)}>بازنشانی پیش‌نمایش</button><button onClick={() => setHide(true)}>پنهان کردن تنظیمات بررسی</button>
      <p>داده ساختگی؛ دکمه‌های ثبت واقعی در اپ اصلی با tenant موقت بررسی می‌شوند.</p>
    </aside> : <button onClick={() => setHide(false)} style={{ position: "fixed", left: 4, top: 4, fontSize: 10, zIndex: 150 }}>تنظیمات بررسی</button>}
    <div style={{ display: "flex", alignItems: "start", gap: 24, width: "max-content", margin: "16px auto" }}>
      <iframe title="پیش‌نمایش اپ" src={"/qa/workflow-screen.html?page=" + framePage + "&reset=" + reset + flags.map(flag => "&" + flag + "=1").join("")}
        style={{ width, height, display: "block", border: 0, flexShrink: 0 }} />
      {compare ? <img alt="طرح تأییدشده" src={sources[page]} style={{ width, height: "auto", display: "block" }} /> : null}
    </div>
  </>;
}

const root = createRoot(document.getElementById("root")!);
root.render(location.pathname.endsWith("workflow-screen.html") ? <Screen /> : <Board />);
if (import.meta.hot) import.meta.hot.dispose(() => root.unmount());
