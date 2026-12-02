import { Badge } from "@/components/ui/badge";
import { prisma } from "@/lib/prisma";
import { requireRestaurantAccess } from "@/lib/tenant";
import { WAITER_REQUEST_ACCESS_ROLES } from "@/lib/waiter-requests";
import { SectionHeading } from "../_components/restaurant-ui";
import { WaiterRequestsInbox } from "./waiter-requests-inbox";

export default async function WaiterRequestsPage({
  params,
}: {
  params: Promise<{ restaurantSlug: string }>;
}) {
  const { restaurantSlug } = await params;
  const access = await requireRestaurantAccess(restaurantSlug, WAITER_REQUEST_ACCESS_ROLES);
  const requests = await prisma.waiterRequest.findMany({
    where: { restaurantId: access.restaurant.id },
    orderBy: { createdAt: "desc" },
    take: 80,
    include: {
      table: {
        select: { id: true, name: true, code: true },
      },
    },
  });
  const newCount = requests.filter((request) => request.status === "NEW").length;

  return (
    <div className="space-y-8">
      <SectionHeading
        action={<Badge variant={newCount > 0 ? "default" : "outline"}>{newCount} درخواست جدید</Badge>}
        description="درخواست‌های میزها را به‌صورت زنده مشاهده و پیگیری کنید."
        title="صندوق درخواست گارسون"
      />

      <WaiterRequestsInbox
        initialRequests={JSON.parse(JSON.stringify(requests))}
        restaurantId={access.restaurant.id}
        restaurantSlug={access.restaurant.slug}
      />
    </div>
  );
}
