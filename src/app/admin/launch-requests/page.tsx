import Link from "next/link";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { formatLocalizedDateTime, formatLocalizedNumber } from "@/lib/localization";
import { prisma } from "@/lib/prisma";
import { launchRequestLabels, launchServices, launchTransitions, openLaunchStatuses } from "@/lib/restaurant-launch-requests";
import { requireAdminCrossTenantAccess } from "@/lib/tenant";
import { updateLaunchRequest } from "./actions";

const pageSize = 20;

export default async function AdminLaunchRequestsPage({ searchParams }: { searchParams: Promise<{ page?: string; history?: string }> }) {
  await requireAdminCrossTenantAccess("Review Servila launch requests");
  const query = await searchParams;
  const number = /^\d{1,5}$/u.test(query.page ?? "") ? Math.max(1, Number(query.page)) : 1;
  const history = query.history === "1";
  const requests = await prisma.restaurantLaunchRequest.findMany({
    where: history ? {} : { status: { in: [...openLaunchStatuses] } },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }], skip: (number - 1) * pageSize, take: pageSize + 1,
    select: {
      id: true, restaurant: { select: { id: true, name: true } }, status: true, businessType: true, branchCount: true,
      contactPhone: true, services: true, notes: true, staffNotes: true, fileName: true, updatedAt: true,
    },
  });

  const pageHref = (target: number) => `/admin/launch-requests?page=${target}${history ? "&history=1" : ""}`;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-semibold">درخواست‌های راه‌اندازی</h1>
        <Button asChild variant="outline" className="min-h-11"><Link href={history ? "/admin/launch-requests" : "/admin/launch-requests?history=1"}>{history ? "درخواست‌های باز" : "همهٔ درخواست‌ها"}</Link></Button>
      </header>
      {requests.length ? requests.slice(0, pageSize).map(request => (
        <Card key={request.id}>
          <CardHeader className="gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle role="heading" aria-level={2}><Link className="underline-offset-4 hover:underline" href={`/admin/restaurants/${request.restaurant.id}`}>{request.restaurant.name}</Link></CardTitle>
              <Badge variant="outline">{launchRequestLabels[request.status]}</Badge>
            </div>
            <p className="text-sm text-muted-foreground">{request.businessType} · {formatLocalizedNumber(request.branchCount)} شعبه · {formatLocalizedDateTime(request.updatedAt)}</p>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>تماس هماهنگی · <a className="underline" href={`tel:${request.contactPhone}`}><bdi>{request.contactPhone}</bdi></a></p>
            <p>{request.services.map(key => launchServices[key as keyof typeof launchServices]).filter(Boolean).join("، ")}</p>
            {request.notes ? <p className="whitespace-pre-wrap leading-7">{request.notes}</p> : null}
            {request.fileName ? <a className="inline-flex min-h-11 items-center underline" href={`/api/launch-requests/${request.id}/file`}>دریافت فایل منو</a> : null}
            {launchTransitions[request.status].length ? (
              <ActionForm action={updateLaunchRequest} className="grid gap-3 border-t pt-3 sm:grid-cols-[1fr_auto] sm:items-end">
                <input type="hidden" name="id" value={request.id} /><input type="hidden" name="previous" value={request.status} />
                <input type="hidden" name="revision" value={request.updatedAt.toISOString()} />
                <div className="space-y-2 sm:col-span-2"><Label htmlFor={`${request.id}-notes`}>پیام قابل مشاهده برای مالک</Label><textarea id={`${request.id}-notes`} name="staffNotes" rows={2} maxLength={1500} defaultValue={request.staffNotes ?? ""} className="w-full rounded-md border border-input bg-background p-2" /></div>
                <div className="space-y-2"><Label htmlFor={`${request.id}-status`}>مرحلهٔ بعد</Label><select id={`${request.id}-status`} name="next" className="min-h-11 w-full rounded-md border border-input bg-background px-3" required defaultValue=""><option value="" disabled>انتخاب مرحله</option>{launchTransitions[request.status].map(status => <option key={status} value={status}>{launchRequestLabels[status]}</option>)}</select></div>
                <Button type="submit" className="min-h-11">ثبت وضعیت</Button>
              </ActionForm>
            ) : request.staffNotes ? <p className="whitespace-pre-wrap leading-7">{request.staffNotes}</p> : null}
          </CardContent>
        </Card>
      )) : <p className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">درخواستی برای نمایش وجود ندارد.</p>}
      {number > 1 || requests.length > pageSize ? (
        <nav aria-label="صفحه‌های درخواست" className="flex gap-3">
          {number > 1 ? <Button asChild variant="outline"><Link href={pageHref(number - 1)}>صفحهٔ قبل</Link></Button> : null}
          {requests.length > pageSize ? <Button asChild variant="outline"><Link href={pageHref(number + 1)}>صفحهٔ بعد</Link></Button> : null}
        </nav>
      ) : null}
    </div>
  );
}
