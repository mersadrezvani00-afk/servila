import type { Metadata } from "next";

import { auth } from "@/auth";
import { LandingPage } from "@/components/landing/landing-page";
import { qrCodeDataUrl } from "@/lib/qr-code-image";

const localOrigin = "http://127.0.0.1:3101";

export const metadata: Metadata = {
  description: "با سرویلا برای رستوران یا کافه‌تان منوی دیجیتال بسازید، سفارش هر میز را با QR دریافت کنید و کار سالن و آشپزخانه را از یک پنل پیگیری کنید.",
};

function demoMenuUrl() {
  const configuredOrigin = process.env.APP_URL?.trim() || process.env.AUTH_URL?.trim() || localOrigin;
  const url = URL.canParse(configuredOrigin) ? new URL(configuredOrigin) : new URL(localOrigin);
  const origin = url.protocol === "https:" || url.protocol === "http:" ? url.origin : localOrigin;

  return new URL("/?demo=menu", origin).href;
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ demo?: string | string[] }>;
}) {
  const [session, query, demoQrSrc] = await Promise.all([
    auth(),
    searchParams,
    qrCodeDataUrl(demoMenuUrl()),
  ]);

  return (
    <LandingPage
      isAuthenticated={Boolean(session?.user?.id)}
      demoQrSrc={demoQrSrc}
      initialDemoOpen={query.demo === "menu"}
    />
  );
}
