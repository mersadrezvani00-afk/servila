import Link from "next/link";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { prisma } from "@/lib/prisma";
import { buildPublicOrderPath } from "@/lib/public-order";
import { restaurantDomainDnsRecord, restaurantDomainTarget } from "@/lib/restaurant-domain";
import { requireRestaurantOwner } from "@/lib/tenant";
import { SectionHeading } from "../../_components/restaurant-ui";
import { addRestaurantDomain, checkRestaurantDomain, removeRestaurantDomain } from "./actions";

const statusLabel = { PENDING_DNS: "در انتظار تأیید DNS", PENDING_TLS: "در انتظار HTTPS", ACTIVE: "فعال" };

export default async function CustomMenuDomainPage({ params }: { params: Promise<{ restaurantSlug: string }> }) {
  const { restaurantSlug } = await params;
  const { restaurant } = await requireRestaurantOwner(restaurantSlug);
  const domain = await prisma.restaurantCustomDomain.findUnique({ where: { restaurantId: restaurant.id } });
  const target = restaurantDomainTarget();
  const record = domain ? restaurantDomainDnsRecord(domain.hostname, domain.verificationCode) : null;

  return (
    <div className="space-y-6">
      <SectionHeading title="دامنهٔ اختصاصی منو" description="پس از تأیید مالکیت و HTTPS، منوی عمومی از دامنهٔ مجموعه باز می‌شود." action={
        <Button asChild variant="outline"><Link href={buildPublicOrderPath(restaurant.slug)}>لینک اصلی منو</Link></Button>
      } />
      <Card>
        <CardHeader><CardTitle>{domain ? <bdi dir="ltr">{domain.hostname}</bdi> : "افزودن دامنه"}</CardTitle></CardHeader>
        <CardContent>
          {domain && record ? <div className="space-y-5">
            <Badge variant="outline">{statusLabel[domain.status]}</Badge>
            {domain.status === "ACTIVE" ? <div><Button asChild variant="outline"><a href={`https://${domain.hostname}`} target="_blank" rel="noopener noreferrer">باز کردن منو روی دامنه</a></Button></div> : null}
            <dl className="grid gap-4 rounded-lg border p-4 text-sm">
              <div><dt>نام رکورد TXT</dt><dd className="mt-1 wrap-anywhere"><bdi dir="ltr">{record.host}</bdi></dd></div>
              <div><dt>مقدار رکورد TXT</dt><dd className="mt-1 wrap-anywhere"><bdi dir="ltr">{record.value}</bdi></dd></div>
              {target ? <div><dt>مقصد CNAME یا مقصد معادل در میزبان</dt><dd className="mt-1 wrap-anywhere"><bdi dir="ltr">{target}</bdi></dd></div> : null}
            </dl>
            {target ? <p className="text-sm text-muted-foreground">دامنه باید در میزبان به برنامهٔ سرویلا وصل و گواهی HTTPS برای آن فعال شده باشد.</p> : <p className="text-sm text-muted-foreground">نشانی میزبان هنوز در تنظیمات سرویلا مشخص نشده است.</p>}
            <div className="flex flex-wrap gap-3">
              <ActionForm action={checkRestaurantDomain.bind(null, restaurant.slug, domain.id)}><Button type="submit" disabled={!target}>بررسی اتصال</Button></ActionForm>
              <ActionForm action={removeRestaurantDomain.bind(null, restaurant.slug, domain.id)}><Button type="submit" variant="outline">قطع اتصال دامنه</Button></ActionForm>
            </div>
          </div> : <ActionForm action={addRestaurantDomain.bind(null, restaurant.slug)} className="space-y-4">
            <div className="max-w-sm space-y-2"><Label htmlFor="restaurant-menu-domain">نام دامنه یا زیردامنه</Label><Input id="restaurant-menu-domain" name="hostname" dir="ltr" placeholder="menu.example.com" maxLength={253} required /></div>
            <Button type="submit">ثبت دامنه</Button>
          </ActionForm>}
        </CardContent>
      </Card>
    </div>
  );
}
