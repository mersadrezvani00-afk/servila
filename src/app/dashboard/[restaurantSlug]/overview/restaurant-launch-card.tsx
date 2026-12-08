import Link from "next/link";
import { ArrowLeft, Check, CircleAlert, ExternalLink } from "lucide-react";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { getRestaurantLaunchProgress } from "@/lib/restaurant-launch";

const status = { ready: "آماده", next: "نیازمند اقدام", waiting: "در انتظار", blocked: "در دسترس نیست", optional: "اختیاری" };

export function RestaurantLaunchCard({ progress, requestHref }: { progress: Awaited<ReturnType<typeof getRestaurantLaunchProgress>>; requestHref: string }) {
  const readyActions = progress.next ? [] : progress.steps.filter(step => step.id === "preview" || step.id === "qr");
  return (
    <Card>
      <CardHeader>
        <CardTitle>راه‌اندازی رستوران</CardTitle>
        <CardDescription>{progress.next ? `قدم بعدی · ${progress.next.label}` : "منوی عمومی و QR در دسترس‌اند."}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-muted/30 px-4 py-3 text-sm">
          <div><p className="font-semibold">{progress.publicReady ? "منوی عمومی آماده است" : "در انتظار آماده شدن منوی عمومی"}</p><p className="mt-1 text-muted-foreground">{progress.ordering}</p></div>
          <div className="flex flex-wrap gap-2">
            {readyActions.map(({ id, link }) => link ? <Link className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border bg-card px-3 font-medium text-primary hover:underline" href={link.href} key={id}
              rel={link.external ? "noopener noreferrer" : undefined} target={link.external ? "_blank" : undefined}>{link.label}{link.external ? <ExternalLink aria-hidden="true" className="size-3.5" /> : null}</Link> : null)}
            <Link className="inline-flex min-h-10 items-center rounded-lg px-2 font-medium text-primary hover:underline" href={progress.orderingLink.href}>{progress.orderingLink.label}</Link>
          </div>
        </div>
        <details open={progress.next ? true : undefined}>
          <summary className="min-h-10 cursor-pointer px-1 py-2 text-sm font-medium">مراحل راه‌اندازی</summary>
          <ol className="divide-y overflow-hidden rounded-xl border">
            {progress.steps.map(step => (
              <li aria-current={step.id === progress.next?.id ? "step" : undefined} className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 p-3 aria-[current=step]:bg-primary/5" key={step.id}>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">{step.label}
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
                      {step.state === "ready" ? <Check aria-hidden="true" className="size-3.5 text-success" /> : step.state === "blocked" ? <CircleAlert aria-hidden="true" className="size-3.5 text-warning" /> : null}
                      {status[step.state]}
                    </span>
                  </p>
                  <p className="mt-1 text-xs leading-6 text-muted-foreground">{step.detail}</p>
                </div>
                {step.link && !readyActions.some(action => action.id === step.id) ? <Link className="inline-flex min-h-10 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-primary hover:underline" href={step.link.href}
                  rel={step.link.external ? "noopener noreferrer" : undefined} target={step.link.external ? "_blank" : undefined}>
                  {step.link.label} {step.link.external ? <ExternalLink aria-hidden="true" className="size-3.5" /> : <ArrowLeft aria-hidden="true" className="size-3.5" />}
                </Link> : null}
              </li>
            ))}
          </ol>
        </details>
        <Link className="inline-flex min-h-11 items-center text-sm font-medium text-primary hover:underline" href={requestHref}>درخواست راه‌اندازی توسط تیم سرویلا</Link>
      </CardContent>
    </Card>
  );
}
