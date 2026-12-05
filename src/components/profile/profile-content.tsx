import { Building2, Mail, ShieldCheck, UserRound } from "lucide-react";

import { signOutEverywhere } from "@/app/profile-actions";
import { ConfirmSubmitButton } from "@/components/admin/confirm-submit-button";
import { PasswordChangeForm } from "@/components/profile/password-change-form";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

type AccessItem = {
  restaurantName: string;
  roleLabel: string;
};

export function ProfileContent({
  access,
  email,
  name,
  roleLabel,
}: {
  access: AccessItem[];
  email: string;
  name: string;
  roleLabel: string;
}) {
  return (
    <div className="mx-auto w-full max-w-3xl space-y-8">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">Account</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">پروفایل کاربری</h1>
        <p className="mt-2 text-sm leading-7 text-muted-foreground">اطلاعات حساب و امنیت رمز عبور خود را مدیریت کنید.</p>
      </header>

      <Card>
        <CardHeader>
          <CardTitle>اطلاعات حساب</CardTitle>
          <CardDescription>این اطلاعات از حساب احراز هویت‌شده فعلی خوانده می‌شوند.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <InfoItem icon={UserRound} label="نام" value={name} />
          <InfoItem icon={Mail} label="ایمیل" value={email} ltr />
          <InfoItem icon={ShieldCheck} label="نقش" value={roleLabel} />
          <div className="rounded-xl border bg-muted/40 p-4 sm:col-span-2">
            <div className="flex items-center gap-3">
              <span className="grid size-9 place-items-center rounded-xl bg-primary/10 text-primary"><Building2 className="size-4" /></span>
              <div>
                <p className="text-xs text-muted-foreground">دسترسی رستوران</p>
                <p className="mt-1 text-sm font-medium">{access.length ? `${access.length} دسترسی فعال` : "بدون دسترسی رستوران"}</p>
              </div>
            </div>
            {access.length ? (
              <div className="mt-4 flex flex-wrap gap-2">
                {access.map((item) => (
                  <Badge key={`${item.restaurantName}-${item.roleLabel}`} variant="outline">
                    {item.restaurantName} · {item.roleLabel}
                  </Badge>
                ))}
              </div>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>تغییر رمز عبور</CardTitle>
          <CardDescription>برای امنیت حساب، ابتدا رمز عبور فعلی بررسی می‌شود.</CardDescription>
        </CardHeader>
        <CardContent>
          <PasswordChangeForm />
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>نشست‌های ورود</CardTitle></CardHeader>
        <CardContent>
          <form action={signOutEverywhere}>
            <ConfirmSubmitButton variant="outline" confirmTitle="خروج از همه دستگاه‌ها" confirmMessage="برای ادامه در هر دستگاه باید دوباره وارد حساب شوید.">
              خروج از همه دستگاه‌ها
            </ConfirmSubmitButton>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

function InfoItem({
  icon: Icon,
  label,
  ltr,
  value,
}: {
  icon: typeof UserRound;
  label: string;
  ltr?: boolean;
  value: string;
}) {
  return (
    <div className="flex items-center gap-3 rounded-xl border bg-muted/40 p-4">
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Icon className="size-4" /></span>
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="mt-1 truncate text-sm font-medium" dir={ltr ? "ltr" : undefined}>{value}</p>
      </div>
    </div>
  );
}
