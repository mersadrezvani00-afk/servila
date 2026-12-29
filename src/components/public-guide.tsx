import Link from "next/link";
import { SupportContact } from "./support-contact";
export function PublicGuide({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main dir="rtl" className="mx-auto max-w-3xl space-y-7 px-5 py-10 leading-8">
      <nav className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-primary">
        <Link className="text-lg font-bold" href="/">
          سرویلا
        </Link>
        <Link href="/pricing">تعرفه‌ها</Link>
        <Link href="/app">اپ کارکنان</Link>
        <Link href="/sign-in">ورود</Link>
        <Link href="/register?source=guide">ساخت حساب</Link>
      </nav>
      <h1 className="text-3xl font-bold leading-normal">{title}</h1>
      <div className="space-y-5 [&_h2]:text-lg [&_h2]:font-semibold [&_a]:text-primary [&_a]:underline">{children}</div>
      <div id="support">
        <SupportContact />
      </div>
      <footer className="flex flex-wrap gap-5 text-sm text-muted-foreground">
        <Link href="/guide">راهنما</Link>
        <Link href="/privacy">حریم خصوصی</Link>
        <Link href="/terms">شرایط استفاده</Link>
      </footer>
    </main>
  );
}
