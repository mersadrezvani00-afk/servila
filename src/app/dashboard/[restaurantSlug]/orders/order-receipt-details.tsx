import { formatReceiptLine, formatReceiptTotals, type OrderReceipt } from "@/lib/order-payment-summary";

export function OrderReceiptTotals({ receipt, locale }: { receipt: OrderReceipt; locale: string }) {
  const totals = formatReceiptTotals(receipt, locale);
  return (
    <dl aria-label="خلاصه رسید" className="grid gap-3 rounded-xl bg-muted/40 p-4 text-sm sm:grid-cols-3">
      {totals.map(({ label, value }, index) => (
        <div className={index === 0 || index === totals.length - 1 ? "flex flex-wrap justify-between gap-2 sm:col-span-3" : "space-y-1 rounded-lg border bg-background px-3 py-2"} key={index}>
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="font-semibold">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function OrderReceiptRows({ line, locale, timeZone }: {
  line: OrderReceipt["lines"][number];
  locale: string;
  timeZone: string;
}) {
  return (
    <dl className="space-y-2 text-sm">
      {formatReceiptLine(line, locale, timeZone).map(({ label, amount, date }) => (
        <div className="flex flex-wrap items-baseline justify-between gap-x-3" key={label}>
          <dt>{label}{date ? <span className="ms-2 text-xs text-muted-foreground">{date}</span> : null}</dt>
          <dd className="font-medium">{amount}</dd>
        </div>
      ))}
    </dl>
  );
}
