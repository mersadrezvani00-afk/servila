"use client";

import { useEffect } from "react";

export function KioskReturn({ href }: { href: string }) {
  useEffect(() => {
    const timer = window.setTimeout(() => window.location.replace(href), 45_000);
    return () => window.clearTimeout(timer);
  }, [href]);
  return <p className="text-center text-sm text-muted-foreground">دستگاه پس از ۴۵ ثانیه به صفحهٔ سفارش تازه برمی‌گردد.</p>;
}
