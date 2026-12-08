import PublicMenuPage from "../../[menuSlug]/page";

export const metadata = { title: "کیوسک سفارش", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function KioskPage({ params }: { params: Promise<{ restaurantSlug: string; id: string }> }) {
  const { restaurantSlug, id } = await params;
  return <PublicMenuPage params={Promise.resolve({ restaurantSlug, menuSlug: "main" })} searchParams={Promise.resolve({ kiosk: id })} />;
}
