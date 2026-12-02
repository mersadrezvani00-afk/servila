import { useEffect, useId, useMemo, useState } from "react";
import { ArrowLeft, Check, Clock3, Plus, Search, Table2, Users, X } from "lucide-react";
import type { Table } from "../types";
import { number } from "../lib/format";
import { tableLabel, tableState, tableTitle, tableView, type TableFilter } from "../lib/tables";
import { Alert, Button, Empty, Modal } from "./ui";
import "./TableBrowser.css";

const filters: Array<{ value: TableFilter; label: string }> = [
  { value: "all", label: "همه" }, { value: "busy", label: "در جریان" },
  { value: "ready", label: "آماده" }, { value: "idle", label: "بدون سفارش" },
];
const stateLabel = { ready: "آماده", busy: "در جریان", idle: "بدون سفارش" };

// Small sets fill the available width; wrapping rows grow to fill their remaining
// space too. Large sets use the compact five-column layout from the approved mock.
function columnsFor(count: number) {
  if (count <= 3) return Math.max(1, count);
  if (count === 4) return 2;
  if (count <= 6 || count === 9) return 3;
  if (count <= 8) return 4;
  return 5;
}

export function TableBrowser({ tables, canOrder, onPickTable, onManage }: {
  tables: Table[]; canOrder: boolean; onPickTable(id: string): void; onManage?: () => void;
}) {
  const [query, setQuery] = useState(""), [filter, setFilter] = useState<TableFilter>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const searchId = useId(), headingId = useId(), resultsId = useId();
  const { active, counts, visible } = useMemo(() => tableView(tables, query, filter), [tables, query, filter]);
  const selected = active.find(table => table.id === selectedId);
  useEffect(() => { if (selectedId && !selected) setSelectedId(null); }, [selectedId, selected]);
  function reset() { setQuery(""); setFilter("all"); }
  const count = visible.length;

  return <section className="table-browser" aria-labelledby={headingId}>
    <div className="section-heading table-browser-heading"><div><h2 id={headingId}>میزهای رستوران</h2><p className="muted small">{number(active.length)} میز در یک نگاه</p></div>
      {onManage ? <Button tone="quiet" onClick={onManage}>مدیریت میزها<ArrowLeft aria-hidden="true" size={16} /></Button> : null}
    </div>
    {active.length ? <>
      <div className="search-field table-search"><Search aria-hidden="true" size={20} /><label className="sr-only" htmlFor={searchId}>جست‌وجوی شماره یا نام میز</label>
        <input id={searchId} type="search" placeholder="شماره یا نام میز…" autoComplete="off" value={query} aria-controls={resultsId} onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === "Escape") setQuery(""); }} />
        {query ? <button type="button" className="icon-button table-search-clear" aria-label="پاک کردن جست‌وجوی میز" onClick={() => setQuery("")}><X aria-hidden="true" size={17} /></button> : null}
      </div>
      <div className="table-filters" role="group" aria-label="فیلتر وضعیت میزها">{filters.map(item => <button type="button" key={item.value} className={`table-filter ${filter === item.value ? "is-selected" : ""}`} aria-pressed={filter === item.value} aria-controls={resultsId} onClick={() => setFilter(item.value)}>
        <span>{item.label}</span><span className="table-filter-count">{number(counts[item.value])}</span>
      </button>)}</div>
      <div id={resultsId} className="table-results" aria-label="نتیجه میزها">
        <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">{number(count)} میز نمایش داده می‌شود.</p>
        {count ? <div className="table-grid" data-columns={columnsFor(count)} data-density={count <= 3 ? "few" : count <= 9 ? "comfortable" : "compact"}>
          {visible.map(table => {
            const state = tableState(table);
            const detail = state === "ready" ? `${number(table.readyCount)} سفارش آماده تحویل، ${number(table.activeOrderCount)} سفارش در جریان` : state === "busy" ? `${number(table.activeOrderCount)} سفارش در جریان` : "بدون سفارش در حال آماده‌سازی";
            return <button type="button" key={table.id} className={`table-tile table-tile--${state}`} aria-label={`${tableTitle(table)}، ${detail}`} aria-haspopup="dialog" onClick={() => setSelectedId(table.id)}>
              <span className="table-tile-name">{tableLabel(table.name)}</span>
              <span className="table-tile-state">{state === "ready" ? <Check aria-hidden="true" size={15} strokeWidth={2.5} /> : state === "busy" ? <Clock3 aria-hidden="true" size={14} /> : null}{stateLabel[state]}</span>
            </button>;
          })}
        </div> : <div className="table-empty"><Empty title="میزی با این شرایط پیدا نشد" icon={<Search aria-hidden="true" size={27} />}>شماره یا نام میز و فیلتر وضعیت را تغییر دهید.</Empty><Button tone="secondary" onClick={reset}>نمایش همه میزها</Button></div>}
      </div>
      <div className="table-browser-footer"><p>برای دیدن جزئیات، میز را لمس کنید.</p>{query || filter !== "all" ? <span>{number(count)} از {number(active.length)} میز</span> : null}</div>
      <p className="floor-note">وضعیت میزها مربوط به آماده‌سازی سفارش است؛ تسویه صورتحساب جداگانه ثبت می‌شود.</p>
    </> : <Empty title="هنوز میز فعالی تعریف نشده" icon={<Table2 aria-hidden="true" size={30} />}>{onManage ? "از مدیریت میزها، اولین میز را اضافه کنید." : "از مدیر بخواهید میزهای سالن را تعریف کند."}</Empty>}
    {selected ? <Modal title={tableTitle(selected)} onClose={() => setSelectedId(null)}>
      <div className="table-details">
        <div className={`table-detail-state table-detail-state--${tableState(selected)}`}>
          {tableState(selected) === "ready" ? <Check aria-hidden="true" size={24} /> : tableState(selected) === "busy" ? <Clock3 aria-hidden="true" size={24} /> : <Table2 aria-hidden="true" size={24} />}
          <div><strong>{selected.readyCount ? `${number(selected.readyCount)} سفارش آماده تحویل` : selected.activeOrderCount ? `${number(selected.activeOrderCount)} سفارش در جریان` : "بدون سفارش در حال آماده‌سازی"}</strong>
            {selected.readyCount ? <p>{number(selected.activeOrderCount)} سفارش فعال برای این میز</p> : null}</div>
        </div>
        <dl className="table-detail-info"><div><dt>کد میز</dt><dd><bdi>{selected.code}</bdi></dd></div><div><dt><Users aria-hidden="true" size={15} />ظرفیت</dt><dd>{selected.capacity ? `${number(selected.capacity)} نفر` : "تعیین نشده"}</dd></div></dl>
        <p className="muted small">وضعیت سفارش، فعال بودن صورتحساب یا خالی بودن میز را مشخص نمی‌کند.</p>
        {!canOrder ? <Alert>مجوز ثبت سفارش برای حساب شما فعال نیست.</Alert> : null}
        <Button className="button-full button-tall" disabled={!canOrder} onClick={() => { setSelectedId(null); onPickTable(selected.id); }}><Plus aria-hidden="true" size={19} />سفارش تازه برای این میز</Button>
      </div>
    </Modal> : null}
  </section>;
}
