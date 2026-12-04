import { redirect } from "next/navigation";

import { BrandLogo } from "@/components/branding/brand-logo";

export const dynamic = "force-dynamic";

/** Compatibility link: the actual app is served by its own independent project. */
export default async function StaffAppEntry() {
  const destination = process.env.STAFF_APP_URL;
  if (destination) redirect(destination);
  return (
    <main className="mx-auto max-w-xl p-8" dir="rtl">
      <BrandLogo className="mb-6 h-auto w-36" decorative />
      <h1 className="text-2xl font-bold">سرویلا همراه</h1>
      <p className="mt-4 leading-8 text-muted-foreground">
        اپ مدیر و گارسون در پروژه مستقل apps/staff-app اجرا می‌شود. آدرس اپ را از مدیر سیستم دریافت کنید.
      </p>
    </main>
  );
}
