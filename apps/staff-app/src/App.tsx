import {serviceUnavailable} from "./lib/connectivity";
import { useCallback, useEffect, useRef, useState } from "react";
import { BellRing, ChevronLeft, LogOut, RefreshCw, Server, Settings, Table2, Truck, Users, WifiOff, type LucideIcon } from "lucide-react";
import type { Catalog, RequestItem, Session, Summary, Table, Tab } from "./types";
import { api, ApiError, clearSession, readSession, saveSession } from "./lib/api";
import { dateTime, number } from "./lib/format";
import { useLive } from "./lib/useLive";
import { useStaffOrders } from "./lib/useStaffOrders";
import { Login } from "./components/Login";
import { StaffBrand } from "./components/StaffBrand";
import { Home } from "./components/Home";
import { OrderComposer } from "./components/OrderComposer";
import { OrdersPanel } from "./components/OrdersPanel";
import { RequestsPanel } from "./components/RequestsPanel";
import { MenuPanel, StaffPanel, TablesPanel } from "./components/Management";
import { Alert, Button, PageHeading } from "./components/ui";
import { PwaInstall } from "./components/PwaInstall";
import { StaffNavigation, WorkHeader, workTitles } from "./components/WorkChrome";
import { OfflineCashQueue } from "./components/OfflineCashQueue";
import { CourierTrips } from "./components/CourierTrips";
import { cacheOfflineCatalog, loadOfflineCatalog, offlineScope, type OfflineCatalog } from "./lib/offline-cash";
import { useOfflineCash } from "./lib/useOfflineCash";

const validTabs: Tab[] = ["home", "new", "orders", "requests", "menu", "more", "staff", "tables", "trips"];
const hashTab = () => validTabs.includes(location.hash.slice(1) as Tab) ? location.hash.slice(1) as Tab : "home";
type SavedSession = Session & { server: string };
type Data = { catalog: Catalog; tables: Table[]; requests: RequestItem[]; summary: Summary };

export function App() {
  const [session, setSession] = useState<SavedSession | null>(readSession);
  const [tab, setTab] = useState<Tab>(hashTab), [filter, setFilter] = useState("active");
  const [liveData, setData] = useState<Data | null>(null), [verified, setVerified] = useState(false);
  const [cached, setCached] = useState<OfflineCatalog>();
  const [loading, setLoading] = useState(false), [error, setError] = useState("");
  const [notice, setNotice] = useState(""), [online, setOnline] = useState(navigator.onLine);
  const [initialTable, setInitialTable] = useState<string | null>(null), [loggingOut, setLoggingOut] = useState(false);
  const [awaitingOrder, setAwaitingOrder] = useState(false);
  const current = useRef(session), sequence = useRef(0);
  current.current = session;
  const manager = session?.role === "RESTAURANT_OWNER";
  const cacheKey = session ? offlineScope(session) : null;
  const localData = cached?.scope === cacheKey ? cached : undefined;
  const data: Data | null = liveData ?? (!online && localData ? {
    catalog: localData.catalog, tables: localData.tables, requests: [],
    summary: { activeOrders: 0, readyOrders: 0, openTables: 0, requests: 0, updatedAt: localData.createdAt },
  } : null);

  useEffect(() => {
    if (!cacheKey) return;
    let active = true;
    void loadOfflineCatalog(cacheKey).then(record => { if (active) setCached(record); }).catch(() => undefined);
    return () => { active = false; };
  }, [cacheKey]);

  const navigate = useCallback((destination: Tab) => { location.hash = destination; setTab(destination); }, []);
  const consumedTable = useCallback(() => setInitialTable(null), []);
  const expire = useCallback((token?: string) => {
    if (token && current.current?.accessToken !== token) return;
    sequence.current++; clearSession(); setSession(null); setVerified(false); setData(null); setError(""); setAwaitingOrder(false);
  }, []);
  const orders = useStaffOrders(verified ? session : null, filter, tab === "orders", expire);
  const refreshOrders = orders.refresh;
  const refresh = useCallback(async () => {
    const active = current.current;
    if (!active) return;
    const version = ++sequence.current;
    setLoading(true);
    try {
      const me = await api<Omit<Session, "accessToken" | "expiresAt">>(active.server, "me", active);
      if (current.current?.accessToken !== active.accessToken) return;
      if(sequence.current!==version) return;
      const next = { ...active, ...me };
      saveSession(next, active.server);
      setSession(previous => previous?.accessToken === active.accessToken && (previous.role !== next.role || JSON.stringify(previous.permissions) !== JSON.stringify(next.permissions) || previous.user.name !== next.user.name) ? next : previous);
      setVerified(true);
      const [catalog, tables, summary, requests] = await Promise.all([
        api<Catalog>(active.server, "catalog", active),
        api<{ tables: Table[] }>(active.server, "tables", active),
        api<Summary>(active.server, "summary", active),
        api<{ requests: RequestItem[] }>(active.server, "requests", active),
        refreshOrders(),
      ]);
      if (sequence.current === version && current.current?.accessToken === active.accessToken) {
        setOnline(true);
        setData({ catalog, tables: tables.tables, summary, requests: requests.requests }); setError(""); setAwaitingOrder(false);
        const record = { scope: offlineScope(active), catalog, tables: tables.tables, createdAt: new Date().toISOString() };
        setCached(record);
        void cacheOfflineCatalog(record).catch(() => undefined);
      }
    } catch (error) {
      if (current.current?.accessToken !== active.accessToken) return;
      if (error instanceof ApiError && (error.status === 401 || error.code === "ROLE_NOT_SUPPORTED")) { expire(active.accessToken); return; }
      if(sequence.current!==version) return;
      if(error instanceof ApiError){
        const unavailable=serviceUnavailable(error.status);
        setOnline(!unavailable);
        if(!unavailable) setVerified(false);
      }
      setError((error as Error).message);
    } finally { if (sequence.current === version) setLoading(false); }
  }, [expire, refreshOrders]);
  const cash = useOfflineCash(session, online && verified, () => { setNotice("دریافت‌های آفلاین همگام شدند."); void refresh(); });
  useEffect(() => { if (session) void refresh(); }, [session?.accessToken, refresh]);
  const connected = useLive(session?.server || "", session?.accessToken, () => void refresh(), expire);

  useEffect(() => {
    const hashChanged = () => setTab(hashTab());
    const network = () => { if (navigator.onLine) void refresh(); else setOnline(false); };
    window.addEventListener("hashchange", hashChanged); window.addEventListener("online", network); window.addEventListener("offline", network);
    return () => { window.removeEventListener("hashchange", hashChanged); window.removeEventListener("online", network); window.removeEventListener("offline", network); };
  }, [refresh]);
  useEffect(()=>{
    if(!session || (online && connected)) return;
    const timer=window.setInterval(()=>{if(!loading && navigator.onLine) void refresh()},online?30000:12000);
    return ()=>window.clearInterval(timer);
  },[session,online,connected,loading,refresh]);
  useEffect(() => {
    if (verified && !manager && ["menu", "staff", "tables"].includes(tab)) navigate("home");
  }, [manager, verified, tab, navigate]);
  useEffect(() => { if (!notice) return; const timer = setTimeout(() => setNotice(""), 5500); return () => clearTimeout(timer); }, [notice]);
  useEffect(() => { window.scrollTo(0, 0); }, [tab]);

  function loggedIn(value: Session, server: string) {
    saveSession(value, server); sequence.current++; setData(null); setVerified(false); setSession({ ...value, server }); setFilter("active"); setError(""); setAwaitingOrder(false); navigate("home");
  }
  async function logout() {
    if (!current.current) return;
    setLoggingOut(true);
    try { await api(current.current.server, "auth/logout", current.current, "POST"); }
    catch { /* Local credentials are cleared even if the server is unreachable. */ }
    finally { expire(); setLoggingOut(false); navigate("home"); }
  }
  function changed(message: string) { setNotice(message); void refresh(); }
  function chooseFilter(value: string) {
    if (value === filter) return;
    setFilter(value);
    window.scrollTo(0, 0);
  }
  if (!session) return <><PwaInstall /><Login onLogin={loggedIn} /></>;
  const workTitle = workTitles[tab];
  const currency = data?.catalog.restaurant.currency || "TOMAN", timezone = data?.catalog.restaurant.timezone || "Asia/Tehran";
  return <div className={"app-shell" + (workTitle ? " work-shell" : "")}>
    <PwaInstall />
    {workTitle ? <WorkHeader title={workTitle} restaurant={session.restaurant.name} connected={connected} online={online} loading={loading} onRefresh={() => void refresh()} onAccount={() => navigate("more")} /> :
      <header className="app-header"><div className="app-header-inner"><StaffBrand /><div className="restaurant-identity"><strong>{session.restaurant.name}</strong><span>{session.user.name || session.user.email}<i />{manager ? "مدیر رستوران" : "گارسون"}</span></div><button type="button" className={`connection-pill ${connected ? "connected" : ""}`} onClick={() => void refresh()} aria-label="تازه‌سازی اطلاعات سرور"><span className="live-dot" />{connected ? "ارتباط زنده" : online ? "اتصال دوباره" : "آفلاین"}</button><button type="button" className="icon-button refresh-button" aria-label="تازه‌سازی" onClick={() => void refresh()} disabled={loading}><RefreshCw aria-hidden="true" size={20} className={loading ? "spin" : ""} /></button></div></header>}
    <main className={workTitle ? "work-main" : "app-main"}>
      {!online ? <Alert kind="info"><WifiOff aria-hidden="true" size={19} />ارتباط با سرور قطع است. با مجوز معتبر شیفت فقط دریافت نقدی داخل سالن را ثبت کنید. سفارش را به آشپزخانه اطلاع دهید و پس از اتصال، صف را بررسی کنید.</Alert> : null}
      {error ? <Alert>{error}<Button tone="quiet" onClick={() => void refresh()}>تلاش دوباره</Button></Alert> : null}
      {tab === "orders" ? <OfflineCashQueue rows={cash.rows} timezone={timezone} online={online && verified} working={cash.working} onSync={cash.sync} onReturn={cash.markReturned} /> : null}
      {!data || (!verified && online) ? <div className="app-loading" role="status"><span className="loading-circle" /><h1>در حال آماده‌کردن رستوران…</h1><p>{online ? "حساب و آخرین وضعیت سفارش‌ها بررسی می‌شود." : "فهرست قیمت ذخیره‌شده برای این حساب در دسترس نیست."}</p></div> : <>
        {tab === "home" ? <Home catalog={data.catalog} tables={data.tables} summary={data.summary} session={session} navigate={navigate} pickTable={id => { setInitialTable(id); navigate("new"); }} /> : null}
        <OrderComposer hidden={tab !== "new"} offline={!online} key={`${session.user.id}:${session.restaurant.id}`} catalog={data.catalog} tables={data.tables} session={session} server={session.server} initialTable={initialTable} onPickTableConsumed={consumedTable} onCreated={orderNumber => { setAwaitingOrder(true); changed(`سفارش ${number(orderNumber)} با تأیید سرور ثبت شد.`); setFilter("active"); navigate("orders"); }}
          onOfflineCash={async (payload, currency, names) => {
            await cash.enqueue(payload, currency, names);
            setNotice("دریافت نقدی روی دستگاه و در صف ارسال ثبت شد.");
            navigate("orders");
          }}
        />
        {tab === "orders" && online ? <>
          {orders.error ? <Alert>{orders.error}<Button tone="quiet" onClick={() => void refreshOrders()}>تلاش دوباره</Button></Alert> : null}
          <OrdersPanel orders={orders.page?.orders ?? []} counts={orders.page?.counts} loading={awaitingOrder || orders.loading} session={session} server={session.server} currency={currency} timezone={timezone} filter={filter} onFilter={chooseFilter} onSuccess={changed} nextCursor={orders.page?.nextCursor ?? null} onMore={() => void orders.more()} busyMore={orders.busyMore} />
        </> : null}
        {tab === "requests" ? <RequestsPanel requests={data.requests} session={session} server={session.server} timezone={timezone} onSuccess={changed} /> : null}
        {tab === "trips" ? <CourierTrips key={`${session.user.id}:${session.restaurant.id}`} session={session} server={session.server} online={online} /> : null}
        {tab === "menu" && manager ? <MenuPanel catalog={data.catalog} session={session} server={session.server} onSuccess={changed} /> : null}
        {tab === "staff" && manager ? <StaffPanel session={session} server={session.server} onSuccess={changed} /> : null}
        {tab === "tables" && manager ? <TablesPanel tables={data.tables} session={session} server={session.server} onSuccess={changed} /> : null}
        {tab === "more" ? <section className="page-stack"><PageHeading eyebrow="رستوران شما" title="همراه تیم، در همه بخش‌ها">ابزارهای تیم و تنظیمات اتصال</PageHeading><div className="more-grid">{manager ? <><MoreButton icon={Users} title="کارکنان و دسترسی‌ها" description="حساب گارسون و مجوزها" onClick={() => navigate("staff")} /><MoreButton icon={Table2} title="مدیریت میزها" description="نام، ظرفیت و وضعیت میزها" onClick={() => navigate("tables")} /><MoreButton icon={BellRing} title="درخواست‌های میز" description={`${number(data.requests.length)} درخواست در انتظار رسیدگی`} onClick={() => navigate("requests")} /></> : null}<div className="connection-card"><Server aria-hidden="true" size={24} /><h2>اتصال رستوران</h2><p dir="ltr">{session.server}</p><span className="muted small">آخرین دریافت اطلاعات: {dateTime(data.summary.updatedAt, timezone)}</span></div></div>
          <MoreButton icon={Truck} title="سفرهای من" description="دریافت سفارش، موقعیت و تحویل" onClick={() => navigate("trips")} />
          {session.restaurants.length > 1 ? <div className="card form-stack"><label htmlFor="restaurant-switch">رستوران فعال<select id="restaurant-switch" value={session.restaurant.slug} onChange={async event => {
            try { const value = await api<Session>(session.server, "auth/restaurant", session, "POST", { slug: event.target.value }); loggedIn(value, session.server); }
            catch (error) { setError((error as Error).message); }
          }}>{session.restaurants.map(restaurant => <option value={restaurant.slug} key={restaurant.id}>{restaurant.name}</option>)}</select></label></div> : null}
          <div className="account-card"><div><strong>{session.user.name || "حساب رستوران"}</strong><p dir="ltr">{session.user.email}</p><span className="muted small">سرویلا همراه · نسخه ۰.۳.۰</span></div><Button tone="secondary" busy={loggingOut} onClick={() => void logout()}><LogOut aria-hidden="true" size={18} />خروج از حساب</Button></div>
          <Button tone="quiet" onClick={() => void logout()} disabled={loggingOut}><Settings aria-hidden="true" size={18} />تغییر سرور و ورود با حساب دیگر</Button>
        </section> : null}
        {tab !== "more" && !workTitle && !manager ? <div className="waiter-account-actions"><Button tone="quiet" busy={loggingOut} onClick={() => void logout()}><LogOut aria-hidden="true" size={17} />خروج از حساب</Button></div> : null}
      </>}
    </main>
    <StaffNavigation manager={manager} tab={tab} requestCount={data?.requests.length || 0} onNavigate={navigate} />
    {notice ? <div className="toast" role="status">{notice}</div> : null}
  </div>;
}

function MoreButton({ icon: Icon, title, description, onClick }: { icon: LucideIcon; title: string; description: string; onClick(): void }) {
  return <button type="button" className="more-button" aria-label={title} onClick={onClick}><span><Icon aria-hidden="true" size={25} /></span><div><h2>{title}</h2><p>{description}</p></div><ChevronLeft aria-hidden="true" size={20} /></button>;
}
