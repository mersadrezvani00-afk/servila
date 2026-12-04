import Link from "next/link";

import { AuthProductVisual } from "@/components/auth/auth-product-visual";
import { BrandLogo } from "@/components/branding/brand-logo";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main
      className="auth-scope grid min-h-screen overflow-hidden bg-linear-to-br from-background via-background to-accent lg:grid-cols-[minmax(0,1.05fr)_minmax(30rem,0.95fr)]"
      dir="rtl"
    >
      <div className="relative flex min-h-screen items-center justify-center px-5 py-10 sm:px-10 lg:col-start-2">
        <div className="pointer-events-none absolute right-[-7rem] top-[-6rem] size-72 rounded-full bg-primary/10 blur-3xl" />
        <div className="relative w-full max-w-[29rem]">
          <Link className="mb-8 flex items-center justify-center lg:hidden" href="/" aria-label="سرویلا، صفحه اصلی">
            <BrandLogo className="h-auto w-36" decorative />
          </Link>
          {children}
        </div>
      </div>
      <div className="lg:col-start-1 lg:row-start-1">
        <AuthProductVisual />
      </div>
    </main>
  );
}
