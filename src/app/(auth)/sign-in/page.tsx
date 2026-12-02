import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { AuthForm } from "@/components/auth/auth-form";
import { getUserLandingPath } from "@/lib/auth-routing";

export default async function SignInPage() {
  const session = await auth();
  if (session?.user?.id && session.user.isActive !== false) {
    redirect(await getUserLandingPath(session.user.id, session.user.role));
  }

  return (
    <section className="auth-card-enter rounded-[14px] border border-black/[0.06] bg-white/95 p-6 shadow-[0_24px_70px_rgba(35,25,18,0.08)] backdrop-blur sm:p-9">
      <div className="mb-8">
        <span className="mb-5 block h-1 w-10 rounded-full bg-[#e75c00]" />
        <h1 className="text-2xl font-semibold tracking-tight text-[#171717] sm:text-3xl">
          ورود مدیر و کارکنان
        </h1>
        <p className="mt-3 text-sm leading-7 text-[#737373]">
          با حساب خود وارد شوید؛ محیط متناسب با دسترسی شما باز می‌شود.
        </p>
      </div>
      <AuthForm mode="sign-in" />
    </section>
  );
}
