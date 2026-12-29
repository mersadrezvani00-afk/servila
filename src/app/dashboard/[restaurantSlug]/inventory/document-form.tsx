import { ownedAccountingBranches } from "@/lib/branch-accounting";
import { INVENTORY_UNITS } from "@/lib/inventory-options";
import { ActionForm } from "@/components/ui/action-form";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { saveDocument } from "./actions";

export async function DocumentForm({
  ownerId,
  id,
  slug,
  currency,
  items,
}: {
  ownerId: string;
  id: string;
  slug: string;
  currency: string;
  items: { id: string; name: string; warehouse: string; unit: string; isActive: boolean; daily: boolean }[];
}) {
  const targets = (await ownedAccountingBranches(ownerId)).filter((row) => row.currency === currency);
  const style = "block w-full rounded-md border bg-background p-2";
  return (
    <details className="rounded-xl border bg-card p-4">
      <summary className="cursor-pointer font-semibold">ثبت فاکتور خرید، ضایعات یا انتقال بین انبارها و شعب</summary>
      <p className="my-3 text-sm leading-7">
        برای هر قلم غیروزانه یک ردیف با شمارهٔ سند ثبت کنید. خرید و انتقال ورودی با میانگین موزون قیمت محاسبه می‌شوند.
        برای جابه‌جایی، در انبار مقصد یک قلم فعال هم‌نام، هم‌نوع و هم‌واحد بسازید. برای انتقال داخلی همین شعبه را انتخاب
        کنید.
      </p>
      <ActionForm className="grid gap-4 md:grid-cols-2" action={saveDocument}>
        <input type="hidden" name="restaurantSlug" value={slug} />
        <label>
          نوع سند
          <select name="kind" className={style}>
            <option value="PURCHASE">خرید</option>
            <option value="WASTE">ضایعات</option>
            <option value="TRANSFER_OUT">انتقال به انبار یا شعبه</option>
          </select>
        </label>
        <label>
          شماره سند یا فاکتور
          <Input name="documentRef" required maxLength={64} />
        </label>
        <label>
          قلم
          <select className={style} name="resourceId" required>
            {items
              .filter((i) => i.isActive && !i.daily)
              .map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name} · {i.warehouse} · {INVENTORY_UNITS[i.unit as keyof typeof INVENTORY_UNITS]}
                </option>
              ))}
          </select>
        </label>
        <label>
          مقدار
          <Input name="quantity" inputMode="decimal" required />
        </label>
        <label>
          تأمین‌کننده در خرید
          <Input name="supplier" maxLength={100} />
        </label>
        <label>
          قیمت هر واحد در خرید ({currency})<Input name="unitCost" inputMode="decimal" />
        </label>
        <label>
          شعبهٔ مقصد در انتقال
          <select className={style} name="destinationId">
            <option value="">انتخاب شعبه</option>
            {targets.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
                {i.id === id ? " (همین شعبه)" : ""}
              </option>
            ))}
          </select>
        </label>
        <label>
          نام انبار مقصد در انتقال
          <Input name="destinationWarehouse" defaultValue="اصلی" maxLength={50} />
        </label>
        <Button type="submit" className="self-end">
          ثبت سند و تغییر موجودی
        </Button>
      </ActionForm>
    </details>
  );
}
