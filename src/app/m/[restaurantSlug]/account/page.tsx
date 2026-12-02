import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { resolvePublicMenuTheme } from "@/lib/public-menu";
import { CustomerAccountPanel } from "@/components/public-menu/customer-account-panel";
import { getAvailablePublicFonts, findPublicFont } from "@/lib/font-registry";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "حساب مشتری | میزینو", robots: { index: false, follow: false } };

export default async function CustomerAccountPage({ params, searchParams }: { params: Promise<{ restaurantSlug: string }>; searchParams: Promise<{ returnTo?: string }> }) {
  const { restaurantSlug } = await params;
  const restaurant = await prisma.restaurant.findFirst({ where: { slug: restaurantSlug, status: "ACTIVE", customerAccountEnabled: true }, select: { slug: true, name: true, currency: true, locale: true, themeSetting: true } });
  const platform = await prisma.platformSetting.findUnique({ where: { key: "platform" }, select: { maintenanceMode: true, enablePublicMenus: true } });
  if (!restaurant || platform?.maintenanceMode || platform?.enablePublicMenus === false) notFound();
  const requested = (await searchParams).returnTo ?? "";
  let returnTo = `/m/${restaurantSlug}/main?skipTable=1`;
  try {
    const safeUrl = new URL(requested || returnTo, "https://local.invalid");
    if (safeUrl.origin === "https://local.invalid" && safeUrl.pathname.startsWith(`/m/${restaurantSlug}/`) && safeUrl.pathname !== `/m/${restaurantSlug}/account`) returnTo = `${safeUrl.pathname}${safeUrl.search}`;
  } catch { /* Malformed return links fall back to this restaurant's menu. */ }
  const theme = resolvePublicMenuTheme(restaurant.themeSetting);
  const font = findPublicFont(await getAvailablePublicFonts(), theme.fontFamily);
  return <>{font?.woff2Url ? <style dangerouslySetInnerHTML={{ __html: `@font-face{font-family:${JSON.stringify(font.name)};src:url(${JSON.stringify(font.woff2Url)}) format("woff2");font-display:swap}` }} /> : null}<CustomerAccountPanel slug={restaurant.slug} name={restaurant.name} currency={restaurant.currency} locale={restaurant.locale} theme={theme} returnTo={returnTo} /></>;
}
