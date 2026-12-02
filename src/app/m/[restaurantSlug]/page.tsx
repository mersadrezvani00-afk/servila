import { redirect } from "next/navigation";

export default async function PublicMenuEntryPage({
  params,
}: {
  params: Promise<{ restaurantSlug: string }>;
}) {
  const { restaurantSlug } = await params;
  redirect(`/m/${restaurantSlug}/main`);
}
