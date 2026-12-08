import { useState } from "react";
import type { CashEntry } from "../lib/offline-cash";
import { dateTime, money, number } from "../lib/format";
import { Alert, Button } from "./ui";

const status = { PENDING: "در صف ارسال", REVIEW: "مغایرت نیازمند بررسی", SYNCED: "ثبت شد", RETURNED: "وجه دستی برگشت داده شد" };

export function OfflineCashQueue({ rows, timezone, online, working, onSync, onReturn }: {
  rows: CashEntry[]; timezone: string; online: boolean; working: boolean;
  onSync: (key?: string) => Promise<void>; onReturn: (row: CashEntry, note: string) => Promise<void>;
}) {
  const [error, setError] = useState("");
  if (!rows.length) return null;
  async function safely(task: Promise<void>) {
    setError("");
    try { await task; } catch { setError("وضعیت صندوق روی دستگاه ذخیره نشد. دوباره تلاش کنید."); }
  }
  const pending = rows.filter(row => row.status === "PENDING" || row.status === "REVIEW");
  const history = rows.filter(row => row.status === "SYNCED" || row.status === "RETURNED").slice(0, 10);
  return <section className="card form-stack" aria-label="صندوق آفلاین">
    <div className="cart-total"><strong>صف صندوق آفلاین</strong>
      {pending.some(row => row.status === "PENDING") ? <Button tone="secondary" disabled={!online || working} onClick={() => void safely(onSync())}>همگام‌سازی</Button> : null}
    </div>
    {error ? <Alert>{error}</Alert> : null}
    {[...pending, ...history].map(row => <div className="cart-line form-stack" key={row.key}>
      <strong>{status[row.status]}{row.orderNumber ? ` · سفارش ${number(row.orderNumber)}` : ""}</strong>
      <p>{money(row.payload.amountInCents, row.currency)} · {dateTime(row.payload.capturedAt, timezone)}</p>
      <p className="small muted">{row.names.join("، ")}</p>
      {row.message ? <p className="small">{row.message}</p> : null}
      {row.resolution ? <p className="small">{row.resolution}</p> : null}
      {row.status === "REVIEW" ? <>
        <Button tone="secondary" disabled={!online || working} onClick={() => void safely(onSync(row.key))}>تلاش دوباره با همان مبلغ</Button>
        <details>
          <summary>ثبت بازگشت دستی وجه</summary>
          <form onSubmit={event => {
            event.preventDefault();
            const note = String(new FormData(event.currentTarget).get("note") ?? "").trim();
            if (note) void safely(onReturn(row, note));
          }} className="form-stack">
            <label>توضیح بازگشت وجه<input name="note" required maxLength={200} /></label>
            <Button type="submit" tone="danger" disabled={working}>وجه قبلاً به مشتری برگشت داده شد</Button>
          </form>
        </details>
      </> : null}
    </div>)}
  </section>;
}
