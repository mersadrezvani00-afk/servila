import { ArrowLeft, BellRing, CheckCheck, ClipboardList, CreditCard, Plus } from "lucide-react";
import type { Catalog, Session, Summary, Table, Tab } from "../types";
import { money, number } from "../lib/format";
import { Button, PageHeading } from "./ui";
import { TableBrowser } from "./TableBrowser";

export function Home({ catalog, tables, summary, session, navigate, pickTable }: { catalog: Catalog; tables: Table[]; summary: Summary | null; session: Session; navigate(tab: Tab): void; pickTable(id: string): void }) {
  const manager = session.role === "RESTAURANT_OWNER";
  const date = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { weekday: "long", day: "numeric", month: "long", timeZone: catalog.restaurant.timezone }).format(new Date());
  const visible = tables.filter(table => table.status === "ACTIVE");
  return <section className="page-stack"><PageHeading eyebrow={date} title={manager ? "رستوران در یک نگاه" : "سالن امروز، دست شماست"} action={<Button onClick={() => navigate("new")}><Plus aria-hidden="true" size={19} />سفارش جدید</Button>}>{manager ? "سفارش‌ها و تیم رستوران را از همین‌جا همراهی کنید." : "میز مشتری را انتخاب کنید و سفارش بگیرید."}</PageHeading>
    {manager ? <div className="dashboard-stats">
      <button className="stat-card stat-featured" type="button" onClick={() => navigate("orders")}><span className="stat-icon"><ClipboardList aria-hidden="true" size={22} /></span><span className="stat-value">{number(summary?.activeOrders || 0)}</span><span>سفارش در جریان</span><ArrowLeft className="stat-arrow" aria-hidden="true" size={18} /></button>
      <button className="stat-card" type="button" onClick={() => navigate("orders")}><span className="stat-icon"><CheckCheck aria-hidden="true" size={22} /></span><span className="stat-value">{number(summary?.readyOrders || 0)}</span><span>آماده تحویل</span></button>
      <button className="stat-card" type="button" onClick={() => navigate("requests")}><span className="stat-icon"><BellRing aria-hidden="true" size={22} /></span><span className="stat-value">{number(summary?.requests || 0)}</span><span>درخواست میز</span></button>
      <div className="stat-card revenue-stat"><span className="stat-icon"><CreditCard aria-hidden="true" size={22} /></span><span className="stat-value money-value">{summary?.revenue ? money(summary.revenue.today, catalog.restaurant.currency) : "—"}</span><span>دریافت خالص امروز</span></div>
    </div> : <div className="floor-summary"><span><i className="live-dot" />{number(visible.length)} میز در سالن</span><span>{number(summary?.readyOrders || 0)} سفارش آماده</span><button type="button" onClick={() => navigate("requests")}>{number(summary?.requests || 0)} درخواست مشتری<ArrowLeft aria-hidden="true" size={16} /></button></div>}
    {manager && summary?.revenue ? <div className="revenue-strip"><div><span>دریافت نقدی امروز</span><b>{money(summary.revenue.cash, catalog.restaurant.currency)}</b></div><div><span>کارتخوان امروز</span><b>{money(summary.revenue.card, catalog.restaurant.currency)}</b></div><div><span>آنلاین امروز</span><b>{money(summary.revenue.online, catalog.restaurant.currency)}</b></div></div> : null}
    <TableBrowser tables={tables} canOrder={session.permissions.pos} onPickTable={pickTable} onManage={manager ? () => navigate("tables") : undefined} />
  </section>;
}
