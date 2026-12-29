import { planEntitlementWhere } from "@/lib/subscriptions";
import Link from "next/link";
import { MessageSquareText, Settings2 } from "lucide-react";

import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatLocalizedDateTime, formatLocalizedNumber } from "@/lib/localization";
import { prisma } from "@/lib/prisma";
import { getSMSGlobalState } from "@/lib/sms/global-state";
import { requireAdminCrossTenantAccess } from "@/lib/tenant";
import { sendAdminSmsToRestaurant } from "./actions";

export default async function AdminSmsPage() {
  await requireAdminCrossTenantAccess("View platform-wide SMS delivery logs");
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const [logs, restaurants, sentCount, failedCount] = await Promise.all([
    prisma.smsDeliveryLog.findMany({
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { restaurant: { select: { name: true, slug: true } } },
    }),
    prisma.restaurant.findMany({
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        phone: true,
        subscriptions: {
          where: {
            ...planEntitlementWhere(now),
          },
          orderBy: { currentPeriodEnd: "desc" },
          take: 1,
          select: {
            plan: {
              select: {
                name: true,
                smsLimitPerMonth: true,
              },
            },
          },
        },
        _count: {
          select: {
            smsDeliveryLogs: {
              where: {
                createdAt: { gte: monthStart },
                eventType: {
                  in: [
                    "ORDER_CREATED",
                    "PAYMENT_SUCCESS",
                    "ORDER_READY",
                    "WAITER_CALL",
                    "CUSTOMER_LOGIN",
                    "LOYALTY_MESSAGE",
                  ],
                },
                status: "SENT",
              },
            },
          },
        },
      },
    }),
    prisma.smsDeliveryLog.count({
      where: { createdAt: { gte: monthStart }, status: "SENT" },
    }),
    prisma.smsDeliveryLog.count({
      where: { createdAt: { gte: monthStart }, status: "FAILED" },
    }),
  ]);
  const restaurantStates = new Map(
    await Promise.all(
      restaurants.map(async (restaurant) => [
        restaurant.id,
        await getSMSGlobalState(restaurant.id),
      ] as const),
    ),
  );

  return (
    <div className="w-full space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-primary">SMS Operations</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">
            مرکز پیامک پلتفرم
          </h1>
          <p className="mt-2 text-muted-foreground">
            مصرف رستوران‌ها، وضعیت ارسال‌ها و پیام‌های مدیریتی.
          </p>
        </div>
        <Button asChild variant="outline">
          <Link href="/admin/settings/sms">
            <Settings2 className="size-4" />
            تنظیمات Provider
          </Link>
        </Button>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Metric label="ارسال موفق این ماه" value={sentCount} />
        <Metric label="ارسال ناموفق این ماه" value={failedCount} />
        <Metric
          label="رستوران‌های دارای SMS"
          value={[...restaurantStates.values()].filter((state) => state.fullyEnabled).length}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>ارسال پیام مدیریتی</CardTitle>
          <CardDescription>
            پیام به شماره تماس ثبت‌شده رستوران ارسال می‌شود و به پلن رستوران
            وابسته نیست.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ActionForm
            action={sendAdminSmsToRestaurant}
            className="grid gap-4 md:grid-cols-2 xl:grid-cols-4"
          >
            <div className="space-y-2">
              <Label htmlFor="restaurantId">رستوران</Label>
              <select
                className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                id="restaurantId"
                name="restaurantId"
                required
              >
                <option value="">انتخاب کنید</option>
                {restaurants.map((restaurant) => (
                  <option key={restaurant.id} value={restaurant.id}>
                    {restaurant.name}
                    {restaurant.phone ? "" : " — بدون شماره"}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="eventType">نوع پیام</Label>
              <select
                className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                defaultValue="ADMIN_MESSAGE"
                id="eventType"
                name="eventType"
              >
                <option value="ADMIN_MESSAGE">اعلان سیستمی</option>
                <option value="BILLING_ALERT">هشدار صورتحساب</option>
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="templateId">شناسه الگو</Label>
              <Input dir="ltr" id="templateId" name="templateId" required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="params">پارامترها</Label>
              <Input
                id="params"
                name="params"
                placeholder="هر پارامتر در یک خط یا با ;"
              />
            </div>
            <div className="md:col-span-2 xl:col-span-4">
              <Button type="submit">
                <MessageSquareText className="size-4" />
                ارسال پیامک
              </Button>
            </div>
          </ActionForm>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>کنترل و مصرف رستوران‌ها</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="min-w-full divide-y text-sm">
            <thead className="text-right text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-3">رستوران</th>
                <th className="px-3 py-3">پلن</th>
                <th className="px-3 py-3">مصرف ماه</th>
                <th className="px-3 py-3">تنظیم رستوران</th>
                <th className="px-3 py-3">وضعیت نهایی</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {restaurants.map((restaurant) => {
                const plan = restaurant.subscriptions[0]?.plan;
                const smsState = restaurantStates.get(restaurant.id);
                return (
                  <tr key={restaurant.id}>
                    <td className="px-3 py-3 font-medium">{restaurant.name}</td>
                    <td className="px-3 py-3">
                      {plan?.name ?? "بدون پلن"}{" "}
                      <Badge variant={smsState?.planEnabled ? "default" : "outline"}>
                        {smsState?.planEnabled ? "SMS فعال" : "SMS غیرفعال"}
                      </Badge>
                    </td>
                    <td className="px-3 py-3">
                      {formatLocalizedNumber(restaurant._count.smsDeliveryLogs)}
                      {" / "}
                      {plan?.smsLimitPerMonth
                        ? formatLocalizedNumber(plan.smsLimitPerMonth)
                        : "∞"}
                    </td>
                    <td className="px-3 py-3">
                      {smsState?.restaurantEnabled ? "فعال" : "غیرفعال"}
                    </td>
                    <td className="px-3 py-3">
                      <Badge
                        variant={smsState?.fullyEnabled ? "default" : "outline"}
                      >
                        {smsState?.fullyEnabled
                          ? "فعال"
                          : smsState?.reason ?? "غیرفعال"}
                      </Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>آخرین ارسال‌ها</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="min-w-full divide-y text-sm">
            <thead className="text-right text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-3">وضعیت</th>
                <th className="px-3 py-3">رستوران</th>
                <th className="px-3 py-3">رویداد / مقصد</th>
                <th className="px-3 py-3">Trace ID</th>
                <th className="px-3 py-3">زمان</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {logs.map((log) => (
                <tr key={log.id}>
                  <td className="px-3 py-3">
                    <Badge
                      className={
                        log.status === "FAILED"
                          ? "border-destructive-border bg-destructive-muted text-destructive"
                          : undefined
                      }
                      variant={log.status === "SENT" ? "default" : "outline"}
                    >
                      {log.status}
                    </Badge>
                  </td>
                  <td className="px-3 py-3">
                    {log.restaurant?.name ?? "Platform"}
                  </td>
                  <td className="px-3 py-3">
                    {log.eventType} / {log.targetType}
                  </td>
                  <td className="px-3 py-3 font-mono text-xs">{log.traceId}</td>
                  <td className="px-3 py-3">
                    {formatLocalizedDateTime(log.createdAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <Card>
      <CardContent className="p-5">
        <p className="text-2xl font-semibold">{formatLocalizedNumber(value)}</p>
        <p className="mt-1 text-sm text-muted-foreground">{label}</p>
      </CardContent>
    </Card>
  );
}
