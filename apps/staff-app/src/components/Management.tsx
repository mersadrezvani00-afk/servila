import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Eye, EyeOff, Pencil, Plus, Search, Table2, Users, Utensils } from "lucide-react";
import type { Catalog, MenuItem, Permission, Session, StaffMember, Table } from "../types";
import { api } from "../lib/api";
import { money, number, numericInput } from "../lib/format";
import { Alert, Button, Empty, Modal, PageHeading } from "./ui";

type Common = { session: Session; server: string; onSuccess(message: string): void };
function priceValue(input: string, currency: string) {
  const normalized = numericInput(input).replace("٫", ".");
  if (!(currency === "USD" ? /^\d+(?:\.\d{1,2})?$/ : /^\d+$/).test(normalized)) throw new Error("مبلغ معتبر وارد کنید.");
  const value = Math.round(Number(normalized) * (currency === "USD" ? 100 : 1));
  if (value <= 0 || value > 100_000_000) throw new Error("مبلغ باید بیشتر از صفر و در محدوده مجاز باشد.");
  return value;
}

function MenuEditor({ item, catalog, onClose, session, server, onSuccess }: Common & { item: MenuItem | null; catalog: Catalog; onClose(): void }) {
  const [name, setName] = useState(item?.name || ""), [description, setDescription] = useState(item?.description || "");
  const currency = catalog.restaurant.currency;
  const [price, setPrice] = useState(item ? String(currency === "USD" ? item.priceInCents / 100 : item.priceInCents) : "");
  const [category, setCategory] = useState(catalog.categories.find(value => value.isActive)?.id || "");
  const [available, setAvailable] = useState(item?.isAvailable ?? true), [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault(); setError(""); setBusy(true);
    try {
      const result = await api<{ message: string }>(server, item ? `menu/${item.id}` : "menu", session, item ? "PATCH" : "POST", {
        name, description, priceInCents: priceValue(price, currency), isAvailable: available,
        ...(item ? { version: item.updatedAt } : { categoryId: category }),
      });
      onSuccess(result.message); onClose();
    } catch (error) { setError((error as Error).message); } finally { setBusy(false); }
  }
  return <Modal title={item ? "ویرایش آیتم منو" : "آیتم تازه"} onClose={onClose} locked={busy}><form className="form-stack" onSubmit={submit}>{error ? <Alert>{error}</Alert> : null}<fieldset disabled={busy} className="form-stack">
    <label htmlFor="item-name">نام آیتم<input id="item-name" value={name} maxLength={120} required onChange={event => setName(event.target.value)} /></label>
    {!item ? <label htmlFor="item-category">دسته‌بندی<select id="item-category" value={category} required onChange={event => setCategory(event.target.value)}><option value="">انتخاب دسته‌بندی</option>{catalog.categories.filter(category => category.isActive).map(category => <option value={category.id} key={category.id}>{category.name}</option>)}</select></label> : null}
    <label htmlFor="item-price">قیمت ({currency === "USD" ? "دلار" : currency === "IRR" ? "ریال" : "تومان"})<input id="item-price" value={price} inputMode="decimal" dir="ltr" required onChange={event => setPrice(event.target.value)} /></label>
    <label htmlFor="item-description">توضیحات<textarea id="item-description" maxLength={1000} value={description} onChange={event => setDescription(event.target.value)} /></label>
    <label className="check-label"><input type="checkbox" checked={available} onChange={event => setAvailable(event.target.checked)} />آیتم برای سفارش موجود باشد.</label>
    {item?.modifierGroups.length ? <p className="muted small">سایز و افزودنی‌های فعلی این آیتم حفظ می‌شوند.</p> : null}
  </fieldset><Button type="submit" className="button-full" busy={busy}>ذخیره آیتم</Button></form></Modal>;
}

export function MenuPanel({ catalog, session, server, onSuccess }: Common & { catalog: Catalog }) {
  const [search, setSearch] = useState(""), [editing, setEditing] = useState<MenuItem | null | undefined>(undefined);
  const [newCategory, setNewCategory] = useState(false), [categoryName, setCategoryName] = useState("");
  const [busy, setBusy] = useState<string | null>(null), [error, setError] = useState("");
  async function toggle(item: MenuItem) {
    setBusy(item.id); setError("");
    try { const result = await api<{ message: string }>(server, `menu/${item.id}`, session, "PATCH", { name: item.name, description: item.description || "", priceInCents: item.priceInCents, isAvailable: !item.isAvailable, version: item.updatedAt }); onSuccess(result.message); }
    catch (error) { setError((error as Error).message); } finally { setBusy(null); }
  }
  async function addCategory(event: FormEvent) {
    event.preventDefault(); setBusy("category"); setError("");
    try { const result = await api<{ message: string }>(server, "categories", session, "POST", { name: categoryName }); onSuccess(result.message); setNewCategory(false); setCategoryName(""); }
    catch (error) { setError((error as Error).message); } finally { setBusy(null); }
  }
  const categories = catalog.categories.map(category => ({ ...category, menuItems: category.menuItems.filter(item => item.name.includes(search.trim())) })).filter(category => category.menuItems.length);
  return <section className="page-stack"><PageHeading eyebrow="منو، همیشه به‌روز" title="مدیریت منو" action={<Button onClick={() => setEditing(null)}><Plus aria-hidden="true" size={18} />آیتم تازه</Button>}>قیمت و موجودبودن آیتم‌ها را مدیریت کنید.</PageHeading>
    {error ? <Alert>{error}</Alert> : null}<div className="management-toolbar"><div className="search-field"><Search aria-hidden="true" size={20} /><label className="sr-only" htmlFor="manage-menu-search">جست‌وجوی منو</label><input id="manage-menu-search" type="search" placeholder="جست‌وجوی آیتم…" value={search} onChange={event => setSearch(event.target.value)} /></div><Button tone="secondary" onClick={() => { setError(""); setNewCategory(true); }}>دسته‌بندی تازه</Button></div>
    {categories.map(category => <section className="page-stack" key={category.id}><div className="section-heading"><h2>{category.name}</h2><span className="muted small">{number(category.menuItems.length)} آیتم</span></div><div className="management-list">{category.menuItems.map(item => <article className="management-row" key={item.id}><div className="management-avatar">{item.imageUrl ? <img loading="lazy" alt="" src={new URL(item.imageUrl, server).href} /> : <Utensils aria-hidden="true" size={24} />}</div><div className="management-row-title"><h3>{item.name}</h3><p>{money(item.priceInCents, catalog.restaurant.currency)}</p><span className={`availability-label ${item.isAvailable ? "text-success" : "text-muted"}`}>{item.isAvailable ? "موجود" : "ناموجود"}</span></div><div className="management-row-actions"><Button tone="quiet" busy={busy === item.id} onClick={() => toggle(item)} aria-label={`${item.isAvailable ? "ناموجود کردن" : "موجود کردن"} ${item.name}`}>{item.isAvailable ? <Eye aria-hidden="true" size={19} /> : <EyeOff aria-hidden="true" size={19} />}</Button><Button tone="secondary" onClick={() => setEditing(item)} aria-label={`ویرایش ${item.name}`}><Pencil aria-hidden="true" size={18} /><span className="desktop-label">ویرایش</span></Button></div></article>)}</div></section>)}
    {!categories.length ? <Empty title="آیتمی پیدا نشد" icon={<Utensils aria-hidden="true" size={34} />}>آیتم تازه اضافه کنید یا جست‌وجو را تغییر دهید.</Empty> : null}
    {editing !== undefined ? <MenuEditor item={editing} catalog={catalog} session={session} server={server} onSuccess={onSuccess} onClose={() => setEditing(undefined)} /> : null}
    {newCategory ? <Modal title="دسته‌بندی تازه" onClose={() => setNewCategory(false)} locked={!!busy}><form className="form-stack" onSubmit={addCategory}>{error ? <Alert>{error}</Alert> : null}<label htmlFor="category-name">نام دسته‌بندی<input id="category-name" autoFocus value={categoryName} maxLength={100} required disabled={!!busy} onChange={event => setCategoryName(event.target.value)} /></label><Button type="submit" busy={busy === "category"}>ساخت دسته‌بندی</Button></form></Modal> : null}
  </section>;
}

const permissionLabels: Record<Permission, string> = { pos: "ثبت سفارش", payments: "دریافت وجه", discounts: "تخفیف مشتری", cancelOrders: "لغو سفارش", editOrders: "اصلاح سفارش و میز", refunds: "برگشت وجه", shifts: "شیفت صندوق", reports: "گزارش‌ها", exports: "خروجی فایل", exportCustomerContact: "خروجی اطلاعات تماس مشتری", menu: "مدیریت منو", tables: "مدیریت میزها", delivery: "مدیریت ارسال" };
function StaffEditor({ member, session, server, onSuccess, onClose }: Common & { member: StaffMember | null; onClose(): void }) {
  const [name, setName] = useState(""), [email, setEmail] = useState(""), [password, setPassword] = useState("");
  const [permissions, setPermissions] = useState(member?.permissions), [active, setActive] = useState(member?.isActive ?? true);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault(); setError(""); setBusy(true);
    try { const result = await api<{ message: string }>(server, member ? `staff/${member.id}` : "staff", session, member ? "PATCH" : "POST", member ? { permissions, isActive: active, version: member.updatedAt } : { name, email, password }); onSuccess(result.message); onClose(); }
    catch (error) { setError((error as Error).message); } finally { setBusy(false); }
  }
  return <Modal title={member ? `دسترسی ${member.user.name || "کارمند"}` : "حساب گارسون تازه"} onClose={onClose} locked={busy}><form className="form-stack" onSubmit={submit}>{error ? <Alert>{error}</Alert> : null}<fieldset className="form-stack" disabled={busy}>
    {member ? <><p className="muted"><bdi>{member.user.email}</bdi></p><label className="check-label"><input type="checkbox" checked={active} onChange={event => setActive(event.target.checked)} />حساب در این رستوران فعال باشد.</label><fieldset className="permissions-grid"><legend>مجوزها</legend>{Object.entries(permissionLabels).map(([key, label]) => {
      const permission = key as Permission, blocked = member.role === "KITCHEN_STAFF" && !["pos", "cancelOrders", "exports"].includes(permission);
      return <label className="check-label permission-option" key={key}><input type="checkbox" disabled={blocked} checked={!blocked && !!permissions?.[permission]} onChange={event => setPermissions(current => ({ ...current!, [permission]: event.target.checked }))} />{label}</label>;
    })}</fieldset></> : <><label htmlFor="staff-name">نام گارسون<input id="staff-name" minLength={2} maxLength={80} required value={name} onChange={event => setName(event.target.value)} /></label><label htmlFor="staff-email">ایمیل ورود<input id="staff-email" type="email" dir="ltr" autoComplete="off" required value={email} onChange={event => setEmail(event.target.value)} /></label><label htmlFor="staff-password">رمز اولیه (حداقل ۱۲ کاراکتر)<input id="staff-password" type="password" dir="ltr" autoComplete="new-password" minLength={12} maxLength={128} required value={password} onChange={event => setPassword(event.target.value)} /></label><Alert kind="info">حساب جدید به محیط گارسون و ثبت سفارش دسترسی دارد. مجوزهای دیگر را بعد از ساخت می‌توانید فعال کنید.</Alert></>}
  </fieldset><Button type="submit" className="button-full" busy={busy}>{member ? "ذخیره دسترسی‌ها" : "ساخت حساب گارسون"}</Button></form></Modal>;
}

export function StaffPanel({ session, server, onSuccess }: Common) {
  const [staff, setStaff] = useState<StaffMember[]>([]), [loading, setLoading] = useState(true), [error, setError] = useState("");
  const [editing, setEditing] = useState<StaffMember | null | undefined>(undefined);
  const load = useCallback(async () => {
    setError(""); setLoading(true);
    try { setStaff((await api<{ staff: StaffMember[] }>(server, "staff", session)).staff); }
    catch (error) { setError((error as Error).message); } finally { setLoading(false); }
  }, [server, session.accessToken]);
  useEffect(() => { void load(); }, [load]);
  return <section className="page-stack"><PageHeading eyebrow="آدم‌های پشت هر سفارش" title="کارکنان و دسترسی‌ها" action={<Button onClick={() => setEditing(null)}><Plus aria-hidden="true" size={18} />گارسون تازه</Button>}>حساب کارکنان و امکانات هر حساب را مدیریت کنید.</PageHeading>{error ? <Alert>{error}<Button tone="quiet" onClick={() => void load()}>تلاش دوباره</Button></Alert> : null}{loading ? <p className="loading-inline" role="status">در حال دریافت کارکنان…</p> : null}<div className="management-list">{staff.map(member => <article className="management-row" key={member.id}><span className="management-avatar"><Users aria-hidden="true" size={24} /></span><div className="management-row-title"><h3>{member.user.name || "کارمند"}</h3><p><bdi>{member.user.email}</bdi></p><span className="muted small">{member.role === "RESTAURANT_OWNER" ? "مدیر رستوران" : member.role === "KITCHEN_STAFF" ? "آشپزخانه" : "گارسون / کارمند"} · {member.isActive && member.user.isActive ? "فعال" : "غیرفعال"}</span></div>{member.role !== "RESTAURANT_OWNER" ? <Button tone="secondary" onClick={() => setEditing(member)}>دسترسی‌ها</Button> : <span className="status-badge status-ready">مدیر</span>}</article>)}</div>{!loading && !staff.length ? <Empty title="هنوز کارمندی اضافه نشده" /> : null}{editing !== undefined ? <StaffEditor member={editing} session={session} server={server} onClose={() => setEditing(undefined)} onSuccess={message => { onSuccess(message); void load(); }} /> : null}</section>;
}

function TableEditor({ table, session, server, onSuccess, onClose }: Common & { table: Table | null; onClose(): void }) {
  const [name, setName] = useState(table?.name || ""), [code, setCode] = useState(table?.code || ""), [capacity, setCapacity] = useState(table?.capacity ? String(table.capacity) : "");
  const [active, setActive] = useState(table?.status !== "DISABLED"), [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault(); setError(""); setBusy(true);
    try { const result = await api<{ message: string }>(server, table ? `tables/${table.id}` : "tables", session, table ? "PATCH" : "POST", { name, code, capacity: capacity ? Number(numericInput(capacity)) : null, status: active ? "ACTIVE" : "DISABLED", ...(table ? { version: table.updatedAt } : {}) }); onSuccess(result.message); onClose(); }
    catch (error) { setError((error as Error).message); } finally { setBusy(false); }
  }
  return <Modal title={table ? "ویرایش میز" : "میز تازه"} onClose={onClose} locked={busy}><form className="form-stack" onSubmit={submit}>{error ? <Alert>{error}</Alert> : null}<fieldset className="form-stack" disabled={busy}><label htmlFor="table-name">نام میز<input id="table-name" value={name} maxLength={80} required onChange={event => setName(event.target.value)} /></label><label htmlFor="table-code">کد میز<input id="table-code" value={code} maxLength={40} required onChange={event => setCode(event.target.value)} /></label><label htmlFor="table-capacity">ظرفیت (اختیاری)<input id="table-capacity" value={capacity} inputMode="numeric" onChange={event => setCapacity(event.target.value)} /></label><label className="check-label"><input type="checkbox" checked={active} onChange={event => setActive(event.target.checked)} />میز برای سفارش فعال باشد.</label></fieldset><Button type="submit" busy={busy}>ذخیره میز</Button></form></Modal>;
}

export function TablesPanel({ tables, session, server, onSuccess }: Common & { tables: Table[] }) {
  const [editing, setEditing] = useState<Table | null | undefined>(undefined);
  return <section className="page-stack"><PageHeading eyebrow="چیدمان سالن" title="مدیریت میزها" action={<Button onClick={() => setEditing(null)}><Plus aria-hidden="true" size={18} />میز تازه</Button>}>نام، ظرفیت و فعال‌بودن میزها را تنظیم کنید.</PageHeading><div className="management-list">{tables.map(table => <article className="management-row" key={table.id}><span className="management-avatar"><Table2 aria-hidden="true" size={24} /></span><div className="management-row-title"><h3>{table.name}</h3><p>{table.code}{table.capacity ? ` · ${number(table.capacity)} نفر` : ""}</p><span className="muted small">{table.status === "ACTIVE" ? "فعال" : "غیرفعال"} · {number(table.activeOrderCount)} سفارش در جریان</span></div><Button tone="secondary" onClick={() => setEditing(table)} aria-label={`ویرایش ${table.name}`}><Pencil aria-hidden="true" size={18} /></Button></article>)}</div>{!tables.length ? <Empty title="میز اول را اضافه کنید" /> : null}{editing !== undefined ? <TableEditor table={editing} session={session} server={server} onSuccess={onSuccess} onClose={() => setEditing(undefined)} /> : null}</section>;
}
