import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { AuthForm } from "@/components/auth/auth-form";
import { getUserLandingPath } from "@/lib/auth-routing";

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ signup?: string }> }) {
  const session = await auth();
  if (session?.user?.id && session.user.isActive !== false) {
    redirect(await getUserLandingPath(session.user.id, session.user.role));
  }

  return (
    <section className="auth-card-enter rounded-[14px] border border-border bg-card/95 p-6 shadow-xl shadow-black/25 backdrop-blur sm:p-9">
      <div className="mb-8">
        <span className="mb-5 block h-1 w-10 rounded-full bg-primary" />
        <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
          ورود مدیر و کارکنان
        </h1>
        <p className="mt-3 text-sm leading-7 text-muted-foreground">
          با حساب خود وارد شوید؛ محیط متناسب با دسترسی شما باز می‌شود.
        </p>
      </div>
      {(await searchParams).signup === "verified" ? <p className="mb-4 text-sm text-muted-foreground" role="status">ایمیل تأیید شد. اکنون وارد حساب رستوران شوید.</p> : null}
      <AuthForm mode="sign-in" />
    </section>
  );
}
