import { PasskeyPrompt } from "@/components/auth/passkey-prompt";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireSuperAdmin } from "@/lib/tenant";

const destinations = new Set(["/admin", "/admin/users", "/admin/restaurants", "/admin/settings/payment", "/admin/settings/sms", "/admin/payments"]);

export default async function AdminVerificationPage({ searchParams }: { searchParams: Promise<{ returnTo?: string }> }) {
  await requireSuperAdmin();
  const { returnTo } = await searchParams;
  const isStaffPage = typeof returnTo === "string" && /^\/dashboard\/[a-z0-9]+(?:-[a-z0-9]+)*\/staff$/.test(returnTo);
  const destination = typeof returnTo === "string" && (destinations.has(returnTo) || isStaffPage) ? returnTo : "/admin";

  return (
    <Card className="mx-auto max-w-lg" dir="rtl">
      <CardHeader>
        <CardTitle>تأیید دوبارهٔ هویت ادمین</CardTitle>
        <CardDescription>برای ادامهٔ عملیات حساس، از Passkey حساب خود استفاده کنید.</CardDescription>
      </CardHeader>
      <CardContent><PasskeyPrompt destination={destination} /></CardContent>
    </Card>
  );
}
