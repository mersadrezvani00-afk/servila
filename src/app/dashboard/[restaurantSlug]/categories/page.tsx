import { ExportCsvButton } from "@/components/dashboard/export-csv-button";
import { FeatureGate } from "@/components/dashboard/feature-gate";
import { CategoryManagement } from "@/components/dashboard/category-management";
import { prisma } from "@/lib/prisma";
import { requireStaffFeatureAccess } from "@/lib/staff-permissions";
import { deleteCategory, saveCategory } from "../actions";
import { SectionHeading } from "../_components/restaurant-ui";

export default async function RestaurantCategoriesPage({
  params,
}: {
  params: Promise<{ restaurantSlug: string }>;
}) {
  const { restaurantSlug } = await params;
  const access = await requireStaffFeatureAccess(restaurantSlug, "menu");

  return (
    <FeatureGate
      feature="menuSettings"
      restaurantId={access.restaurant.id}
      restaurantSlug={restaurantSlug}
    >
      <RestaurantCategoriesContent restaurantId={access.restaurant.id} />
    </FeatureGate>
  );
}

async function RestaurantCategoriesContent({
  restaurantId,
}: {
  restaurantId: string;
}) {
  const restaurant = await prisma.restaurant.findUniqueOrThrow({
    where: { id: restaurantId },
    select: {
      slug: true,
      locale: true,
      categories: {
        include: { _count: { select: { menuItems: true } } },
        orderBy: { sortOrder: "asc" },
      },
    },
  });

  return (
    <div className="space-y-8">
      <SectionHeading
        title="مدیریت دسته‌بندی‌ها"
        description="دسته‌بندی‌های منو، ترتیب نمایش و تعداد آیتم‌های هر دسته را مدیریت کنید."
        action={<ExportCsvButton href={`/api/dashboard/${restaurant.slug}/exports/categories`} />}
      />
      <CategoryManagement
        categories={restaurant.categories}
        deleteAction={deleteCategory}
        locale={restaurant.locale}
        restaurantSlug={restaurant.slug}
        saveAction={saveCategory}
      />
    </div>
  );
}
