import { CreditCard, LockKeyhole } from "lucide-react";

import { PaymentSettingsPanel } from "@/components/admin/payment-settings-panel";
import { Badge } from "@/components/ui/badge";
import { prisma } from "@/lib/prisma";
import {
  decryptPaymentSetting,
  maskPaymentSetting,
} from "@/lib/payments/settings-crypto";
import { resolveZarinpalMode } from "@/lib/payments/provider-registry";
import { requireAdminCrossTenantAccess, requireRecentAdminVerification } from "@/lib/tenant";

type SearchParams = Promise<{ restaurantId?: string }>;

function defaultCallbackUrl() {
  const origin =
    process.env.APP_URL?.trim() ||
    process.env.AUTH_URL?.trim() ||
    "http://127.0.0.1:3101";
  return `${origin.replace(/\/+$/, "")}/api/payments/webhook`;
}

export default async function AdminPaymentSettingsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const query = await searchParams;
  await requireRecentAdminVerification("/admin/settings/payment");
  await requireAdminCrossTenantAccess(
    query.restaurantId
      ? `Manage payment configuration for restaurant ${query.restaurantId}`
      : "Manage platform and restaurant payment configurations",
  );
  const [platform, restaurants] = await Promise.all([
    prisma.platformSetting.findUnique({
      where: { key: "platform" },
      select: {
        enablePayments: true,
        paymentCallbackUrl: true,
        paymentMerchantId: true,
        zarinpalMode: true,
      },
    }),
    prisma.restaurant.findMany({
      orderBy: { name: "asc" },
      select: { id: true, name: true, slug: true },
    }),
  ]);
  const selectedRestaurant = restaurants.some(
    (item) => item.id === query.restaurantId,
  )
    ? query.restaurantId!
    : null;
  const restaurantSetting = selectedRestaurant
    ? await prisma.restaurantPaymentSetting.findUnique({
        where: { restaurantId: selectedRestaurant },
      })
    : null;

  const platformMerchant =
    decryptPaymentSetting(platform?.paymentMerchantId) ||
    process.env.ZARINPAL_MERCHANT_ID?.trim() ||
    null;
  const customMerchant = decryptPaymentSetting(
    restaurantSetting?.customMerchantId,
  );
  const customApiKey = decryptPaymentSetting(
    restaurantSetting?.customApiKey,
  );

  return (
    <div className="w-full space-y-8">
      <section className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-primary">تنظیمات مالی</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">
            تنظیمات درگاه پرداخت
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
            درگاه پیش‌فرض زرین‌پال و مسیر fallback رستوران‌ها را بدون تغییر در
            جریان پرداخت مدیریت کنید.
          </p>
        </div>
        <Badge className="gap-2 bg-primary/10 text-primary" variant="outline">
          <CreditCard className="size-3.5" />
          Zarinpal
        </Badge>
      </section>

      <div className="flex items-start gap-3 rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
        <LockKeyhole className="mt-0.5 size-4 shrink-0 text-primary" />
        <p className="leading-6">
          اطلاعات محرمانه رمزگذاری‌شده ذخیره می‌شوند و مقدار کامل آن‌ها دوباره
          در رابط کاربری نمایش داده نمی‌شود.
        </p>
      </div>

      <PaymentSettingsPanel
        key={selectedRestaurant ?? "platform"}
        platform={{
          callbackUrl:
            platform?.paymentCallbackUrl?.trim() ||
            process.env.PAYMENT_CALLBACK_URL?.trim() ||
            defaultCallbackUrl(),
          enabled: platform?.enablePayments !== false,
          merchantConfigured: Boolean(platformMerchant),
          merchantMask: maskPaymentSetting(platformMerchant),
          mode: resolveZarinpalMode(platform?.zarinpalMode),
        }}
        restaurant={
          selectedRestaurant
            ? {
                apiKeyConfigured: Boolean(customApiKey),
                apiKeyMask: maskPaymentSetting(customApiKey),
                customGatewayEnabled:
                  restaurantSetting?.customGatewayEnabled ?? false,
                merchantConfigured: Boolean(customMerchant),
                merchantMask: maskPaymentSetting(customMerchant),
              }
            : null
        }
        restaurants={restaurants}
        selectedRestaurantId={selectedRestaurant}
      />
    </div>
  );
}
