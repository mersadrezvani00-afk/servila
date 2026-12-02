import Link from "next/link";
import { ArrowRight, MessageSquareText, ShieldCheck } from "lucide-react";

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
import { prisma } from "@/lib/prisma";
import { requireSuperAdmin } from "@/lib/tenant";
import { savePlatformSmsSettings } from "./actions";

export default async function AdminSmsSettingsPage() {
  await requireSuperAdmin();
  const config = await prisma.platformSmsConfig.findUnique({
    where: { key: "platform" },
  });

  return (
    <div className="w-full space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-primary">System Settings</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">
            تنظیمات سرویس پیامک
          </h1>
          <p className="mt-2 max-w-2xl text-muted-foreground">
            اطلاعات اتصال ملی‌پیامک در سطح پلتفرم نگهداری می‌شود و در اختیار
            رستوران‌ها قرار نمی‌گیرد.
          </p>
        </div>
        <Button asChild variant="outline">
          <Link href="/admin/sms">
            <MessageSquareText className="size-4" />
            مانیتورینگ پیامک
          </Link>
        </Button>
      </div>

      <Card >
        <CardHeader>
          <div className="flex items-center justify-between gap-3">
            <div>
              <CardTitle>Platform SMS Provider</CardTitle>
              <CardDescription>
                Provider ثابت: MelliPayamak
              </CardDescription>
            </div>
            <Badge variant={config?.enabled ? "default" : "outline"}>
              {config?.enabled ? "فعال" : "غیرفعال"}
            </Badge>
          </div>
        </CardHeader>
        <CardContent>
          <ActionForm
            action={savePlatformSmsSettings}
            className="grid gap-5 md:grid-cols-2"
          >
            <div className="space-y-2">
              <Label>Provider</Label>
              <Input disabled value="MELLIPAYAMAK" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="baseNumber">شماره ارسال‌کننده</Label>
              <Input
                defaultValue={config?.baseNumber ?? ""}
                dir="ltr"
                id="baseNumber"
                name="baseNumber"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="username">نام کاربری</Label>
              <Input
                autoComplete="off"
                dir="ltr"
                id="username"
                name="username"
                placeholder={
                  config?.username ? "برای حفظ مقدار فعلی خالی بگذارید" : ""
                }
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">رمز عبور</Label>
              <Input
                autoComplete="new-password"
                dir="ltr"
                id="password"
                name="password"
                placeholder={
                  config?.password ? "برای حفظ مقدار فعلی خالی بگذارید" : ""
                }
                type="password"
              />
            </div>
            <label className="flex items-center gap-3 rounded-xl border bg-muted/20 p-4 text-sm">
              <input
                className="size-4 accent-primary"
                defaultChecked={config?.enabled ?? false}
                name="enabled"
                type="checkbox"
              />
              فعال‌سازی سرویس پیامک پلتفرم
            </label>
            <label className="flex items-center gap-3 rounded-xl border bg-muted/20 p-4 text-sm">
              <input
                className="size-4 accent-primary"
                defaultChecked={config?.isSandbox ?? false}
                name="isSandbox"
                type="checkbox"
              />
              حالت آزمایشی (بدون ارسال واقعی)
            </label>
            <div className="space-y-3 md:col-span-2">
              <div>
                <p className="font-semibold">رویدادهای پیامک پلتفرم</p>
                <p className="text-sm text-muted-foreground">
                  این الگوها فقط با حساب ادمین و برای مالک رستوران ارسال می‌شوند.
                </p>
              </div>
              <PlatformEventField
                defaultChecked={config?.restaurantCreatedEnabled ?? false}
                defaultPatternId={config?.restaurantCreatedPatternId}
                enabledName="restaurantCreatedEnabled"
                label="ایجاد اکانت رستوران"
                patternName="restaurantCreatedPatternId"
              />
              <PlatformEventField
                defaultChecked={config?.subscriptionPurchasedEnabled ?? false}
                defaultPatternId={config?.subscriptionPurchasedPatternId}
                enabledName="subscriptionPurchasedEnabled"
                label="خرید پلن"
                patternName="subscriptionPurchasedPatternId"
              />
              <PlatformEventField
                defaultChecked={config?.subscriptionRenewedEnabled ?? false}
                defaultPatternId={config?.subscriptionRenewedPatternId}
                enabledName="subscriptionRenewedEnabled"
                label="تمدید پلن"
                patternName="subscriptionRenewedPatternId"
              />
              <PlatformEventField
                defaultChecked={config?.newsEnabled ?? false}
                defaultPatternId={config?.newsPatternId}
                enabledName="newsEnabled"
                label="خبر و اعلان عمومی"
                patternName="newsPatternId"
              />
            </div>
            <div className="flex items-center gap-3 md:col-span-2">
              <Button type="submit">
                <ShieldCheck className="size-4" />
                ذخیره تنظیمات امن
              </Button>
              <Button asChild variant="ghost">
                <Link href="/admin/settings">
                  <ArrowRight className="size-4" />
                  بازگشت
                </Link>
              </Button>
            </div>
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}

function PlatformEventField({
  defaultChecked,
  defaultPatternId,
  enabledName,
  label,
  patternName,
}: {
  defaultChecked: boolean;
  defaultPatternId?: string | null;
  enabledName: string;
  label: string;
  patternName: string;
}) {
  return (
    <div className="grid gap-3 rounded-xl border p-4 md:grid-cols-[1fr_220px]">
      <label className="flex items-center gap-3 text-sm font-medium">
        <input
          className="size-4 accent-primary"
          defaultChecked={defaultChecked}
          name={enabledName}
          type="checkbox"
        />
        {label}
      </label>
      <Input
        defaultValue={defaultPatternId ?? ""}
        dir="ltr"
        inputMode="numeric"
        name={patternName}
        pattern="\d*"
        placeholder="Pattern ID"
      />
    </div>
  );
}
