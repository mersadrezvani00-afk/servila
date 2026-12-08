import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatLocalizedDateTime } from "@/lib/localization";
import { prisma } from "@/lib/prisma";
import { launchRequestLabels, launchServices, openLaunchStatuses } from "@/lib/restaurant-launch-requests";
import { requireRestaurantAccess, RESTAURANT_OWNER_ROLES } from "@/lib/tenant";
import { SectionHeading } from "../_components/restaurant-ui";
import { submitLaunchRequest } from "./actions";

export default async function LaunchRequestPage({ params }: { params: Promise<{ restaurantSlug: string }> }) {
  const { restaurantSlug } = await params;
  const access = await requireRestaurantAccess(restaurantSlug, RESTAURANT_OWNER_ROLES);
  const requests = await prisma.restaurantLaunchRequest.findMany({
    where: { restaurantId: access.restaurant.id }, orderBy: { createdAt: "desc" }, take: 20,
    select: { id: true, status: true, createdAt: true, staffNotes: true, services: true, fileName: true },
  });
  const hasOpen = requests.some(request => openLaunchStatuses.some(status => status === request.status));

  return (
    <div className="space-y-6">
      <SectionHeading title="درخواست راه‌اندازی منو" description="کارهایی را که می‌خواهید تیم سرویلا انجام دهد انتخاب کنید. وضعیت و پیام تحویل در همین صفحه نمایش داده می‌شود." />
      {!hasOpen ? (
        <Card>
          <CardHeader><CardTitle role="heading" aria-level={2}>درخواست تازه</CardTitle></CardHeader>
          <CardContent>
            <ActionForm action={submitLaunchRequest.bind(null, access.restaurant.slug)} className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="launch-kind">نوع مجموعه</Label>
                  <select id="launch-kind" name="businessType" className="min-h-11 w-full rounded-md border border-input bg-background px-3 text-sm">
                    {["رستوران", "کافه", "فست‌فود", "مجموعهٔ دیگر"].map(item => <option key={item}>{item}</option>)}
                  </select>
                </div>
                <div className="space-y-2"><Label htmlFor="launch-branches">تعداد شعبه</Label><Input id="launch-branches" name="branchCount" type="number" min={1} max={100} defaultValue={1} className="min-h-11" required /></div>
                <div className="space-y-2"><Label htmlFor="launch-phone">شمارهٔ تماس هماهنگی</Label><Input id="launch-phone" name="contactPhone" type="tel" autoComplete="tel" maxLength={30} className="min-h-11" required /></div>
                <div className="space-y-2"><Label htmlFor="launch-file">فایل منو (اختیاری، حداکثر ۵۱۲ کیلوبایت)</Label><Input id="launch-file" name="menuFile" type="file" accept=".csv,.xlsx,.jpg,.jpeg,.png,.webp" className="min-h-11" /></div>
              </div>
              <fieldset className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
                <legend className="mb-2 text-sm font-medium">خدمات درخواستی</legend>
                {Object.entries(launchServices).map(([key, value]) => <label className="flex min-h-11 items-center gap-2 text-sm" key={key}><input type="checkbox" name="services" value={key} />{value}</label>)}
              </fieldset>
              <div className="space-y-2"><Label htmlFor="launch-notes">توضیحات (اختیاری)</Label><textarea id="launch-notes" name="notes" rows={4} maxLength={1500} className="w-full rounded-md border border-input bg-background p-3 text-sm" /></div>
              <Button type="submit" className="min-h-11">ثبت درخواست</Button>
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}
      {requests.length ? (
        <Card>
          <CardHeader><CardTitle role="heading" aria-level={2}>درخواست‌های شما</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {requests.map(request => (
              <article className="space-y-2 rounded-xl border p-4" key={request.id}>
                <div className="flex flex-wrap justify-between gap-2"><Badge variant="outline">{launchRequestLabels[request.status]}</Badge><time dateTime={request.createdAt.toISOString()} className="text-sm text-muted-foreground">{formatLocalizedDateTime(request.createdAt)}</time></div>
                <p className="text-sm">{request.services.map(key => launchServices[key as keyof typeof launchServices]).filter(Boolean).join("، ")}</p>
                {request.staffNotes ? <p className="whitespace-pre-wrap text-sm leading-7">{request.staffNotes}</p> : null}
                {request.fileName ? <a className="inline-flex min-h-11 items-center text-sm underline" href={`/api/launch-requests/${request.id}/file`}>دریافت فایل منو</a> : null}
              </article>
            ))}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
