import { redirect } from "next/navigation";

export default async function LegacyKitchenPage({
  params,
}: {
  params: Promise<{ restaurantSlug: string }>;
}) {
  const { restaurantSlug } = await params;
  redirect(`/kitchen/${restaurantSlug}`);
}
