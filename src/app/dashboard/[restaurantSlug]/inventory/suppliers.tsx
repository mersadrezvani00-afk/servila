import { supplierInvoices } from "@/lib/supplier-accounts";
import { ActionForm } from "@/components/ui/action-form";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { paySupplier } from "./actions";
export async function Suppliers({ id, slug, currency }: { id: string; slug: string; currency: string }) {
  const entries = await supplierInvoices(id, currency);
  const amount = (x: bigint) =>
    currency === "IRR" || currency === "TOMAN"
      ? x.toLocaleString("fa-IR") + " " + currency
      : (x / BigInt(100)).toString() + "." + (x % BigInt(100)).toString().padStart(2, "0") + " " + currency;
  return (
    <details className="space-y-4 rounded-xl border bg-card p-4">
      <summary className="cursor-pointer font-bold">
        دفتر تأمین‌کنندگان · ماندهٔ ثبت‌شده {amount(entries.reduce((s, e) => s + e.balance, BigInt(0)))}
      </summary>
      <p className="text-sm leading-7">
        ردیف‌های خرید با نام تأمین‌کننده و شمارهٔ فاکتور یکسان تجمیع می‌شوند. پرداخت‌های قبلی را با رسید بانکی تطبیق
        دهید. ثبت در این دفتر پولی جابه‌جا نمی‌کند.
      </p>
      {entries.map((e) => (
        <section key={JSON.stringify([e.supplier, e.invoice])} className="space-y-2 border-t pt-3 text-sm leading-7">
          <h3 className="font-bold">
            {e.supplier} · فاکتور {e.invoice}
          </h3>
          <p>
            خرید {amount(e.total)} · پرداخت {amount(e.paid)} · مانده {amount(e.balance)}
          </p>
          {e.receipts.map((p) => (
            <p key={p.reference}>
              رسید {p.reference} · {amount(p.amount)} ·{" "}
              {p.createdAt.toLocaleDateString("fa-IR", { timeZone: "Asia/Tehran" })}
            </p>
          ))}
          {e.balance > BigInt(0) && (
            <ActionForm action={paySupplier} className="flex flex-wrap items-end gap-3">
              <input type="hidden" name="restaurantSlug" value={slug} />
              <input type="hidden" name="supplier" value={e.supplier} />
              <input type="hidden" name="invoice" value={e.invoice} />
              <label>
                مبلغ پرداخت‌شده ({currency})<Input name="amount" required inputMode="decimal" />
              </label>
              <label>
                شمارهٔ رسید بانکی
                <Input name="reference" minLength={2} maxLength={64} required />
              </label>
              <Button variant="outline">ثبت پرداخت بانکی</Button>
            </ActionForm>
          )}
        </section>
      ))}
    </details>
  );
}
