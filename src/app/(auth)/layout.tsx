import Link from "next/link";
import { Utensils } from "lucide-react";

import { AuthProductVisual } from "@/components/auth/auth-product-visual";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main
      className="auth-scope grid min-h-screen bg-gradient-to-br from-white via-[#fffaf7] to-[#fff1e8] lg:grid-cols-[minmax(0,1.05fr)_minmax(30rem,0.95fr)]"
      dir="rtl"
    >
      <div className="relative flex min-h-screen items-center justify-center px-5 py-10 sm:px-10 lg:col-start-2">
        <div className="pointer-events-none absolute right-[-7rem] top-[-6rem] size-72 rounded-full bg-[#e75c00]/[0.07] blur-3xl" />
        <div className="relative w-full max-w-[29rem]">
          <Link className="mb-8 flex items-center justify-center gap-2.5 font-semibold lg:hidden" href="/">
            <span className="grid size-10 place-items-center rounded-[14px] bg-[#e75c00] text-white">
              <Utensils className="size-4" />
            </span>
            میزینو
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
