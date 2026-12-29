import { randomUUID } from "node:crypto";
import Link from "next/link";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { accountRoles, accountingRange, monthKey, ownedAccountingBranches, type AccountRole } from "@/lib/branch-accounting";
import { formatOrderMoney } from "@/lib/localization";
import { prisma } from "@/lib/prisma";
import { localClock } from "@/lib/restaurant-operation-options";
import { requireRestaurantOwner } from "@/lib/tenant";
import { editAccountingBook, matchBankStatement, saveAccountingJournal, updateAccountingMonth } from "./actions";

const roles = Object.keys(accountRoles) as AccountRole[];
const fieldClass = "min-h-11 rounded-lg border bg-background px-3";
export default async function AccountingPage({ params, searchParams }: { params: Promise<{ restaurantSlug: string }>; searchParams: Promise<{ month?: string; branch?: string; page?: string }> }) {
  const [{ restaurantSlug }, query] = await Promise.all([params, searchParams]);
  const { restaurant, user } = await requireRestaurantOwner(restaurantSlug);
  const [book, branches] = await Promise.all([prisma.accountingBook.findUnique({ where: { ownerId: user.id } }), ownedAccountingBranches(user.id)]);
  const current = branches.find(branch => branch.id === restaurant.id);
  const currency = book?.currency ?? current?.currency;
  const eligible = branches.filter(branch => branch.currency === currency && (!branch.accountingBranch || branch.accountingBranch.bookId === book?.id));
  const scope = branches.filter(branch => branch.accountingBranch?.bookId === book?.id && branch.accountingBranch);
  const account = (book?.accounts ?? {}) as Partial<Record<AccountRole, { code: string; label: string }>>;
  const today = localClock(new Date(), book?.timezone ?? current?.timezone ?? "UTC").date;
  const selected = monthKey.safeParse(query.month).data ?? today.slice(0, 7);
  const range = accountingRange(selected, book?.timezone ?? current?.timezone ?? "UTC");
  const branch = scope.find(entry => entry.id === query.branch);
  const page = Math.min(1000, Math.max(1, Math.floor(Number(query.page)) || 1));
  const scopedIds = branch ? [branch.id] : scope.map(entry => entry.id);
  const report = book ? await (async () => {
    const where = { bookId: book.id, restaurantId: { in: scopedIds }, dateKey: { gte: range.first, lte: range.last } };
    const [entries, debits, credits, period, matches] = await Promise.all([
      prisma.accountingJournal.findMany({ where, orderBy: [{ dateKey: "desc" }, { id: "desc" }], take: 26, skip: (page - 1) * 25 }),
      prisma.accountingJournal.groupBy({ by: ["debit"], where, _sum: { amount: true } }),
      prisma.accountingJournal.groupBy({ by: ["credit"], where, _sum: { amount: true } }),
      prisma.accountingPeriod.findUnique({ where: { bookId_month: { bookId: book.id, month: selected } } }),
      prisma.accountingReconciliation.findMany({ where: { bookId: book.id, restaurantId: { in: scopedIds }, month: selected }, take: 25, orderBy: { createdAt: "desc" } }),
    ]);
    return { entries, debits, credits, period, matches };
  })() : null;
  const money = (amount: bigint) => formatOrderMoney(Number(amount), { currency });
  const name = (role: string) => account[role as AccountRole]?.label ?? accountRoles[role as AccountRole] ?? role;
  const base = `/dashboard/${restaurant.slug}/accounting`;
  const href = (p: number) => `${base}?month=${selected}&branch=${branch?.id ?? ""}&page=${p}`;
  const aliases = new Map(branches.map(entry => [entry.id, entry]));
  const branchPicker = <select className={fieldClass} name="restaurantId" required defaultValue={branch?.id ?? ""}>
    <option value="">انتخاب شعبه</option>{scope.map(entry => <option value={entry.id} key={entry.id}>{entry.name}</option>)}
  </select>;
  return <div className="space-y-6">
    <h1 className="text-2xl font-bold">دفتر حسابداری شعب</h1>
    <details open={!book} className="space-y-3 rounded-xl border bg-card p-4">
      <summary className="min-h-11 cursor-pointer font-semibold">شعبه‌ها و نگاشت حساب‌های دفتر</summary>
      <ActionForm action={editAccountingBook.bind(null, restaurant.slug)} className="space-y-4">
        <label className="grid max-w-md gap-1 text-sm">نام دفتر<Input required name="name" defaultValue={book?.name ?? restaurant.name} maxLength={100} /></label>
        <p className="text-sm text-muted-foreground">واحد پول دفتر {currency} است. شعبه‌های با واحد پول متفاوت در این دفتر جمع نمی‌شوند.</p>
        <fieldset className="flex flex-wrap gap-3"><legend className="mb-2 text-sm font-medium">شعبه‌ها</legend>
          {eligible.map(entry => <label className="flex items-center gap-2 text-sm" key={entry.id}>
            <input type="checkbox" name="branch" value={entry.id} defaultChecked={book ? entry.accountingBranch?.bookId === book.id : entry.id === restaurant.id} />{entry.name}
          </label>)}
        </fieldset>
        <div className="grid gap-2 sm:grid-cols-2">
          {roles.map((role, index) => <div key={role} className="grid grid-cols-[6rem_1fr] gap-2 rounded-lg border p-2">
            <label className="grid gap-1 text-xs">کد {accountRoles[role]}<Input required name={`code-${role}`} defaultValue={account[role]?.code ?? String((index + 1) * 100)} maxLength={20} /></label>
            <label className="grid gap-1 text-xs">نام حساب<Input required name={`label-${role}`} defaultValue={account[role]?.label ?? accountRoles[role]} maxLength={100} /></label>
          </div>)}
        </div>
        <Button type="submit">ذخیرهٔ ساختار دفتر</Button>
      </ActionForm>
    </details>
    {book && report ? <>
      <form className="flex flex-wrap items-end gap-3">
        <p className="text-sm text-muted-foreground">بازهٔ دفتر از {range.first} تا {range.last} به وقت {book.timezone} است. گزارش فروش از ماه شمسی استفاده می‌کند.</p>
        <label className="grid gap-1 text-sm">ماه میلادی دفتر<Input type="month" name="month" required defaultValue={selected} className="min-h-11" /></label>
        <label className="grid gap-1 text-sm">شعبه<select name="branch" className={fieldClass} defaultValue={branch?.id ?? ""}>
          <option value="">همهٔ شعبه‌ها</option>{scope.map(entry => <option value={entry.id} key={entry.id}>{entry.name}</option>)}
        </select></label>
        <Button type="submit" className="min-h-11">نمایش دفتر</Button>
        <a className="p-2 text-sm text-primary underline" href={base+"/export?month="+selected+"&branch="+(branch?.id??"")}>خروجی CSV اسناد</a>
        <a className="p-2 text-sm text-primary underline" href={base+"/export?scope=tax&month="+selected+"&branch="+(branch?.id??"")}>خروجی فروش، برگشت و مالیات</a>
        <p className="text-xs leading-6 text-muted-foreground">برای بازبینی حسابدار، ابتدا اسناد دوره را تولید کنید. فایل از مبالغ ثبت‌شدهٔ دفتر تهیه می‌شود و به سامانهٔ مؤدیان ارسال نمی‌شود.</p>
      </form>
      <section className="space-y-3 rounded-xl border bg-card p-4">
        <h2 className="font-bold">{report.period ? "دوره بسته است" : "دوره باز است"}</h2>
        {!report.period ? <>
          <ActionForm action={updateAccountingMonth.bind(null, restaurant.slug)} className="space-y-3">
            <input type="hidden" name="month" value={selected} /><input type="hidden" name="operation" value="import" />
            <Button type="submit">ثبت رویدادهای موجود همهٔ شعبه‌ها</Button>
          </ActionForm>
          <details>
            <summary className="min-h-11 cursor-pointer text-sm">بستن دوره</summary>
            <ActionForm action={updateAccountingMonth.bind(null, restaurant.slug)} className="space-y-2">
              <input type="hidden" name="month" value={selected} /><input type="hidden" name="operation" value="close" />
              <label className="flex gap-2 text-sm"><input type="checkbox" name="confirmed" required />ثبت رویدادهای موجود و بستن این ماه را تأیید می‌کنم.</label>
              <Button type="submit" variant="destructive">ثبت نهایی و بستن دوره</Button>
            </ActionForm>
          </details>
        </> : <p className="text-sm text-muted-foreground">سند معکوس را در یک دورهٔ باز ثبت کنید.</p>}
      </section>
      <section className="space-y-3">
        <h2 className="font-bold">تراز گردش حساب‌ها</h2>
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm"><thead><tr>{["حساب", "بدهکار", "بستانکار"].map(label => <th className="p-2 text-start" key={label}>{label}</th>)}</tr></thead>
            <tbody>{roles.map(role => <tr key={role} className="border-t">
              <th scope="row" className="p-2 text-start">{account[role]?.code} · {name(role)}</th>
              <td className="p-2">{money(report.debits.find(row => row.debit === role)?._sum.amount ?? BigInt(0))}</td>
              <td className="p-2">{money(report.credits.find(row => row.credit === role)?._sum.amount ?? BigInt(0))}</td>
            </tr>)}</tbody></table>
        </div>
      </section>
      {!report.period ? <details className="space-y-3 rounded-xl border bg-card p-4">
        <summary className="min-h-11 cursor-pointer font-semibold">سند خرید، هزینه یا گردش دستی</summary>
        <ActionForm action={saveAccountingJournal.bind(null, restaurant.slug)} className="space-y-3">
          <input type="hidden" name="requestId" value={randomUUID()} />
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="grid gap-1 text-sm">شعبه{branchPicker}</label>
            <label className="grid gap-1 text-sm">تاریخ<Input name="dateKey" type="date" min={range.first} max={range.last} defaultValue={today.startsWith(selected) ? today : range.first} required /></label>
            <label className="grid gap-1 text-sm">مبلغ<Input name="amount" inputMode="decimal" required /></label>
            {(["debit", "credit"] as const).map((key, index) => <label className="grid gap-1 text-sm" key={key}>{index ? "بستانکار" : "بدهکار"}
              <select required name={key} className={fieldClass} defaultValue=""><option value="">انتخاب حساب</option>{roles.map(role => <option key={role} value={role}>{name(role)}</option>)}</select>
            </label>)}
            <label className="grid gap-1 text-sm">شرح و مرجع خرید یا هزینه<Input name="memo" maxLength={240} required /></label>
          </div>
          <Button type="submit">ثبت سند دوطرفه</Button>
        </ActionForm>
      </details> : null}
      <section className="space-y-3 rounded-xl border bg-card p-4">
        <h2 className="font-bold">تطبیق بانک</h2>
        <ActionForm action={matchBankStatement.bind(null, restaurant.slug)} className="space-y-3">
          <input type="hidden" name="requestId" value={randomUUID()} /><input type="hidden" name="month" value={selected} />
          <div className="grid gap-3 sm:grid-cols-3"><label className="grid gap-1 text-sm">شعبه{branchPicker}</label>
            <label className="grid gap-1 text-sm">خالص گردش صورت‌حساب<Input name="net" inputMode="decimal" required /></label>
            <label className="grid gap-1 text-sm">شناسهٔ صورت‌حساب<Input name="reference" maxLength={100} required /></label>
          </div>
          <Button type="submit">ثبت مغایرت</Button>
        </ActionForm>
        {report.matches.map(match => <p className="text-sm" key={match.id}>{aliases.get(match.restaurantId)?.name} · {match.reference} · دفتر {money(match.expectedNet)} · بانک {money(match.statementNet)} · اختلاف {money(match.statementNet - match.expectedNet)}</p>)}
      </section>
      <section className="space-y-3">
        <h2 className="font-bold">اسناد</h2>
        {report.entries.slice(0, 25).map(entry => {
          const owner = aliases.get(entry.restaurantId);
          return <article className="space-y-2 rounded-lg border bg-card p-3 text-sm" key={entry.id}>
            <p className="font-medium">{entry.dateKey} · {owner?.name} · {entry.memo}</p>
            <p>بدهکار {name(entry.debit)} · بستانکار {name(entry.credit)} · {money(entry.amount)}</p>
            {owner && entry.sourceType === "order" && entry.sourceId ? <Link className="text-primary underline" href={`/dashboard/${owner.slug}/orders?search=${entry.sourceId}`}>سفارش مبنا</Link> : null}
            {owner && entry.sourceType === "shift" ? <Link className="text-primary underline" href={`/dashboard/${owner.slug}/pos/shift`}>صندوق شعبه</Link> : null}
            {entry.correctionOf ? <p className="text-muted-foreground">سند مبنای اصلاح <bdi dir="ltr">{entry.correctionOf}</bdi></p> : null}
            <details>
              <summary className="min-h-10 cursor-pointer">ثبت سند معکوس در دورهٔ باز</summary>
              <ActionForm action={saveAccountingJournal.bind(null, restaurant.slug)} className="space-y-2">
                <input type="hidden" name="restaurantId" value={entry.restaurantId} /><input type="hidden" name="correctionOf" value={entry.id} /><input type="hidden" name="requestId" value={randomUUID()} />
                <label className="grid gap-1">تاریخ سند معکوس<Input type="date" required name="dateKey" defaultValue={today} /></label>
                <label className="grid gap-1">دلیل اصلاح<Input required minLength={4} maxLength={240} name="memo" /></label>
                <Button type="submit" size="sm">ثبت سند معکوس</Button>
              </ActionForm>
            </details>
          </article>;
        })}
        {!report.entries.length ? <p className="text-sm text-muted-foreground">سندی برای این بازه ثبت نشده است.</p> : null}
        <nav className="flex gap-3 text-sm" aria-label="صفحه‌های اسناد">
          {page > 1 ? <Link className="text-primary underline" href={href(page - 1)}>صفحهٔ قبل</Link> : null}
          {report.entries.length > 25 && page < 1000 ? <Link className="text-primary underline" href={href(page + 1)}>صفحهٔ بعد</Link> : null}
        </nav>
      </section>
    </> : null}
  </div>;
}
