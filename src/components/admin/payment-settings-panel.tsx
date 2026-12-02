"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  Building2,
  CheckCircle2,
  KeyRound,
  Loader2,
  PlugZap,
  Save,
  ShieldCheck,
} from "lucide-react";

import {
  savePlatformPaymentSettings,
  saveRestaurantPaymentSettings,
} from "@/app/admin/settings/payment/actions";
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
import { useToast } from "@/components/ui/toast-provider";

type RestaurantOption = {
  id: string;
  name: string;
  slug: string;
};

type Props = {
  platform: {
    callbackUrl: string;
    enabled: boolean;
    merchantConfigured: boolean;
    merchantMask: string | null;
    mode: "sandbox" | "production";
  };
  restaurant: {
    apiKeyConfigured: boolean;
    apiKeyMask: string | null;
    customGatewayEnabled: boolean;
    merchantConfigured: boolean;
    merchantMask: string | null;
  } | null;
  restaurants: RestaurantOption[];
  selectedRestaurantId: string | null;
};

export function PaymentSettingsPanel({
  platform,
  restaurant,
  restaurants,
  selectedRestaurantId,
}: Props) {
  const router = useRouter();
  const toast = useToast();
  const [platformEnabled, setPlatformEnabled] = useState(platform.enabled);
  const [paymentMode, setPaymentMode] = useState(platform.mode);
  const [customEnabled, setCustomEnabled] = useState(
    restaurant?.customGatewayEnabled ?? false,
  );
  const [savingPlatform, startSavingPlatform] = useTransition();
  const [savingRestaurant, startSavingRestaurant] = useTransition();
  const [testingScope, setTestingScope] = useState<
    "platform" | "restaurant" | null
  >(null);

  function handlePlatformSave(formData: FormData) {
    startSavingPlatform(async () => {
      const result = await savePlatformPaymentSettings({
        callbackUrl: String(formData.get("callbackUrl") ?? ""),
        enabled: platformEnabled,
        merchantId: String(formData.get("platformMerchantId") ?? ""),
        mode: paymentMode,
      });
      if (result.success) {
        toast.success(result.message);
        router.refresh();
      } else {
        toast.error(result.message);
      }
    });
  }

  function handleRestaurantSave(formData: FormData) {
    if (!selectedRestaurantId) return;
    startSavingRestaurant(async () => {
      const result = await saveRestaurantPaymentSettings({
        apiKey: String(formData.get("apiKey") ?? ""),
        customGatewayEnabled: customEnabled,
        merchantId: String(formData.get("restaurantMerchantId") ?? ""),
        restaurantId: selectedRestaurantId,
      });
      if (result.success) {
        toast.success(result.message);
        router.refresh();
      } else {
        toast.error(result.message);
      }
    });
  }

  async function testConnection(scope: "platform" | "restaurant") {
    setTestingScope(scope);
    try {
      const response = await fetch("/api/admin/settings/payment/test", {
        body: JSON.stringify({
          ...(scope === "restaurant" && selectedRestaurantId
            ? { restaurantId: selectedRestaurantId }
            : {}),
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const result = (await response.json()) as {
        message?: string;
        success?: boolean;
      };
      if (response.ok && result.success) {
        toast.success(result.message ?? "اتصال با موفقیت آزمایش شد.");
      } else {
        toast.error(result.message ?? "آزمایش اتصال ناموفق بود.");
      }
    } catch {
      toast.error("ارتباط با سرویس آزمایش درگاه برقرار نشد.");
    } finally {
      setTestingScope(null);
    }
  }

  return (
    <div className="space-y-6">
      <Card className="border-border shadow-sm">
        <CardHeader className="border-b border-border">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <CardTitle className="flex items-center gap-2 text-lg">
                <ShieldCheck className="size-5 text-primary" />
                درگاه پرداخت پلتفرم
              </CardTitle>
              <CardDescription className="mt-2">
                تنظیمات زرین‌پال پیش‌فرض برای سفارش‌ها و اشتراک‌ها
              </CardDescription>
            </div>
            <Badge variant={platformEnabled ? "default" : "outline"}>
              {platformEnabled ? "فعال" : "غیرفعال"}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="pt-6">
          <form action={handlePlatformSave} className="space-y-5">
            <ToggleRow
              checked={platformEnabled}
              description="با غیرفعال‌سازی، ایجاد پرداخت جدید متوقف می‌شود؛ callbackهای قبلی همچنان قابل تأیید هستند."
              label="فعال‌سازی پرداخت آنلاین"
              onChange={setPlatformEnabled}
            />

            <fieldset className="space-y-3">
              <div>
                <legend className="text-sm font-medium">حالت درگاه</legend>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  این مقدار فقط از تنظیمات امن سرور خوانده می‌شود.
                </p>
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <ModeOption
                  checked={paymentMode === "sandbox"}
                  description="پرداخت آزمایشی و بدون تراکنش واقعی"
                  label="Sandbox"
                  onSelect={() => setPaymentMode("sandbox")}
                  tone="test"
                />
                <ModeOption
                  checked={paymentMode === "production"}
                  description="پرداخت زنده و انتقال واقعی وجه"
                  label="Production"
                  onSelect={() => setPaymentMode("production")}
                  tone="live"
                />
              </div>
            </fieldset>

            <div className="grid gap-5 lg:grid-cols-2">
              <CredentialField
                configured={platform.merchantConfigured}
                label="Merchant ID"
                mask={platform.merchantMask}
                name="platformMerchantId"
                placeholder="Merchant ID جدید را وارد کنید"
              />
              <div className="space-y-2">
                <Label htmlFor="callbackUrl">Callback URL</Label>
                <Input
                  defaultValue={platform.callbackUrl}
                  dir="ltr"
                  id="callbackUrl"
                  name="callbackUrl"
                  required
                  type="url"
                />
                <p className="text-xs leading-5 text-muted-foreground">
                  این آدرس باید از سمت زرین‌پال قابل دسترسی باشد.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-3 border-t border-border pt-5">
              <Button disabled={savingPlatform} type="submit">
                {savingPlatform ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Save className="size-4" />
                )}
                ذخیره تنظیمات
              </Button>
              <Button
                disabled={testingScope !== null || !platform.merchantConfigured}
                onClick={() => testConnection("platform")}
                type="button"
                variant="outline"
              >
                {testingScope === "platform" ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <PlugZap className="size-4" />
                )}
                {paymentMode === "sandbox"
                  ? "ایجاد پرداخت آزمایشی"
                  : "تست اتصال زرین‌پال"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card className="border-border shadow-sm">
        <CardHeader className="border-b border-border">
          <CardTitle className="flex items-center gap-2 text-lg">
            <Building2 className="size-5 text-primary" />
            درگاه اختصاصی رستوران
          </CardTitle>
          <CardDescription>
            در صورت ناقص بودن تنظیمات اختصاصی، سیستم به‌صورت امن از درگاه پلتفرم استفاده می‌کند.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6 pt-6">
          <div className="space-y-2">
            <Label htmlFor="restaurantId">رستوران</Label>
            <select
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              id="restaurantId"
              onChange={(event) => {
                const restaurantId = event.target.value;
                router.replace(
                  restaurantId
                    ? `/admin/settings/payment?restaurantId=${encodeURIComponent(restaurantId)}`
                    : "/admin/settings/payment",
                );
              }}
              value={selectedRestaurantId ?? ""}
            >
              <option value="">انتخاب رستوران</option>
              {restaurants.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} — /{item.slug}
                </option>
              ))}
            </select>
          </div>

          {selectedRestaurantId && restaurant ? (
            <form action={handleRestaurantSave} className="space-y-5">
              <ToggleRow
                checked={customEnabled}
                description="در حالت خاموش، تمام پرداخت‌های این رستوران از Merchant ID پلتفرم استفاده می‌کنند."
                label="فعال‌سازی درگاه اختصاصی"
                onChange={setCustomEnabled}
              />

              {customEnabled ? (
                <div className="grid gap-5 rounded-xl border border-primary/15 bg-primary/5 p-5 lg:grid-cols-2">
                  <CredentialField
                    configured={restaurant.merchantConfigured}
                    label="Merchant ID اختصاصی"
                    mask={restaurant.merchantMask}
                    name="restaurantMerchantId"
                    placeholder="Merchant ID رستوران"
                  />
                  <CredentialField
                    configured={restaurant.apiKeyConfigured}
                    label="API Key"
                    mask={restaurant.apiKeyMask}
                    name="apiKey"
                    placeholder="API Key درگاه اختصاصی"
                    type="password"
                  />
                </div>
              ) : null}

              <div className="flex flex-wrap gap-3 border-t border-border pt-5">
                <Button disabled={savingRestaurant} type="submit">
                  {savingRestaurant ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Save className="size-4" />
                  )}
                  ذخیره تنظیمات رستوران
                </Button>
                <Button
                  disabled={testingScope !== null}
                  onClick={() => testConnection("restaurant")}
                  type="button"
                  variant="outline"
                >
                  {testingScope === "restaurant" ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <PlugZap className="size-4" />
                  )}
                  تست مسیر پرداخت رستوران
                </Button>
              </div>
            </form>
          ) : (
            <div className="rounded-xl border border-dashed p-8 text-center">
              <Building2 className="mx-auto size-8 text-muted-foreground" />
              <p className="mt-3 font-medium">یک رستوران انتخاب کنید</p>
              <p className="mt-1 text-sm text-muted-foreground">
                تنظیمات اختصاصی هر رستوران به‌صورت جداگانه نگهداری می‌شود.
              </p>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function ModeOption({
  checked,
  description,
  label,
  onSelect,
  tone,
}: {
  checked: boolean;
  description: string;
  label: string;
  onSelect: () => void;
  tone: "test" | "live";
}) {
  return (
    <label
      className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition-colors ${
        checked
          ? "border-primary/40 bg-primary/5"
          : "bg-card hover:bg-muted/40"
      }`}
    >
      <input
        checked={checked}
        className="mt-1 size-4 accent-primary"
        name="zarinpalMode"
        onChange={onSelect}
        type="radio"
        value={tone === "test" ? "sandbox" : "production"}
      />
      <span>
        <span className="flex items-center gap-2 text-sm font-medium">
          {label}
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] ${
              tone === "test"
                ? "bg-neutral-100 text-neutral-600"
                : "bg-primary/10 text-primary"
            }`}
          >
            {tone === "test" ? "Test Mode" : "Live Mode"}
          </span>
        </span>
        <span className="mt-1 block text-xs leading-5 text-muted-foreground">
          {description}
        </span>
      </span>
    </label>
  );
}

function ToggleRow({
  checked,
  description,
  label,
  onChange,
}: {
  checked: boolean;
  description: string;
  label: string;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border bg-muted/40 p-4">
      <div>
        <p className="text-sm font-medium">{label}</p>
        <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">
          {description}
        </p>
      </div>
      <input
        checked={checked}
        className="mt-1 size-5 accent-primary"
        onChange={(event) => onChange(event.target.checked)}
        type="checkbox"
      />
    </label>
  );
}

function CredentialField({
  configured,
  label,
  mask,
  name,
  placeholder,
  type = "text",
}: {
  configured: boolean;
  label: string;
  mask: string | null;
  name: string;
  placeholder: string;
  type?: "text" | "password";
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor={name}>{label}</Label>
        {configured ? (
          <span className="inline-flex items-center gap-1 text-xs text-emerald-700">
            <CheckCircle2 className="size-3.5" />
            ثبت شده
          </span>
        ) : null}
      </div>
      <div className="relative">
        <KeyRound className="pointer-events-none absolute right-3 top-3 size-4 text-muted-foreground" />
        <Input
          className="pr-9"
          dir="ltr"
          id={name}
          name={name}
          placeholder={configured && mask ? mask : placeholder}
          type={type}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        برای حفظ مقدار فعلی، این فیلد را خالی بگذارید.
      </p>
    </div>
  );
}
