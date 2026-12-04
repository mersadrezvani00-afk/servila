import Link from "next/link";
import { ArrowRight, Eye, Save, Trash2 } from "lucide-react";

import { ConfirmSubmitButton } from "@/components/admin/confirm-submit-button";
import { FlashBanner } from "@/components/admin/flash-banner";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CurrencySelect } from "@/components/ui/currency-select";
import { ImageUploadField } from "@/components/ui/image-upload-field";
import { Input } from "@/components/ui/input";
import { PersianDatePicker } from "@/components/ui/persian-date-picker";
import { Label } from "@/components/ui/label";
import { formatDisplayLabel, formatLocalizedDate, formatLocalizedDateTime, formatLocalizedNumber, formatMoneyFromMinorUnits } from "@/lib/localization";
import { prisma } from "@/lib/prisma";
import { requireAdminCrossTenantAccess } from "@/lib/tenant";
import { openRestaurantWorkspace } from "../workspace-actions";
import {
  cancelSubscription,
  deleteRestaurant,
  reactivateSubscription,
  saveRestaurant,
  saveRestaurantAccess,
  saveRestaurantSubscription,
  setRestaurantStatus,
  removeRestaurantAccess,
  extendSubscription,
} from "../../actions";

type PageParams = Promise<{ id: string }>;
type SearchParams = Promise<{ flashType?: "success" | "error" | "info"; flashMessage?: string }>;

export default async function AdminRestaurantDetailPage({
  params,
  searchParams,
}: {
  params: PageParams;
  searchParams: SearchParams;
}) {
  const { id } = await params;
  await requireAdminCrossTenantAccess(
    `View and manage restaurant ${id} from the admin panel`,
  );
  const flash = await searchParams;

  const [restaurant, plans, allUsers, recentLogs] = await Promise.all([
    prisma.restaurant.findUniqueOrThrow({
      where: { id },
      include: {
        users: {
          orderBy: [{ role: "asc" }, { createdAt: "asc" }],
          include: {
            user: { select: { id: true, name: true, email: true, role: true, isActive: true } },
          },
        },
        categories: { select: { id: true, name: true } },
        menuItems: { select: { id: true, name: true } },
        tables: { select: { id: true, name: true, code: true, status: true } },
        orders: {
          orderBy: { createdAt: "desc" },
          take: 10,
          include: {
            items: { select: { id: true, quantity: true, itemNameSnapshot: true } },
            table: { select: { name: true, code: true } },
          },
        },
        payments: {
          orderBy: { createdAt: "desc" },
          take: 10,
        },
        subscriptions: {
          orderBy: { createdAt: "desc" },
          include: { plan: true },
        },
        themeSetting: true,
      },
    }),
    prisma.subscriptionPlan.findMany({
      orderBy: { createdAt: "desc" },
      where: { isActive: true },
    }),
    prisma.user.findMany({
      orderBy: { name: "asc" },
      select: { id: true, name: true, email: true, isActive: true },
    }),
    prisma.auditLog.findMany({
      where: { restaurantId: id },
      orderBy: { createdAt: "desc" },
      take: 12,
      include: { actor: { select: { name: true, email: true } } },
    }),
  ]);

  const currentSubscription = restaurant.subscriptions.find((subscription) =>
    ["TRIALING", "ACTIVE", "PAST_DUE"].includes(subscription.status),
  ) ?? restaurant.subscriptions[0];
  const currentPlan = currentSubscription?.plan ?? null;
  const teamMembers = restaurant.users;
  const warnings = getPlanWarnings(restaurant, currentPlan);
  const totalRevenueInCents = restaurant.payments.filter((payment) => payment.status === "SUCCEEDED").reduce((sum, payment) => sum + payment.amountInCents, 0);
  const successfulOrders = restaurant.orders.filter((order) => order.status !== "CANCELLED").length;
  const completedPayments = restaurant.payments.filter((payment) => payment.status === "SUCCEEDED").length;
  const categoryCount = restaurant.categories.length;
  const menuItemCount = restaurant.menuItems.length;
  const tableCount = restaurant.tables.length;

  const availableUsers = allUsers.filter((user) => !teamMembers.some((membership) => membership.user.id === user.id));

  return (
    <div className="space-y-8">
      <FlashBanner type={flash.flashType} message={flash.flashMessage} />

      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-primary">جزئیات رستوران</p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight">{restaurant.name}</h1>
            <p className="mt-2 text-muted-foreground">/{restaurant.slug}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {restaurant.status === "ACTIVE" ? (
              <form action={openRestaurantWorkspace.bind(null, restaurant.id, { page: "overview" })}>
                <Button className="min-h-11" type="submit" variant="outline">
                  <ArrowRight aria-hidden="true" className="size-4" /> ورود به فضای کاری
                </Button>
              </form>
            ) : null}
            <Button asChild variant="outline">
              <Link href={`/m/${restaurant.slug}/main`} target="_blank">
                <Eye className="size-4" /> Open public menu
              </Link>
            </Button>
          </div>
        </div>

        {warnings.length > 0 ? (
          <div className="rounded-2xl border border-warning-border bg-warning-muted p-4 text-sm text-warning">
            Plan limit warning: {warnings.join(" · ")}
          </div>
        ) : null}

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <Stat label="دسته‌بندی‌ها" value={categoryCount} />
          <Stat label="آیتم‌های منو" value={menuItemCount} />
          <Stat label="میزها" value={tableCount} />
          <Stat label="اعضای تیم" value={teamMembers.length} />
          <Stat label="سفارش‌ها" value={restaurant.orders.length} />
          <Stat label="درآمد" value={totalRevenueInCents} currency currencyCode={restaurant.currency} />
          <Stat label="پرداخت‌های موفق" value={completedPayments} />
          <Stat label="سفارش‌های فعال" value={successfulOrders} />
        </div>
      </section>

      <section className="grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
        <Card>
          <CardHeader>
            <CardTitle>پروفایل رستوران</CardTitle>
            <CardDescription>پروفایل مستاجر و وضعیت پلتفرم را ویرایش کنید.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <ActionForm action={saveRestaurant} className="grid gap-4 md:grid-cols-2">
              <input name="id" type="hidden" value={restaurant.id} />
              <input name="returnTo" type="hidden" value={`/admin/restaurants/${restaurant.id}`} />
              <Field label="Name" name="name" defaultValue={restaurant.name} />
              <Field label="Slug" name="slug" defaultValue={restaurant.slug} />
              <CurrencySelect defaultValue={restaurant.currency} id="restaurant-currency" label="Currency" />
              <Field label="Locale" name="locale" defaultValue={restaurant.locale} />
              <Field label="Timezone" name="timezone" defaultValue={restaurant.timezone} />
              <div className="space-y-2">
                <Label htmlFor="status">وضعیت</Label>
                <select className="h-9 w-full rounded-md border bg-background px-3 text-sm" defaultValue={restaurant.status} id="status" name="status">
                  <option value="ACTIVE">فعال</option>
                  <option value="SUSPENDED">تعلیق‌شده</option>
                  <option value="ARCHIVED">آرشیوشده</option>
                </select>
              </div>
              <div className="md:col-span-2 space-y-2">
                <Label htmlFor="description">توضیحات</Label>
                <textarea className="min-h-24 w-full rounded-md border bg-background px-3 py-2 text-sm" defaultValue={restaurant.description ?? ""} id="description" name="description" />
              </div>
              <Field label="Phone" name="phone" defaultValue={restaurant.phone ?? ""} />
              <Field label="Address" name="address" defaultValue={restaurant.address ?? ""} />
              <ImageUploadField label="Logo" name="logoUrl" defaultValue={restaurant.logoUrl} restaurantSlug={restaurant.slug} />
              <ImageUploadField label="Cover" name="coverUrl" defaultValue={restaurant.coverUrl} restaurantSlug={restaurant.slug} />
              <div className="md:col-span-2">
                <Button type="submit">
                  <Save className="size-4" /> Save restaurant
                </Button>
              </div>
            </ActionForm>

            <div className="space-y-2">
              <Label>عملیات سریع وضعیت</Label>
              <div className="flex flex-wrap gap-2">
                {restaurant.status !== "ACTIVE" ? (
                  <ActionForm action={setRestaurantStatus}>
                    <input name="id" type="hidden" value={restaurant.id} />
                    <input name="returnTo" type="hidden" value={`/admin/restaurants/${restaurant.id}`} />
                    <input name="status" type="hidden" value="ACTIVE" />
                    <ConfirmSubmitButton
                      confirmMessage={`Reactivate ${restaurant.name}? The restaurant will return to active status.`}
                      confirmTitle="Reactivate restaurant"
                      variant="secondary"
                    >
                      Reactivate
                    </ConfirmSubmitButton>
                  </ActionForm>
                ) : null}
                <ActionForm action={setRestaurantStatus}>
                  <input name="id" type="hidden" value={restaurant.id} />
                  <input name="returnTo" type="hidden" value={`/admin/restaurants/${restaurant.id}`} />
                  <input name="status" type="hidden" value="SUSPENDED" />
                  <ConfirmSubmitButton
                    confirmMessage={`Suspend ${restaurant.name}? Staff access will pause until restored.`}
                    confirmTitle="Suspend restaurant"
                    variant="outline"
                  >
                    Suspend
                  </ConfirmSubmitButton>
                </ActionForm>
                <ActionForm action={setRestaurantStatus}>
                  <input name="id" type="hidden" value={restaurant.id} />
                  <input name="returnTo" type="hidden" value={`/admin/restaurants/${restaurant.id}`} />
                  <input name="status" type="hidden" value="ARCHIVED" />
                  <ConfirmSubmitButton
                    confirmMessage={`Archive ${restaurant.name}? This hides it from active operations.`}
                    confirmTitle="Archive restaurant"
                    variant="ghost"
                  >
                    Archive
                  </ConfirmSubmitButton>
                </ActionForm>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <ActionForm action={deleteRestaurant}>
                <input name="id" type="hidden" value={restaurant.id} />
                <input name="returnTo" type="hidden" value="/admin/restaurants" />
                <ConfirmSubmitButton
                  confirmMessage={`Delete ${restaurant.name}? This cannot be undone.`}
                  variant="ghost"
                >
                  <Trash2 className="size-4" /> Delete restaurant
                </ConfirmSubmitButton>
              </ActionForm>
            </div>
          </CardContent>
        </Card>

        <Card id="subscription">
          <CardHeader>
            <CardTitle>مدیریت اشتراک</CardTitle>
            <CardDescription>پلن را اختصاص دهید و تاریخ‌های چرخه عمر اشتراک را پیگیری کنید.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-2xl border bg-muted/20 p-4 text-sm">
              <p className="font-medium">{currentPlan?.name ?? "No active plan"}</p>
              <p className="mt-1 text-muted-foreground">
                {currentSubscription
                  ? `${formatDisplayLabel(currentSubscription.status)} · ${formatLocalizedDate(currentSubscription.currentPeriodStart)} → ${formatLocalizedDate(currentSubscription.currentPeriodEnd)}`
                  : "Create or assign a subscription below."}
              </p>
            </div>

            <ActionForm action={saveRestaurantSubscription} className="grid gap-4">
              <input name="restaurantId" type="hidden" value={restaurant.id} />
              <input name="returnTo" type="hidden" value={`/admin/restaurants/${restaurant.id}`} />
              <div className="space-y-2">
                <Label htmlFor="planId">پلن</Label>
                <select className="h-9 w-full rounded-md border bg-background px-3 text-sm" defaultValue={currentSubscription?.planId ?? ""} id="planId" name="planId">
                  <option value="">انتخاب پلن</option>
                  {plans.map((plan) => (
                    <option key={plan.id} value={plan.id}>
                      {plan.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="subscription-status">وضعیت</Label>
                <select className="h-9 w-full rounded-md border bg-background px-3 text-sm" defaultValue={currentSubscription?.status ?? "ACTIVE"} id="subscription-status" name="status">
                  <option value="TRIALING">دوره آزمایشی</option>
                  <option value="ACTIVE">فعال</option>
                  <option value="PAST_DUE">معوق</option>
                  <option value="CANCELLED">لغوشده</option>
                  <option value="EXPIRED">منقضی‌شده</option>
                </select>
              </div>
              <Field label="شروع دورهٔ اشتراک" name="currentPeriodStart" defaultValue={toDateInput(currentSubscription?.currentPeriodStart)} type="date" />
              <Field label="پایان دورهٔ اشتراک" name="currentPeriodEnd" defaultValue={toDateInput(currentSubscription?.currentPeriodEnd)} type="date" />
              <Field label="پایان دورهٔ آزمایشی" name="trialEndsAt" defaultValue={toDateInput(currentSubscription?.trialEndsAt)} type="date" />
              <Field label="تاریخ لغو" name="cancelledAt" defaultValue={toDateInput(currentSubscription?.cancelledAt)} type="date" />
              <Button type="submit">ذخیره اشتراک</Button>
            </ActionForm>

            {currentSubscription ? (
              <div className="flex flex-wrap gap-2">
                <ActionForm action={extendSubscription}>
                  <input name="id" type="hidden" value={currentSubscription.id} />
                  <input name="returnTo" type="hidden" value={`/admin/restaurants/${restaurant.id}`} />
                  <input name="currentPeriodEnd" type="hidden" value={toDateInput(addDays(new Date(currentSubscription.currentPeriodEnd), 30))} />
                  <ConfirmSubmitButton confirmMessage="Extend this subscription by 30 days?" confirmTitle="Extend subscription" variant="outline">
                    Extend 30 days
                  </ConfirmSubmitButton>
                </ActionForm>
                <ActionForm action={cancelSubscription}>
                  <input name="id" type="hidden" value={currentSubscription.id} />
                  <input name="returnTo" type="hidden" value={`/admin/restaurants/${restaurant.id}`} />
                  <ConfirmSubmitButton confirmMessage="Cancel this subscription now?" confirmTitle="Cancel subscription" variant="ghost">
                    Cancel
                  </ConfirmSubmitButton>
                </ActionForm>
                <ActionForm action={reactivateSubscription}>
                  <input name="id" type="hidden" value={currentSubscription.id} />
                  <input name="returnTo" type="hidden" value={`/admin/restaurants/${restaurant.id}`} />
                  <ConfirmSubmitButton confirmMessage="Reactivate this subscription?" confirmTitle="Reactivate subscription" variant="secondary">
                    Reactivate
                  </ConfirmSubmitButton>
                </ActionForm>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>دسترسی تیم</CardTitle>
            <CardDescription>مالکان و کارکنان اختصاص‌داده‌شده به این رستوران.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {teamMembers.length > 0 ? (
              teamMembers.map((membership) => (
                <div className="rounded-2xl border bg-card p-4" key={membership.id}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-medium">{membership.user.name ?? membership.user.email}</p>
                      <p className="text-sm text-muted-foreground">{membership.user.email}</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Badge variant="outline">{formatDisplayLabel(membership.role)}</Badge>
                      <Badge variant={membership.user.isActive ? "default" : "outline"}>
                        {membership.user.isActive ? "Active" : "Inactive"}
                      </Badge>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <ActionForm action={saveRestaurantAccess} className="flex flex-wrap items-end gap-2">
                      <input name="id" type="hidden" value={membership.id} />
                      <input name="userId" type="hidden" value={membership.user.id} />
                      <input name="restaurantId" type="hidden" value={restaurant.id} />
                      <input name="returnTo" type="hidden" value={`/admin/restaurants/${restaurant.id}`} />
                      <select className="h-9 rounded-md border bg-background px-3 text-sm" defaultValue={membership.role} name="role">
                        <option value="RESTAURANT_OWNER">مالک رستوران</option>
                        <option value="STAFF">کارمند</option>
                        <option value="KITCHEN_STAFF">کارمند آشپزخانه</option>
                      </select>
                      <label className="flex items-center gap-2 text-sm">
                        <input defaultChecked={membership.isActive} name="isActive" type="checkbox" />
                        Active
                      </label>
                      <Button size="sm" type="submit">
                        Save
                      </Button>
                    </ActionForm>
                    <ActionForm action={removeRestaurantAccess}>
                      <input name="id" type="hidden" value={membership.id} />
                      <input name="returnTo" type="hidden" value={`/admin/restaurants/${restaurant.id}`} />
                      <ConfirmSubmitButton
                        confirmMessage={`دسترسی ${membership.user.email} از این رستوران حذف شود؟`}
                        confirmTitle="حذف دسترسی"
                        size="sm"
                        variant="ghost"
                      >
                        حذف دسترسی
                      </ConfirmSubmitButton>
                    </ActionForm>
                  </div>
                </div>
              ))
            ) : (
              <EmptyState title="عضو تیمی وجود ندارد" description="مالکان و کارکنان را از همین صفحه اختصاص دهید." />
            )}

            <Card className="border-dashed bg-muted/20">
              <CardHeader>
                <CardTitle className="text-base">افزودن مالک یا کارمند</CardTitle>
                <CardDescription>یک کاربر پلتفرم را به این رستوران اختصاص دهید.</CardDescription>
              </CardHeader>
              <CardContent>
                <ActionForm action={saveRestaurantAccess} className="grid gap-4 md:grid-cols-2">
                  <input name="restaurantId" type="hidden" value={restaurant.id} />
                  <input name="returnTo" type="hidden" value={`/admin/restaurants/${restaurant.id}`} />
                  <div className="space-y-2">
                    <Label htmlFor="userId">کاربر</Label>
                    <select className="h-9 w-full rounded-md border bg-background px-3 text-sm" id="userId" name="userId">
                      {availableUsers.map((user) => (
                        <option key={user.id} value={user.id}>
                          {user.name ?? user.email} · {user.email}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="access-role">نقش</Label>
                    <select className="h-9 w-full rounded-md border bg-background px-3 text-sm" defaultValue="STAFF" id="access-role" name="role">
                      <option value="RESTAURANT_OWNER">مالک رستوران</option>
                      <option value="STAFF">کارمند</option>
                      <option value="KITCHEN_STAFF">کارمند آشپزخانه</option>
                    </select>
                  </div>
                  <label className="flex items-center gap-2 text-sm md:col-span-2">
                    <input defaultChecked name="isActive" type="checkbox" />
                    فعال
                  </label>
                  <div className="md:col-span-2">
                    <Button type="submit">افزودن دسترسی</Button>
                  </div>
                </ActionForm>
              </CardContent>
            </Card>
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>مصرف در برابر محدودیت پلن</CardTitle>
              <CardDescription>مصرف فعلی نسبت به اشتراک فعال.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3">
              <UsageRow label="دسته‌بندی‌ها" used={categoryCount} limit={currentPlan?.maxCategories} />
              <UsageRow label="آیتم‌های منو" used={menuItemCount} limit={currentPlan?.maxMenuItems} />
              <UsageRow label="میزها" used={tableCount} limit={currentPlan?.maxTables} />
              <UsageRow label="کاربران تیم" used={teamMembers.length} limit={currentPlan?.maxStaffUsers} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>سفارش‌های اخیر</CardTitle>
              <CardDescription>آخرین فعالیت سفارش‌های این مستاجر.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {restaurant.orders.length > 0 ? (
                restaurant.orders.map((order) => (
                  <div className="rounded-2xl border bg-card p-4" key={order.id}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="font-medium">سفارش #{order.orderNumber}</p>
                        <p className="text-sm text-muted-foreground">
                          {order.table ? `میز ${order.table.name}` : "بدون میز"} · {formatDisplayLabel(order.status)}
                        </p>
                      </div>
                      <Badge variant="outline">{formatLocalizedDate(order.createdAt)}</Badge>
                    </div>
                    <p className="mt-2 text-sm text-muted-foreground">{formatLocalizedNumber(order.items.length)} آیتم</p>
                  </div>
                ))
              ) : (
                <EmptyState title="سفارشی وجود ندارد" description="بعد از استفاده مشتریان از منو، تاریخچه سفارش‌ها نمایش داده می‌شود." />
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>پرداخت‌های اخیر</CardTitle>
              <CardDescription>رکوردهای پرداخت متصل به این رستوران.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {restaurant.payments.length > 0 ? (
                restaurant.payments.map((payment) => (
                  <div className="rounded-2xl border bg-card p-4" key={payment.id}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="font-medium">
                          {formatMoneyFromMinorUnits(payment.amountInCents, { currency: payment.currency })}
                        </p>
                        <p className="text-sm text-muted-foreground">
                          {formatDisplayLabel(payment.provider)} · {formatDisplayLabel(payment.status)}
                        </p>
                      </div>
                      <Badge variant="outline">{formatLocalizedDate(payment.createdAt)}</Badge>
                    </div>
                  </div>
                ))
              ) : (
                <EmptyState title="پرداختی وجود ندارد" description="بعد از ذخیره رویدادهای صورتحساب، پرداخت‌ها نمایش داده می‌شوند." />
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>تاریخچه فعالیت</CardTitle>
              <CardDescription>آخرین رکوردهای audit برای این رستوران.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {recentLogs.length > 0 ? (
                recentLogs.map((log) => (
                  <div className="rounded-2xl border bg-card p-4" key={log.id}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="font-medium">{log.action}</p>
                        <p className="text-sm text-muted-foreground">
                          {log.actor?.name ?? log.actor?.email ?? "سیستم"} · {formatLocalizedDateTime(log.createdAt)}
                        </p>
                      </div>
                      <Badge variant="outline">{log.entityType}</Badge>
                    </div>
                  </div>
                ))
              ) : (
                <EmptyState title="فعالیتی وجود ندارد" description="عملیات انجام‌شده در این بخش به‌صورت خودکار ثبت می‌شود." />
              )}
            </CardContent>
          </Card>
        </div>
      </section>
    </div>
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
  type?: "text" | "date";
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={name}>{label}</Label>
      {type === "date" ? <PersianDatePicker defaultValue={defaultValue} id={name} name={name} aria-label={label} /> : <Input defaultValue={defaultValue} id={name} name={name} type={type} />}
    </div>
  );
}

function UsageRow({
  label,
  used,
  limit,
}: {
  label: string;
  used: number;
  limit: number | null | undefined;
}) {
  const percentage = limit ? Math.min((used / limit) * 100, 100) : 100;
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-sm">
        <span className="font-medium">{label}</span>
        <span className="text-muted-foreground">
          {used}
          {limit ? ` / ${limit}` : " / ∞"}
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-primary" style={{ width: `${percentage}%` }} />
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  currency,
  currencyCode,
}: {
  label: string;
  value: number;
  currency?: boolean;
  currencyCode?: string;
}) {
  return (
    <Card>
      <CardContent className="p-5">
        <p className="text-2xl font-semibold">
          {currency ? formatMoneyFromMinorUnits(value, { currency: currencyCode }) : formatLocalizedNumber(value)}
        </p>
        <p className="text-sm text-muted-foreground">{label}</p>
      </CardContent>
    </Card>
  );
}

function EmptyState({ title, description }: { title: string; description: string }) {
  return (
    <div className="rounded-2xl border border-dashed p-6 text-center">
      <p className="font-medium">{title}</p>
      <p className="mt-2 text-sm text-muted-foreground">{description}</p>
    </div>
  );
}

function getPlanWarnings(
  restaurant: {
    categories: { id: string }[];
    menuItems: { id: string }[];
    tables: { id: string }[];
    users: { id: string }[];
  },
  plan?: {
    maxCategories: number | null;
    maxMenuItems: number | null;
    maxTables: number | null;
    maxStaffUsers: number | null;
  } | null,
) {
  if (!plan) return [];
  const warnings: string[] = [];
  if (plan.maxCategories !== null && restaurant.categories.length > plan.maxCategories) warnings.push(`دسته‌بندی‌ها از سقف ${plan.maxCategories} بیشتر شده‌اند`);
  if (plan.maxMenuItems !== null && restaurant.menuItems.length > plan.maxMenuItems) warnings.push(`آیتم‌های منو از سقف ${plan.maxMenuItems} بیشتر شده‌اند`);
  if (plan.maxTables !== null && restaurant.tables.length > plan.maxTables) warnings.push(`میزها از سقف ${plan.maxTables} بیشتر شده‌اند`);
  if (plan.maxStaffUsers !== null && restaurant.users.length > plan.maxStaffUsers) warnings.push(`کارکنان از سقف ${plan.maxStaffUsers} بیشتر شده‌اند`);
  return warnings;
}

function toDateInput(value?: Date | null) {
  if (!value) return "";
  return new Date(value).toISOString().slice(0, 10);
}

function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}
