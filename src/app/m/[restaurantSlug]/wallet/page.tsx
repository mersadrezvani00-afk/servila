import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { accountRestaurant, getCustomerSession } from "@/lib/customer-auth";
import { giftCode } from "@/lib/customer-wallet";
import { formatLocalizedDateTime, formatOrderMoney } from "@/lib/localization";
import { paymentResultAccessToken } from "@/lib/payments/payment-links";
import { prisma } from "@/lib/prisma";
import { applyGiftCard, purchaseWalletCredit } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "کیف پول و کارت هدیه", robots: { index: false, follow: false }, referrer: "no-referrer" };
const titles: Record<string, string> = { topup: "افزایش اعتبار", gift: "کارت هدیه", order: "پرداخت سفارش", refund: "برگشت به کیف پول" };

export default async function CustomerWalletPage({ params }: { params: Promise<{ restaurantSlug: string }> }) {
  const { restaurantSlug } = await params;
  const restaurant = await accountRestaurant(restaurantSlug).catch(() => null);
  if (!restaurant) notFound();
  const customer = await getCustomerSession(restaurant.id);
  if (!customer) redirect(`/m/${restaurant.slug}/account?returnTo=${encodeURIComponent(`/m/${restaurant.slug}/wallet`)}`);
  const scope = { restaurantId: restaurant.id, customerId: customer.id };
  const [settings, wallets, purchases] = await Promise.all([
    prisma.restaurant.findUniqueOrThrow({ where: { id: restaurant.id }, select: { walletPurchasesEnabled: true } }),
    prisma.customerWallet.findMany({ where: scope, select: { id: true, currency: true, balance: true,
      ledger: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 40 },
    } }),
    prisma.walletPurchase.findMany({ where: scope, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 40,
      include: { payment: { select: { id: true, status: true, providerPaymentId: true } } },
    }),
  ]);
  const current = wallets.find(wallet => wallet.currency === restaurant.currency);
  const date = (value: Date) => formatLocalizedDateTime(value, { timeZone: restaurant.timezone });
  const money = (value: number, currency = restaurant.currency) => formatOrderMoney(value, { currency });
  const purchaseAvailable = settings.walletPurchasesEnabled && ["TOMAN", "IRR"].includes(restaurant.currency);
  return <main dir="rtl" className="mx-auto max-w-3xl space-y-5 p-4 sm:py-10">
    <Link href={`/m/${restaurant.slug}/account`} className="inline-flex min-h-11 items-center text-primary underline">حساب من</Link>
    <h1 className="text-2xl font-bold">کیف پول و کارت هدیه · {restaurant.name}</h1>
    <section className="rounded-xl border bg-card p-5"><h2 className="font-semibold">ماندهٔ قابل استفاده در منوی فعلی</h2>
      <p className="mt-2 text-2xl font-bold">{money(Number(current?.balance ?? 0))}</p>
      {wallets.filter(wallet => wallet.currency !== restaurant.currency).map(wallet => <p key={wallet.id} className="mt-2 text-sm">{money(Number(wallet.balance), wallet.currency)}</p>)}
    </section>
    {purchaseAvailable ? <section className="space-y-3 rounded-xl border bg-card p-5">
      <h2 className="font-semibold">شارژ و خرید کارت</h2>
      <ActionForm action={purchaseWalletCredit.bind(null, restaurant.slug, randomUUID())} className="space-y-3">
        <label className="grid gap-1 text-sm">نوع خرید
          <select className="min-h-11 rounded-lg border bg-background px-3" name="kind">
            <option value="TOP_UP">افزایش ماندهٔ کیف پول</option><option value="GIFT">کارت هدیه برای دیگران</option>
          </select>
        </label>
        <label className="grid gap-1 text-sm">مبلغ ({restaurant.currency === "IRR" ? "ریال" : "تومان"})<Input className="min-h-11" name="amount" inputMode="numeric" required /></label>
        <p className="text-sm text-muted-foreground">اعتبار پس از تأیید درگاه ثبت می‌شود. کارت هدیه تا ۱۸۰ روز برای افزودن به کیف پول معتبر است.</p>
        <Button type="submit">ادامه به پرداخت</Button>
      </ActionForm>
    </section> : null}
    <section className="space-y-3 rounded-xl border bg-card p-5">
      <h2 className="font-semibold">افزودن اعتبار کارت هدیه</h2>
      <ActionForm action={applyGiftCard.bind(null, restaurant.slug)} className="flex flex-wrap items-end gap-3">
        <label className="grid min-w-52 flex-1 gap-1 text-sm">کد کارت<Input className="min-h-11 uppercase" dir="ltr" name="code" required maxLength={64} autoComplete="off" /></label>
        <Button type="submit">افزودن به کیف پول</Button>
      </ActionForm>
    </section>
    {purchases.length ? <section className="space-y-3 rounded-xl border bg-card p-5">
      <h2 className="font-semibold">خریدها و کارت‌های هدیه</h2>
      <ul className="space-y-3">{purchases.map(purchase => {
        const pending = purchase.payment?.providerPaymentId && !purchase.payment.providerPaymentId.startsWith("init:") && !purchase.paidAt;
        const validGift = purchase.kind === "GIFT" && purchase.paidAt && !purchase.redeemedAt && purchase.giftExpiresAt && purchase.giftExpiresAt > new Date();
        return <li key={purchase.id} className="space-y-2 border-b pb-3 last:border-0">
          <p className="text-sm">{purchase.kind === "GIFT" ? "کارت هدیه" : "شارژ"} · {money(purchase.amount, purchase.currency)} · {date(purchase.createdAt)} · {purchase.paidAt ? "تأییدشده" : "در انتظار تأیید"}</p>
          {validGift ? <p className="text-sm">کد <code className="select-all font-mono" dir="ltr">{giftCode(purchase)}</code> · معتبر تا {date(purchase.giftExpiresAt!)}</p> :
            purchase.paidAt && purchase.kind === "GIFT" ? <p className="text-sm">{purchase.redeemedAt ? "اعتبار منتقل شد." : "مهلت کارت گذشته است."}</p> : null}
          {pending ? <Link className="text-sm text-primary underline" href={`/payments/result?paymentId=${purchase.payment!.id}&access=${encodeURIComponent(paymentResultAccessToken(purchase.payment!.id))}`}>بررسی وضعیت بانکی</Link> : null}
        </li>;
      })}</ul>
    </section> : null}
    {wallets.some(wallet => wallet.ledger.length) ? <section className="space-y-3 rounded-xl border bg-card p-5">
      <h2 className="font-semibold">گردش اعتبار</h2>
      {wallets.flatMap(wallet => wallet.ledger.map(row => <p key={row.id} className="text-sm">{date(row.createdAt)} · {titles[row.reference.split(":")[0]] ?? "گردش اعتبار"} · {money(row.delta, wallet.currency)} · مانده {money(Number(row.balanceAfter), wallet.currency)}</p>))}
    </section> : null}
  </main>;
}
