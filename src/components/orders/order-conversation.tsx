"use client";

import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { formatLocalizedDateTime } from "@/lib/localization";
import type { ConversationMessage, OrderMessageInput } from "@/lib/order-conversation";

export function OrderConversation({ messages, open, timeZone, send, children }: {
  messages: ConversationMessage[];
  open: boolean;
  timeZone: string;
  send: (input: OrderMessageInput) => Promise<{ error?: string }>;
  children?: ReactNode;
}) {
  const heading = useId();
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<{ text: string; error?: boolean }>();
  const attempt = useRef<OrderMessageInput | null>(null);
  const inFlight = useRef(false);
  if (!open && !messages.length) return null;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = draft.trim();
    if (inFlight.current || !body) return;
    if (attempt.current?.body !== body) attempt.current = { requestId: crypto.randomUUID(), body };
    inFlight.current = true;
    setPending(true);
    setStatus(undefined);
    try {
      const result = await send(attempt.current);
      if (result.error) setStatus({ text: result.error, error: true });
      else {
        attempt.current = null;
        setDraft("");
        setStatus({ text: "پیام ارسال شد." });
      }
    } catch {
      setStatus({ text: "ارسال تأیید نشد. دوباره تلاش کنید.", error: true });
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return (
    <section aria-labelledby={heading} className="space-y-4 rounded-xl border bg-card p-5">
      <h2 className="text-lg font-bold" id={heading}>گفت‌وگوی سفارش</h2>
      {messages.length ? <ol aria-label="پیام‌ها" className="max-h-96 space-y-3 overflow-y-auto">
        {messages.map(message => <li key={message.id} className="rounded-lg border p-3">
          <div className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
            <span>{message.sender === "STAFF" ? "سالن" : "مشتری"}</span>
            <time dateTime={message.createdAt}>{formatLocalizedDateTime(message.createdAt, { timeZone })}</time>
          </div>
          <p className="mt-1 whitespace-pre-wrap wrap-anywhere" dir="auto">{message.body}</p>
        </li>)}
      </ol> : <p className="text-sm text-muted-foreground">هنوز پیامی ثبت نشده است.</p>}
      {children}
      {open ? <form className="space-y-3" onSubmit={submit}>
        <label className="grid gap-2 text-sm font-medium">
          پیام برای این سفارش
          <textarea className="w-full rounded-lg border bg-background px-3 py-2" value={draft} onChange={event => setDraft(event.target.value)} maxLength={600} rows={3} disabled={pending} dir="auto" />
        </label>
        <Button type="submit" disabled={pending || !draft.trim()}>{pending ? "در حال ارسال…" : "ارسال پیام"}</Button>
        {status ? <p className={status.error ? "text-sm text-destructive" : "text-sm text-primary"} role={status.error ? "alert" : "status"}>{status.text}</p> : null}
      </form> : <p className="text-sm text-muted-foreground">گفت‌وگو بسته شده است.</p>}
    </section>
  );
}
