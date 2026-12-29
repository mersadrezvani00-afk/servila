import {planEntitlementWhere} from "@/lib/subscriptions";
import { Layers3, Plus, Trash2 } from "lucide-react";

import { ConfirmSubmitButton } from "@/components/admin/confirm-submit-button";
import { FlashBanner } from "@/components/admin/flash-banner";
import { ActionDrawer } from "@/components/ui/action-drawer";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CurrencySelect } from "@/components/ui/currency-select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatBooleanLabel, formatDisplayLabel, formatLocalizedNumber, formatMoneyFromMinorUnits } from "@/lib/localization";
import { prisma } from "@/lib/prisma";
import { requireAdminCrossTenantAccess } from "@/lib/tenant";
import { deleteSubscriptionPlan, saveSubscriptionPlan } from "../actions";

type SearchParams = Promise<{ flashType?: "success" | "error" | "info"; flashMessage?: string }>;

export default async function AdminSubscriptionPlansPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  await requireAdminCrossTenantAccess(
    "View subscriptions across restaurants for plan administration",
  );
  const flash = await searchParams;

  const [plans, subscriptions] = await Promise.all([
    prisma.subscriptionPlan.findMany({
      orderBy: { createdAt: "desc" },
    }),
    prisma.subscription.findMany({
      where: { ...planEntitlementWhere() },
      select: { planId: true, restaurantId: true, status: true },
    }),
  ]);

  const planUsage = subscriptions.reduce<Record<string, { restaurants: Set<string>; subscriptions: number }>>((accumulator, subscription) => {
    if (!accumulator[subscription.planId]) {
      accumulator[subscription.planId] = { restaurants: new Set<string>(), subscriptions: 0 };
    }
    accumulator[subscription.planId].subscriptions += 1;
    accumulator[subscription.planId].restaurants.add(subscription.restaurantId);
    return accumulator;
  }, {});

  const total = plans.length;
  const activePlans = plans.filter((plan) => plan.isActive).length;
  const inactivePlans = plans.filter((plan) => !plan.isActive).length;

  return (
    <div className="w-full space-y-8">
      <FlashBanner type={flash.flashType} message={flash.flashMessage} />
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-primary">پلن‌ها</p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight">مدیریت پلن‌های اشتراک</h1>
            <p className="mt-2 text-muted-foreground">
              سطح‌ها، محدودیت‌ها، امکانات و میزان استفاده فعلی را مدیریت کنید.
            </p>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <Stat label="کل پلن‌ها" value={total} />
          <Stat label="پلن‌های فعال" value={activePlans} />
          <Stat label="پلن‌های غیرفعال" value={inactivePlans} />
          <Stat label="اشتراک‌های روی پلن‌ها" value={subscriptions.length} />
        </div>

        <Card>
          <CardHeader>
            <CardTitle>ایجاد پلن</CardTitle>
            <CardDescription>پلنی جدید با محدودیت‌ها و امکانات تعریف کنید.</CardDescription>
          </CardHeader>
          <CardContent>
            <PlanForm />
          </CardContent>
        </Card>
      </section>

      <section className="rounded-3xl border bg-card">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y">
            <thead className="bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-3">پلن</th>
                <th className="px-4 py-3">قیمت</th>
                <th className="px-4 py-3">استفاده</th>
                <th className="px-4 py-3">امکانات</th>
                <th className="px-4 py-3">وضعیت</th>
                <th className="px-4 py-3 text-left">عملیات</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {plans.length > 0 ? (
                plans.map((plan) => {
                  const usage = planUsage[plan.id];
                  return (
                    <tr key={plan.id} className="align-top hover:bg-muted/20">
                      <td className="px-4 py-4">
                        <div className="space-y-1">
                          <p className="font-medium">{plan.name}</p>
                          <p className="text-sm text-muted-foreground">{plan.slug}</p>
                          <p className="text-xs text-muted-foreground">{plan.description ?? "بدون توضیحات"}</p>
                        </div>
                      </td>
                      <td className="px-4 py-4">
                        <p className="font-medium">
                          {formatMoneyFromMinorUnits(plan.priceInCents, { currency: plan.currency })}
                        </p>
                        <p className="text-sm text-muted-foreground">{formatDisplayLabel(plan.interval)}</p>
                      </td>
                      <td className="px-4 py-4 text-sm text-muted-foreground">
                        <div className="grid gap-1">
                          <span>{formatLocalizedNumber(usage?.restaurants.size ?? 0)} رستوران</span>
                          <span>{formatLocalizedNumber(usage?.subscriptions ?? 0)} اشتراک</span>
                          <span>{plan.maxRestaurants ? formatLocalizedNumber(plan.maxRestaurants) : "∞"} حداکثر رستوران</span>
                          <span>{plan.maxMenuItems ? formatLocalizedNumber(plan.maxMenuItems) : "∞"} حداکثر آیتم</span>
                        </div>
                      </td>
                      <td className="px-4 py-4 text-sm text-muted-foreground">
                        <div className="grid gap-1">
                          <span>مدیریت منو: {formatBooleanLabel(plan.allowMenuManagement)}</span>
                          <span>QR: {formatBooleanLabel(plan.allowQRCode)}</span>
                          <span>سفارش‌گیری: {formatBooleanLabel(plan.allowOrdering)}</span>
                          <span>مدیریت میزها: {formatBooleanLabel(plan.allowTableManagement)}</span>
                          <span>پرداخت آنلاین: {formatBooleanLabel(plan.allowPayments)}</span>
                          <span>قالب: {formatBooleanLabel(plan.allowCustomTheme)}</span>
                          <span>منوی چندزبانه · {formatBooleanLabel(plan.allowMultiLanguage)}</span>
                          <span>دامنه: {formatBooleanLabel(plan.allowCustomDomain)}</span>
                          <span>تحلیل‌گر: {formatBooleanLabel(plan.allowAnalytics)}</span>
                          <span>حساب کارکنان: {formatBooleanLabel(plan.allowStaffAccounts)}</span>
                          <span>پیامک: {formatBooleanLabel(plan.smsEnabled)}</span>
                          <span>
                            سقف پیامک ماهانه:{" "}
                            {plan.smsLimitPerMonth
                              ? formatLocalizedNumber(plan.smsLimitPerMonth)
                              : "∞"}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-4">
                        <Badge variant={plan.isActive ? "default" : "outline"}>{plan.isActive ? "فعال" : "غیرفعال"}</Badge>
                      </td>
                      <td className="px-4 py-4 text-right">
                        <ActionDrawer
                          description="محدودیت‌ها، امکانات و وضعیت پلن"
                          status={<Badge variant={plan.isActive ? "default" : "outline"}>{plan.isActive ? "فعال" : "غیرفعال"}</Badge>}
                          title={`ویرایش ${plan.name}`}
                          trigger={<Layers3 className="size-4" />}
                          triggerSize="icon"
                          triggerVariant="outline"
                        >
                          <div className="space-y-6">
                            <PlanForm plan={plan} />
                            <div className="border-t border-border pt-5">
                              <ActionForm action={deleteSubscriptionPlan}>
                                <input name="id" type="hidden" value={plan.id} />
                                <input name="returnTo" type="hidden" value="/admin/subscription-plans" />
                                <ConfirmSubmitButton
                                  className="w-full justify-start text-destructive hover:bg-destructive-muted"
                                  confirmMessage={`پلن ${plan.name} حذف شود؟ فقط پلن‌های بدون استفاده قابل حذف هستند.`}
                                  confirmTitle="حذف پلن"
                                  variant="ghost"
                                >
                                  <Trash2 className="size-4" /> حذف پلن
                                </ConfirmSubmitButton>
                              </ActionForm>
                            </div>
                          </div>
                        </ActionDrawer>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td className="px-4 py-10 text-center text-sm text-muted-foreground" colSpan={6}>
                    هنوز پلنی ایجاد نشده است.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function PlanForm({
  plan,
}: {
  plan?: {
    id: string;
    name: string;
    slug: string;
    description: string | null;
    priceInCents: number;
    currency: string;
    interval: "MONTHLY" | "YEARLY";
    publiclyListed: boolean;
    signupTrialDays: number;
    maxRestaurants: number | null;
    maxCategories: number | null;
    maxMenuItems: number | null;
    maxTables: number | null;
    maxStaffUsers: number | null;
    maxImages: number | null;
    allowMenuManagement: boolean;
    allowQRCode: boolean;
    allowOrdering: boolean;
    allowTableManagement: boolean;
    allowPayments: boolean;
    allowCustomTheme: boolean;
    allowMultiLanguage: boolean;
    allowCustomDomain: boolean;
    allowAnalytics: boolean;
    allowStaffAccounts: boolean;
    smsEnabled: boolean;
    smsLimitPerMonth: number | null;
    isActive: boolean;
  };
}) {
  return (
    <ActionForm action={saveSubscriptionPlan} className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      <input name="id" type="hidden" value={plan?.id ?? ""} />
      <input name="returnTo" type="hidden" value="/admin/subscription-plans" />
      <Field label="نام" name="name" defaultValue={plan?.name} />
      <Field label="اسلاگ" name="slug" defaultValue={plan?.slug} />
      <Field label="مبلغ قیمت" name="priceInCents" defaultValue={plan?.priceInCents.toString() ?? "0"} type="number" />
      <CurrencySelect
        defaultValue={plan?.currency ?? "TOMAN"}
        id={`plan-currency-${plan?.id ?? "new"}`}
        label="واحد پول"
      />
      <SelectField
        label="بازه صورتحساب"
        name="interval"
        options={["MONTHLY", "YEARLY"]}
        value={plan?.interval ?? "MONTHLY"}
      />
      <Field label="حداکثر رستوران" name="maxRestaurants" defaultValue={plan?.maxRestaurants?.toString()} type="number" />
      <div className="space-y-2">
        <Label htmlFor={`signup-trial-${plan?.id ?? "new"}`}>مدت آزمایشی ثبت‌نام (روز)</Label>
        <Input id={`signup-trial-${plan?.id ?? "new"}`} name="signupTrialDays" type="number" min={0} max={90} defaultValue={plan?.signupTrialDays ?? 0} />
        <p className="text-xs leading-5 text-muted-foreground">۰ یعنی غیرفعال. این دوره زمانی شروع می‌شود که پلن، پیش‌فرض ثبت‌نام جدید باشد.</p>
      </div>
      <Field label="حداکثر دسته‌بندی" name="maxCategories" defaultValue={plan?.maxCategories?.toString()} type="number" />
      <Field label="حداکثر آیتم منو" name="maxMenuItems" defaultValue={plan?.maxMenuItems?.toString()} type="number" />
      <Field label="حداکثر میز" name="maxTables" defaultValue={plan?.maxTables?.toString()} type="number" />
      <Field label="حداکثر کاربر تیم" name="maxStaffUsers" defaultValue={plan?.maxStaffUsers?.toString()} type="number" />
      <Field label="حداکثر تصویر" name="maxImages" defaultValue={plan?.maxImages?.toString()} type="number" />
      <Field label="سقف پیامک در ماه" name="smsLimitPerMonth" defaultValue={plan?.smsLimitPerMonth?.toString()} type="number" />
      <div className="md:col-span-2 xl:col-span-3 space-y-2">
        <Label htmlFor={`description-${plan?.id ?? "new"}`}>توضیحات</Label>
        <textarea
          className="min-h-24 w-full rounded-md border bg-background px-3 py-2 text-sm"
          defaultValue={plan?.description ?? ""}
          id={`description-${plan?.id ?? "new"}`}
          name="description"
        />
      </div>
      <div className="flex flex-wrap gap-4 md:col-span-2 xl:col-span-3">
        <CheckboxField label="اجازه مدیریت منو" name="allowMenuManagement" defaultChecked={plan?.allowMenuManagement ?? true} />
        <CheckboxField label="اجازه QR" name="allowQRCode" defaultChecked={plan?.allowQRCode ?? true} />
        <CheckboxField label="اجازه سفارش‌گیری" name="allowOrdering" defaultChecked={plan?.allowOrdering ?? true} />
        <CheckboxField label="اجازه مدیریت میزها" name="allowTableManagement" defaultChecked={plan?.allowTableManagement ?? true} />
        <CheckboxField label="اجازه پرداخت آنلاین" name="allowPayments" defaultChecked={plan?.allowPayments ?? true} />
        <CheckboxField label="اجازه قالب اختصاصی" name="allowCustomTheme" defaultChecked={plan?.allowCustomTheme ?? true} />
        <CheckboxField label="اجازه منوی چندزبانه" name="allowMultiLanguage" defaultChecked={plan?.allowMultiLanguage ?? false} />
        <CheckboxField label="اجازه دامنه اختصاصی" name="allowCustomDomain" defaultChecked={plan?.allowCustomDomain ?? false} />
        <CheckboxField label="اجازه تحلیل‌گر" name="allowAnalytics" defaultChecked={plan?.allowAnalytics ?? false} />
        <CheckboxField label="اجازه حساب کارکنان" name="allowStaffAccounts" defaultChecked={plan?.allowStaffAccounts ?? true} />
        <CheckboxField label="فعال‌سازی پیامک" name="smsEnabled" defaultChecked={plan?.smsEnabled ?? false} />
        <CheckboxField label="فعال" name="isActive" defaultChecked={plan?.isActive ?? true} />
        <CheckboxField label="نمایش در تعرفهٔ عمومی" name="publiclyListed" defaultChecked={plan?.publiclyListed ?? false} />
      </div>
      <div className="md:col-span-2 xl:col-span-3">
        <Button type="submit">
          <Plus className="size-4" /> {plan?.id ? "ذخیره پلن" : "ایجاد پلن"}
        </Button>
      </div>
    </ActionForm>
  );
}

function Field({
  label,
  name,
  defaultValue,
  type = "text",
}: {
  label: string;
  name: string;
  defaultValue?: string;
  type?: string;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={name}>{label}</Label>
      <Input defaultValue={defaultValue} id={name} name={name} type={type} />
    </div>
  );
}

function SelectField({
  label,
  name,
  options,
  value,
}: {
  label: string;
  name: string;
  options: string[];
  value: string;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={name}>{label}</Label>
      <select className="h-9 rounded-md border bg-background px-3 text-sm" defaultValue={value} id={name} name={name}>
        {options.map((option) => (
          <option key={option} value={option}>
            {formatDisplayLabel(option)}
          </option>
        ))}
      </select>
    </div>
  );
}

function CheckboxField({
  label,
  name,
  defaultChecked,
}: {
  label: string;
  name: string;
  defaultChecked: boolean;
}) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input defaultChecked={defaultChecked} name={name} type="checkbox" />
      {label}
    </label>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <Card>
      <CardContent className="p-5">
        <p className="text-2xl font-semibold">{formatLocalizedNumber(value)}</p>
        <p className="text-sm text-muted-foreground">{label}</p>
      </CardContent>
    </Card>
  );
}
