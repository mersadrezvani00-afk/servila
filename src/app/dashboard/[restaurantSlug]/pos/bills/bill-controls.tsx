"use client";
import { useState } from "react";
import { ActionForm } from "@/components/ui/action-form";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { ItemModifierDialog } from "@/components/menu/item-modifier-dialog";
import { modifierLineKey, type ModifierCartEntry, type ModifierCartLine, type ModifierGroup } from "@/lib/menu-modifiers";
import { formatMoneyFromMinorUnits } from "@/lib/localization";
import { parseShiftMoney } from "@/lib/pos-shifts";
import { managePosBill } from "./actions";

type Props = { slug: string; orderId: string; version: string; total: number; currency: string; lines: { id: string; name: string; quantity: number; cart: ModifierCartEntry | null }[] };
const selectClass = "min-h-11 w-full rounded-lg border bg-background px-3 text-sm";
export function BillSplitForm(props: Props) {
  const [mode, setMode] = useState("amount"), [count, setCount] = useState(2), [amounts, setAmounts] = useState<string[]>([]), [assignments, setAssignments] = useState<Record<string, number>>({});
  const parts = Array.from({ length: count }, (_, index) => mode === "amount" ? ({ label: `سهم ${index + 1}`, amountInCents: parseShiftMoney(amounts[index] ?? "", props.currency) ?? 0 }) : ({ label: `سهم ${index + 1}`, items: props.lines.filter(line => (assignments[line.id] ?? 0) === index).map(line => ({ id: line.id, quantity: line.quantity })) }));
  return <ActionForm action={managePosBill} className="space-y-3"><Common {...props} operation="split" /><input type="hidden" name="parts" value={JSON.stringify(parts)} />
    <div className="grid gap-3 sm:grid-cols-2"><Label>روش تقسیم<select aria-label="روش تقسیم" className={selectClass} value={mode} onChange={event => setMode(event.target.value)}><option value="amount">بر اساس مبلغ</option><option value="items">بر اساس ردیف‌های سفارش</option></select></Label><Label>تعداد سهم<Input className="min-h-11" type="number" min={2} max={20} value={count} onChange={event => setCount(Math.min(20, Math.max(2, Number(event.target.value) || 2)))} /></Label></div>
    {mode === "amount" ? <div className="grid gap-3 sm:grid-cols-2">{parts.map((part, index) => <Label key={index}>مبلغ {part.label}<Input className="min-h-11" inputMode="decimal" value={amounts[index] ?? ""} onChange={event => setAmounts(Array.from({ length: count }, (_, i) => i === index ? event.target.value : amounts[i] ?? ""))} required /></Label>)}</div> : props.lines.map(line => <Label className="flex flex-wrap items-center gap-3 rounded-lg border p-3" key={line.id}><span className="min-w-32 flex-1">{line.quantity.toLocaleString("fa-IR")} × {line.name}</span><select className={`${selectClass} sm:w-40`} aria-label={`سهم ${line.name}`} value={assignments[line.id] ?? 0} onChange={event => setAssignments({ ...assignments, [line.id]: Number(event.target.value) })}>{parts.map((part, index) => <option key={index} value={index}>{part.label}</option>)}</select></Label>)}
    <p className="text-xs leading-6 text-muted-foreground">تقسیم آیتمی، هزینه‌ها و تخفیف را به نسبت مبلغ ردیف‌ها تخصیص می‌دهد و اختلاف گرد کردن به آخرین سهم می‌رود. جمع سهم‌ها دقیقاً برابر فاکتور خواهد بود. برای تقسیم یک ردیف میان چند نفر از تقسیم مبلغی استفاده کنید.</p><Button className="min-h-11" type="submit">ثبت تقسیم صورتحساب</Button>
  </ActionForm>;
}
type CatalogItem = { id: string; name: string; priceInCents: number; imageUrl: string | null; modifierGroups: ModifierGroup[] };
export function BillEditForm({ catalog, ...props }: Props & { catalog: CatalogItem[] }) {
  const [lines, setLines] = useState(props.lines.filter(line => line.cart).map(line => ({ name: line.name, ...line.cart! }))), [item, setItem] = useState<CatalogItem | null>(null);
  const money = (value: number) => formatMoneyFromMinorUnits(value, { currency: props.currency });
  function add(line: ModifierCartLine) { setLines(current => { const found = current.find(item => modifierLineKey(item.id, item.selections) === modifierLineKey(line.id, line.selections)); return found ? current.map(item => item === found ? { ...item, quantity: Math.min(99, item.quantity + 1) } : item) : [...current, { id: line.id, selections: line.selections, quantity: 1, name: line.name }]; }); setItem(null); }
  return <><ActionForm action={managePosBill} className="space-y-3"><Common {...props} operation="edit" /><input type="hidden" name="version" value={props.version} /><input type="hidden" name="cart" value={JSON.stringify(lines.map(({ id, quantity, selections }) => ({ id, quantity, selections })))} />
    {lines.map((line, index) => <div className="flex flex-wrap items-center gap-2 rounded-lg border p-3" key={modifierLineKey(line.id, line.selections)}><span className="min-w-32 flex-1">{line.name}</span><Label>تعداد<Input className="min-h-11 w-24" type="number" min={1} max={99} value={line.quantity} onChange={event => setLines(lines.map((line, i) => i === index ? { ...line, quantity: Math.min(99, Math.max(1, Number(event.target.value) || 1)) } : line))} /></Label><Button className="min-h-11" type="button" variant="outline" onClick={() => setLines(lines.filter((_, i) => i !== index))}>حذف ردیف</Button></div>)}
    <Label>افزودن آیتم<select className={selectClass} value="" onChange={event => setItem(catalog.find(item => item.id === event.target.value) ?? null)}><option value="">انتخاب از منوی فعلی</option>{catalog.map(item => <option key={item.id} value={item.id}>{item.name} — {money(item.priceInCents)}</option>)}</select></Label><Reason /><p className="text-xs text-muted-foreground">تمام ردیف‌ها با قیمت فعلی محاسبه می‌شوند؛ قیمت قبلی تضمین نمی‌شود. اصلاح فقط پیش از آماده‌سازی و دریافت وجه ممکن است.</p><Button className="min-h-11" disabled={!lines.length} type="submit">تأیید اصلاح با قیمت امروز</Button>
  </ActionForm>{item ? <ItemModifierDialog item={item} onClose={() => setItem(null)} formatMoney={money} onConfirm={add} /> : null}</>;
}
export function Common({ slug, orderId, operation }: { slug: string; orderId: string; operation: string }) { return <><input type="hidden" name="restaurantSlug" value={slug} /><input type="hidden" name="orderId" value={orderId} /><input type="hidden" name="operation" value={operation} /></>; }
export function Reason() { return <Label className="block">دلیل عملیات<Input className="mt-2 min-h-11" name="reason" minLength={3} maxLength={200} required /></Label>; }
