import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Check, ChevronLeft, Minus, Plus, Search, ShoppingBag, Table2, Trash2, Utensils, X } from "lucide-react";
import type { CartLine, Catalog, MenuItem, OrderPayload, Selection, Session, Table } from "../types";
import { api, ApiError } from "../lib/api";
import { modifierKey, modifierPrice, money, number, requestId } from "../lib/format";
import { Alert, Button, Empty, Modal } from "./ui";
import { tableTitle } from "../lib/tables";
import { itemQuantity, simpleLineKey } from "../lib/workflow";
import type { OfflineCashPayload } from "../lib/offline-cash";

function ModifierPicker({ item, initial = [], onConfirm, onClose, currency }: { item: MenuItem; initial?: Selection[];
  onConfirm(selections: Selection[]): void; onClose(): void; currency: string }) {
  const [selections, setSelections] = useState(initial), [error, setError] = useState("");
  function toggle(groupId: string, optionId: string, max: number) {
    setError("");
    setSelections(current => {
      const present = current.some(value => value.groupId === groupId && value.optionId === optionId);
      if (present) return current.filter(value => value.groupId !== groupId || value.optionId !== optionId);
      if (max === 1) return [...current.filter(value => value.groupId !== groupId), { groupId, optionId }];
      if (current.filter(value => value.groupId === groupId).length >= max) { setError(`حداکثر ${number(max)} گزینه در این گروه انتخاب کنید.`); return current; }
      return [...current, { groupId, optionId }];
    });
  }
  let price = item.priceInCents;
  for (const group of item.modifierGroups) for (const option of group.options) if (selections.some(value => value.groupId === group.id && value.optionId === option.id)) price += option.priceInCents;
  return <Modal title={item.name} onClose={onClose}><form className="form-stack" onSubmit={event => {
    event.preventDefault();
    if (!item.isOrderable) return;
    try { modifierPrice(item, selections); onConfirm(selections); } catch (error) { setError((error as Error).message); }
  }}>{error ? <Alert>{error}</Alert> : null}
    {!item.isOrderable ? <Alert>این غذا در حال حاضر ناموجود است.</Alert> : null}
    {item.modifierGroups.map(group => <fieldset className="modifier-group" key={group.id}><legend>{group.name}<span>{group.minSelections ? `حداقل ${number(group.minSelections)}` : "اختیاری"} · حداکثر {number(group.maxSelections)}</span></legend>
      {group.options.map(option => {
        const checked = selections.some(value => value.groupId === group.id && value.optionId === option.id);
        return <label key={option.id} className={`option-row ${!option.isAvailable ? "unavailable" : ""}`}><input type="checkbox" disabled={!option.isAvailable && !checked} checked={checked} onChange={() => toggle(group.id, option.id, group.maxSelections)} /><span>{option.name}{!option.isAvailable ? " (ناموجود)" : ""}</span><b>{option.priceInCents ? `+ ${money(option.priceInCents, currency)}` : "بدون هزینه"}</b></label>;
      })}
    </fieldset>)}
    <Button type="submit" className="button-full button-tall" disabled={!item.isOrderable}>افزودن به سفارش<span>{money(price, currency)}</span></Button>
  </form></Modal>;
}

export function OrderComposer({ hidden, catalog, tables, session, server, initialTable, onCreated, onPickTableConsumed, offline, onOfflineCash }: {
  hidden: boolean; catalog: Catalog; tables: Table[]; session: Session; server: string; initialTable: string | null;
  onCreated(orderNumber: number): void; onPickTableConsumed(): void;
  offline?: boolean;
  onOfflineCash?: (payload: OfflineCashPayload, currency: string, names: string[]) => Promise<void>;
}) {
  const [cart, setCart] = useState<CartLine[]>([]), [tableId, setTableId] = useState("");
  const [note, setNote] = useState(""), [customerName, setCustomerName] = useState("");
  const [search, setSearch] = useState(""), [category, setCategory] = useState("all");
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [attempt, setAttempt] = useState<OrderPayload | null>(null), [uncertain, setUncertain] = useState(false);
  const [choice, setChoice] = useState<{ itemId: string; line?: CartLine } | null>(null);
  // Keep the composer mounted across tabs so an unconfirmed request retains its key and cart.
  useEffect(() => {
    if (initialTable !== null && !busy && !uncertain) { setTableId(initialTable); onPickTableConsumed(); }
  }, [initialTable, busy, uncertain, onPickTableConsumed]);
  const currency = catalog.restaurant.currency;
  const locked = busy || uncertain;
  const items = useMemo(() => new Map(catalog.categories.flatMap(category => category.menuItems).map(item => [item.id, item])), [catalog]);
  const choiceItem = choice ? items.get(choice.itemId) : undefined;
  const visible = catalog.categories.filter(value => value.isActive && (category === "all" || value.id === category))
    .map(value => ({ ...value, menuItems: value.menuItems.filter(item => `${item.name} ${item.description || ""}`.toLocaleLowerCase("fa-IR").includes(search.trim().toLocaleLowerCase("fa-IR"))) }))
    .filter(value => value.menuItems.length > 0);
  const quantity = cart.reduce((sum, line) => sum + line.quantity, 0);
  const total = cart.reduce((sum, line) => sum + line.quantity * line.expectedUnitPriceInCents, 0);
  const selectedTable = tables.find(table => table.id === tableId);
  const visibleItems = visible.flatMap(category => category.menuItems);
  const canCaptureOffline = Boolean(offline && !attempt && onOfflineCash && total > 0 && session.permissions.pos && session.permissions.payments &&
    catalog.offlineCash && Date.parse(catalog.offlineCash.validUntil) > Date.now());

  function add(item: MenuItem, selections: Selection[] = [], editingKey?: string) {
    if (locked || !item.isOrderable) return;
    try {
      const { price, summary } = modifierPrice(item, selections), key = modifierKey(item.id, selections);
      const retained = cart.filter(line => line.key !== editingKey);
      const existing = retained.find(line => line.key === key);
      if (!existing && retained.length >= 50) throw new Error("حداکثر ۵۰ ردیف در هر سفارش مجاز است.");
      const count = editingKey ? cart.find(line => line.key === editingKey)?.quantity || 1 : 1;
      if (existing && existing.quantity + count > 99) throw new Error("حداکثر تعداد هر ترکیب ۹۹ عدد است.");
      setCart(existing ? retained.map(line => line.key === key ? { ...line, quantity: line.quantity + count } : line)
        : [...retained, { key, id: item.id, name: item.name, quantity: count, selections, summary, expectedUnitPriceInCents: price }]);
      setChoice(null); setAttempt(null); setError("");
    } catch (error) { setError((error as Error).message); }
  }
  function changeQuantity(key: string, amount: number) {
    if (locked) return;
    setAttempt(null); setError("");
    setCart(current => current.map(line => line.key === key ? { ...line, quantity: Math.min(99, line.quantity + amount) } : line).filter(line => line.quantity > 0));
  }
  async function submit(event: FormEvent) {
    event.preventDefault(); setError("");
    if (!cart.length || busy) return;
    if (session.role === "STAFF" && !tableId) { setError("ابتدا میز مشتری را انتخاب کنید."); return; }
    if (!attempt) {
      try {
        for (const line of cart) {
          const item = items.get(line.id);
          if (!item?.isOrderable) throw new Error(`«${line.name}» در حال حاضر ناموجود است.`);
          modifierPrice(item, line.selections);
        }
      } catch (error) {
        setError((error as Error).message);
        return;
      }
    }
    const payload = attempt || { idempotencyKey: requestId(), tableId, note, customerName,
      cart: cart.map(({ id, quantity, selections, expectedUnitPriceInCents }) => ({ id, quantity, selections, expectedUnitPriceInCents })) };
    if (!navigator.onLine) {
      if (!canCaptureOffline || !onOfflineCash || !catalog.offlineCash || Date.parse(catalog.offlineCash.validUntil) <= Date.now()) {
        setError("ثبت نقدی آفلاین به مجوز و فهرست قیمت معتبر صندوق نیاز دارد.");
        return;
      }
      setBusy(true);
      try {
        await onOfflineCash({ order: payload, grant: catalog.offlineCash.grant, capturedAt: new Date().toISOString(), amountInCents: total }, currency, [selectedTable ? tableTitle(selectedTable) : "حضوری", ...cart.map(line => line.quantity+" × "+line.name+(line.summary?" · "+line.summary:""))]);
        setCart([]); setNote(""); setCustomerName(""); setTableId(""); setOpen(false);
      } catch (error) { setError((error as Error).message || "دریافت روی دستگاه ثبت نشد."); }
      finally { setBusy(false); }
      return;
    }
    setAttempt(payload); setBusy(true);
    try {
      const result = await api<{ success: true; message: string; data: { orderNumber: number } }>(server, "orders", session, "POST", payload);
      setCart([]); setNote(""); setCustomerName(""); setTableId(""); setOpen(false); setAttempt(null); setUncertain(false); onCreated(result.data.orderNumber);
    } catch (error) {
      setError((error as Error).message);
      if (!(error instanceof ApiError) || !error.status || error.status >= 500) setUncertain(true);
      else { setUncertain(false); setAttempt(null); }
    } finally { setBusy(false); }
  }

  function cartContent(prefix: string) {
    return <form className="cart-form" onSubmit={submit}>
      {error ? <Alert>{error}</Alert> : null}
      {uncertain ? <Alert kind="info">نتیجه این سفارش هنوز مشخص نیست. اتصال را بررسی کنید و با دکمه پایین، نتیجه همان سفارش را پیگیری کنید.</Alert> : null}
      <fieldset disabled={locked} className="cart-lines">
        {cart.map(line => <div className="cart-line" key={line.key}><div className="cart-line-title"><strong>{line.name}</strong><button type="button" className="icon-button" aria-label={`حذف ${line.name}`} onClick={() => { setCart(current => current.filter(value => value.key !== line.key)); setAttempt(null); }}><Trash2 aria-hidden="true" size={18} /></button></div>{line.summary ? <p className="muted small">{line.summary}</p> : null}
          <div className="cart-line-bottom"><span>{money(line.expectedUnitPriceInCents * line.quantity, currency)}</span><div className="stepper"><button type="button" aria-label={`افزایش ${line.name}`} onClick={() => changeQuantity(line.key, 1)}><Plus aria-hidden="true" size={17} /></button><output>{number(line.quantity)}</output><button type="button" aria-label={`کاهش ${line.name}`} onClick={() => changeQuantity(line.key, -1)}><Minus aria-hidden="true" size={17} /></button></div></div>
          {items.get(line.id)?.modifierGroups.length ? <Button tone="quiet" onClick={() => setChoice({ itemId: line.id, line })}>تغییر انتخاب‌ها</Button> : null}
        </div>)}
      </fieldset>
      <fieldset className="form-stack" disabled={locked}><label htmlFor={`${prefix}-table`}>میز سفارش<select id={`${prefix}-table`} value={tableId} onChange={event => { setTableId(event.target.value); setAttempt(null); }} required={session.role === "STAFF"}><option value="">{session.role === "STAFF" ? "میز را انتخاب کنید" : "سفارش حضوری بدون میز"}</option>{tables.filter(table => table.status === "ACTIVE").map(table => <option value={table.id} key={table.id}>{tableTitle(table)} · {table.code}</option>)}</select></label>
        <label htmlFor={`${prefix}-note`}>توضیحات برای آشپزخانه<textarea id={`${prefix}-note`} maxLength={500} placeholder="مثلاً بدون پیاز، نوشیدنی همراه غذا…" value={note} onChange={event => { setNote(event.target.value); setAttempt(null); }} /></label>
        <details className="optional-details"><summary>نام مشتری (اختیاری)</summary><label className="sr-only" htmlFor={`${prefix}-name`}>نام مشتری</label><input id={`${prefix}-name`} maxLength={80} value={customerName} onChange={event => { setCustomerName(event.target.value); setAttempt(null); }} /></details>
      </fieldset>
      <div className="cart-total"><span>جمع سفارش</span><strong>{money(total, currency)}</strong></div>
      <p className="muted small">{offline
        ? (canCaptureOffline ? "پس از دریافت وجه نقد، مبلغ را روی دستگاه ثبت کنید. ارسال به آشپزخانه پس از همگام‌سازی انجام می‌شود." : "برای ثبت نقدی آفلاین، فهرست معتبر صندوق و دسترسی دریافت لازم است.")
        : "دریافت وجه پس از ثبت سفارش، از بخش صورتحساب انجام می‌شود."}</p>
      <Button type="submit" className="button-full button-tall" busy={busy} disabled={!cart.length || !session.permissions.pos || (offline && !canCaptureOffline)}>
        <Check aria-hidden="true" size={19} />{offline ? "وجه نقد را دریافت کردم" : uncertain ? "بررسی نتیجه و تلاش دوباره" : "ثبت و ارسال به آشپزخانه"}
      </Button>
    </form>;
  }
  return <section hidden={hidden} className={"workflow-composer" + (quantity ? " has-cart" : "")} aria-label="سفارش جدید">
    {error && !open ? <Alert>{error}</Alert> : null}
    {!session.permissions.pos ? <Alert>مجوز ثبت سفارش برای حساب شما فعال نیست. با مدیر رستوران تماس بگیرید.</Alert> : <>
      <div className="work-compose-layout"><div className="work-compose-menu">
        <div className={"work-table-picker" + (locked ? " is-locked" : "")}>
          <Table2 aria-hidden="true" size={23} /><span className="work-table-label">{selectedTable ? tableTitle(selectedTable) : session.role === "STAFF" ? "انتخاب میز" : "سفارش حضوری"}</span>
          <span className="work-table-change">تغییر میز<ChevronLeft aria-hidden="true" size={19} /></span>
          <select id="composer-table" aria-label="میز مشتری" disabled={locked} value={tableId} onChange={event => { setTableId(event.target.value); setAttempt(null); }}>
            <option value="">{session.role === "STAFF" ? "انتخاب میز" : "سفارش حضوری بدون میز"}</option>
            {tables.filter(table => table.status === "ACTIVE").map(table => <option value={table.id} key={table.id}>{tableTitle(table)}</option>)}
          </select>
        </div>
        <div className="work-menu-toolbar"><div className="search-field work-menu-search"><Search aria-hidden="true" size={20} /><label className="sr-only" htmlFor="menu-search">جست‌وجوی غذا و نوشیدنی</label><input id="menu-search" type="search" placeholder="جست‌وجوی غذا و نوشیدنی" value={search} onChange={event => setSearch(event.target.value)} onKeyDown={event => { if (event.key === "Escape") setSearch(""); }} />
          {search ? <button type="button" className="icon-button work-search-clear" aria-label="پاک کردن جست‌وجوی منو" onClick={() => setSearch("")}><X aria-hidden="true" size={18} /></button> : null}</div>
          <div className="work-menu-categories" role="group" aria-label="دسته‌بندی منو"><button type="button" className={"work-menu-category " + (category === "all" ? "is-selected" : "")} onClick={() => setCategory("all")} aria-pressed={category === "all"}>همه</button>{catalog.categories.filter(value => value.isActive).map(value => <button key={value.id} type="button" className={"work-menu-category " + (category === value.id ? "is-selected" : "")} onClick={() => setCategory(value.id)} aria-pressed={category === value.id}>{value.name}</button>)}</div>
        </div>
        {visibleItems.length ? <div className="work-menu-list" aria-label="فهرست غذا و نوشیدنی">{visibleItems.map(item => {
          const selected = itemQuantity(cart, item.id), simpleKey = simpleLineKey(cart, item.id);
          const atLimit = !!simpleKey && selected >= 99 && !item.modifierGroups.length;
          return <article className={"work-menu-row" + (!item.isOrderable ? " is-unavailable" : "")} key={item.id} aria-label={item.name}>
            <div className="work-menu-photo">{item.imageUrl ? <img loading="lazy" width={70} height={70} src={new URL(item.imageUrl, server).href} alt="" /> : <Utensils aria-hidden="true" size={27} />}</div>
            <div className="work-menu-info"><h2 title={item.description || undefined}>{item.name}</h2><p>{money(item.priceInCents, currency)}</p>{!item.isOrderable ? <p className="work-menu-unavailable">ناموجود</p> : item.modifierGroups.length ? <span className="sr-only">دارای انتخاب‌های غذا</span> : null}</div>
            <div className="work-menu-actions">
              <button type="button" className="work-quantity-button is-add" aria-label={(selected ? "افزایش " : "افزودن ") + item.name} disabled={!item.isOrderable || locked || atLimit} onClick={() => item.modifierGroups.length ? setChoice({ itemId: item.id }) : add(item)}><Plus aria-hidden="true" size={21} /></button>
              {selected ? <><output aria-label={"تعداد " + item.name}>{number(selected)}</output><button type="button" className="work-quantity-button" aria-label={(simpleKey ? "کاهش " : "ویرایش تعداد ") + item.name} disabled={locked} onClick={() => simpleKey ? changeQuantity(simpleKey, -1) : setOpen(true)}><Minus aria-hidden="true" size={21} /></button></> : null}
            </div>
          </article>;
        })}</div> : null}
        {!visible.length ? <Empty title="آیتمی پیدا نشد" icon={<Utensils size={32} aria-hidden="true" />}>جست‌وجو یا دسته‌بندی را تغییر دهید.</Empty> : null}
      </div><aside className="work-desktop-cart"><div className="card"><div className="section-heading"><h2>سفارش جاری</h2><ShoppingBag aria-hidden="true" size={22} /></div>{cart.length ? cartContent("desktop") : <Empty title="سبد هنوز خالی است">آیتم‌های سفارش را از منو اضافه کنید.</Empty>}</div></aside></div>
      {quantity > 0 ? <div className="work-cart-dock"><button type="button" onClick={() => setOpen(true)} aria-label={"مشاهده سفارش، " + number(quantity) + " قلم، " + money(total, currency)}><span className="work-cart-summary"><strong>{money(total, currency)}</strong><small>{number(quantity)} قلم</small></span><span className="work-cart-link">مشاهده سفارش<ChevronLeft aria-hidden="true" size={21} /></span></button></div> : null}
      {open ? <Modal title={`مرور سفارش · ${number(quantity)} آیتم`} onClose={() => setOpen(false)} locked={busy}>{cartContent("mobile")}</Modal> : null}
      {choiceItem ? <ModifierPicker item={choiceItem} initial={choice?.line?.selections} currency={currency} onClose={() => setChoice(null)} onConfirm={selections => add(choiceItem, selections, choice?.line?.key)} /> : null}
    </>}
  </section>;
}
