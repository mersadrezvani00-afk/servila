import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { AuthForm } from "@/components/auth/auth-form";
import { getUserLandingPath } from "@/lib/auth-routing";

export default async function RegisterPage() {
  const session = await auth();
  if (session?.user?.id) {
    redirect(await getUserLandingPath(session.user.id, session.user.role));
  }

  return (
    <section className="auth-card-enter rounded-[14px] border border-border bg-card/95 p-6 shadow-xl shadow-black/25 backdrop-blur sm:p-9">
      <div className="mb-8">
        <div className="mb-5 flex items-center justify-between gap-4">
          <span className="block h-1 w-10 rounded-full bg-primary" />
          <span className="text-xs text-muted-foreground">مرحله ۱ از ۱</span>
        </div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
          ساخت حساب رستوران
        </h1>
        <p className="mt-3 text-sm leading-7 text-muted-foreground">
          در کمتر از ۲ دقیقه رستوران خود را فعال کنید
        </p>
      </div>
      <AuthForm mode="register" />
    </section>
  );
}
