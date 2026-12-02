import { useState } from "react";
import { BellRing, Check, CircleAlert, ReceiptText, Utensils } from "lucide-react";
import type { RequestItem, Session } from "../types";
import { api } from "../lib/api";
import { dateTime, number, requestLabels } from "../lib/format";
import { tableTitle } from "../lib/tables";
import { elapsedTime, requestView, type RequestFilter } from "../lib/workflow";
import { useNow } from "../lib/useNow";
import { Alert, Button, Empty } from "./ui";

const filters: Array<{ value: RequestFilter; label: string }> = [
  { value: "all", label: "همه" }, { value: "new", label: "جدید" }, { value: "progress", label: "در حال پیگیری" },
];

export function RequestsPanel({ requests, session, server, timezone, onSuccess }: { requests: RequestItem[]; session: Session; server: string; timezone: string; onSuccess(message: string): void }) {
  const [busy, setBusy] = useState<string | null>(null), [error, setError] = useState("");
  const [filter, setFilter] = useState<RequestFilter>("all");
  const now = useNow(), { counts, visible } = requestView(requests, filter);
  async function update(id: string, status: string) {
    setBusy(id); setError("");
    try { const result = await api<{ message: string }>(server, `requests/${id}`, session, "PATCH", { status }); onSuccess(result.message); }
    catch (error) { setError((error as Error).message); } finally { setBusy(null); }
  }
  return <section className="work-panel" aria-label="درخواست‌ها">
    <div className="work-filters" role="group" aria-label="فیلتر وضعیت درخواست">{filters.map(item => <button type="button" key={item.value}
      className={"work-filter " + (filter === item.value ? "is-selected" : "")} aria-pressed={filter === item.value} onClick={() => setFilter(item.value)}>
      <span>{item.label}</span><span>{number(counts[item.value])}</span>
    </button>)}</div>
    <p className="work-count" role="status">{filter === "all" ? number(counts.all) + " درخواست فعال" : number(visible.length) + " درخواست در فهرست"}</p>
    {error ? <Alert>{error}</Alert> : null}
    <div className="work-cards">{visible.map(request => {
      const progress = request.status === "IN_PROGRESS";
      const Icon = request.type === "PAYMENT_REQUEST" ? ReceiptText : request.type === "ADD_ORDER_HELP" ? Utensils : request.type === "ISSUE" ? CircleAlert : BellRing;
      return <article className="work-card work-request-card" key={request.id} aria-labelledby={"request-" + request.id}>
        <div className="work-card-top"><h2 id={"request-" + request.id}>{tableTitle(request.table)}</h2><span className={"work-badge " + (progress ? "is-progress" : "is-new")}>{progress ? "در حال پیگیری" : request.status === "SEEN" ? "دیده شده" : "جدید"}</span></div>
        <div><p className="work-request-kind"><Icon aria-hidden="true" size={21} /><span dir="rtl">{requestLabels[request.type] || "درخواست مشتری"}</span></p>
          <time className="work-request-age" dateTime={request.createdAt} title={dateTime(request.createdAt, timezone)}>{elapsedTime(request.createdAt, now)}</time>
        </div>
        {request.message ? <p className="work-request-message">{request.message}</p> : null}
        <Button className="work-request-action" busy={busy === request.id} disabled={busy !== null} onClick={() => void update(request.id, progress ? "DONE" : "IN_PROGRESS")}>
          {progress ? <Check aria-hidden="true" size={20} /> : null}{progress ? "انجام شد" : "شروع پیگیری"}
        </Button>
      </article>;
    })}</div>
    {!visible.length ? <Empty title={counts.all ? "درخواستی با این وضعیت نیست" : "همه درخواست‌ها رسیدگی شده‌اند"} icon={<BellRing aria-hidden="true" size={32} />}>
      {counts.all ? "برای دیدن درخواست‌های دیگر، فیلتر را تغییر دهید." : "درخواست جدید مشتری‌ها در همین فهرست ظاهر می‌شود."}
    </Empty> : null}
  </section>;
}
