"use client";

import { MessageSquareText, Save } from "lucide-react";
import { useState } from "react";

import { saveSmsSettings } from "@/app/dashboard/[restaurantSlug]/actions";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type SmsEventSetting = {
  enabled: boolean;
  templateId: string | null;
};

type SmsSettingsValue = {
  baseNumber: string | null;
  credentialsConfigured: boolean;
  enabled: boolean;
  orderCreated: SmsEventSetting;
  orderReady: SmsEventSetting;
  paymentSuccess: SmsEventSetting;
  waiterCall: SmsEventSetting;
};

const eventDefinitions = [
  {
    description: "پارامترها: شماره سفارش، نام رستوران",
    enabledName: "orderCreatedEnabled",
    key: "orderCreated",
    label: "ثبت سفارش",
    templateName: "orderCreatedTemplateId",
  },
  {
    description: "پارامترها: شماره سفارش، مبلغ، نام رستوران",
    enabledName: "paymentSuccessEnabled",
    key: "paymentSuccess",
    label: "پرداخت موفق",
    templateName: "paymentSuccessTemplateId",
  },
  {
    description: "پارامترها: شماره سفارش، نام رستوران",
    enabledName: "orderReadyEnabled",
    key: "orderReady",
    label: "آماده‌شدن سفارش",
    templateName: "orderReadyTemplateId",
  },
  {
    description: "گیرنده شماره رستوران؛ پارامترها: نام میز، نام رستوران",
    enabledName: "waiterCallEnabled",
    key: "waiterCall",
    label: "فراخوان گارسون",
    templateName: "waiterCallTemplateId",
  },
] as const;

export function SmsSettingsForm({
  initialValue,
  restaurantSlug,
}: {
  initialValue: SmsSettingsValue;
  restaurantSlug: string;
}) {
  const [masterEnabled, setMasterEnabled] = useState(initialValue.enabled);

  return (
    <ActionForm action={saveSmsSettings} className="space-y-5">
      <input name="restaurantSlug" type="hidden" value={restaurantSlug} />
      <div className="grid gap-4 rounded-xl border p-4 md:grid-cols-3">
        <div className="space-y-2">
          <label className="text-sm font-medium" htmlFor="username">
            نام کاربری ملی‌پیامک
          </label>
          <Input
            autoComplete="off"
            dir="ltr"
            id="username"
            name="username"
            placeholder={
              initialValue.credentialsConfigured
                ? "برای حفظ مقدار فعلی خالی بگذارید"
                : ""
            }
          />
        </div>
        <div className="space-y-2">
          <label className="text-sm font-medium" htmlFor="password">
            رمز عبور ملی‌پیامک
          </label>
          <Input
            autoComplete="new-password"
            dir="ltr"
            id="password"
            name="password"
            placeholder={
              initialValue.credentialsConfigured
                ? "برای حفظ مقدار فعلی خالی بگذارید"
                : ""
            }
            type="password"
          />
        </div>
        <div className="space-y-2">
          <label className="text-sm font-medium" htmlFor="baseNumber">
            شماره ارسال‌کننده
          </label>
          <Input
            defaultValue={initialValue.baseNumber ?? ""}
            dir="ltr"
            id="baseNumber"
            name="baseNumber"
          />
        </div>
        <p className="text-xs text-muted-foreground md:col-span-3">
          این اطلاعات فقط برای پیام‌های مشتریان همین رستوران استفاده می‌شود و
          با حساب پیامک پلتفرم مشترک نیست.
        </p>
      </div>
      <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border bg-muted/20 p-4">
        <span>
          <span className="flex items-center gap-2 font-semibold">
            <MessageSquareText className="size-4 text-primary" />
            فعال‌سازی پیامک
          </span>
          <span className="mt-1 block text-xs leading-5 text-muted-foreground">
            در صورت فعال‌بودن، شماره موبایل مشتری هنگام ثبت سفارش الزامی است.
          </span>
        </span>
        <input
          checked={masterEnabled}
          className="size-5 accent-primary"
          name="enabled"
          onChange={(event) => setMasterEnabled(event.target.checked)}
          type="checkbox"
        />
      </label>

      <div className="grid gap-3 lg:grid-cols-2">
        {eventDefinitions.map((event) => {
          const value = initialValue[event.key];
          return (
            <div
              className={cn(
                "rounded-xl border p-4 transition-colors",
                masterEnabled ? "bg-card" : "bg-muted/30 opacity-70",
              )}
              key={event.key}
            >
              <label className="flex cursor-pointer items-start gap-3">
                <input
                  className="mt-1 size-4 accent-primary"
                  defaultChecked={value.enabled}
                  name={event.enabledName}
                  type="checkbox"
                />
                <span>
                  <span className="block text-sm font-semibold">
                    {event.label}
                  </span>
                  <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                    {event.description}
                  </span>
                </span>
              </label>
              <div className="mt-4">
                <label
                  className="mb-2 block text-xs font-medium"
                  htmlFor={event.templateName}
                >
                  شناسه الگوی ملی‌پیامک
                </label>
                <Input
                  defaultValue={value.templateId ?? ""}
                  dir="ltr"
                  id={event.templateName}
                  inputMode="numeric"
                  name={event.templateName}
                  pattern="\d*"
                  placeholder="مثال: 12345"
                />
              </div>
            </div>
          );
        })}
      </div>

      <Button type="submit">
        <Save className="size-4" />
        ذخیره تنظیمات پیامک
      </Button>
    </ActionForm>
  );
}
