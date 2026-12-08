import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdminCrossTenantAccess, requireRestaurantAccess, requireUser, RESTAURANT_OWNER_ROLES } from "@/lib/tenant";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const id = z.string().cuid().safeParse((await params).id);
  if (!id.success) return new Response(null, { status: 404 });
  const launch = await prisma.restaurantLaunchRequest.findUnique({
    where: { id: id.data }, select: { restaurantId: true, restaurant: { select: { slug: true } } },
  });
  if (!launch) return new Response(null, { status: 404 });
  if (user.role === "SUPER_ADMIN") await requireAdminCrossTenantAccess("Download launch request source file", launch.restaurantId);
  else await requireRestaurantAccess(launch.restaurant.slug, RESTAURANT_OWNER_ROLES);

  const file = await prisma.restaurantLaunchRequest.findFirst({ where: { id: id.data, restaurantId: launch.restaurantId }, select: { fileName: true, fileData: true } });
  if (!file?.fileData || !file.fileName || !/^menu-source\.(csv|xlsx|png|jpe?g|webp)$/u.test(file.fileName)) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(file.fileData), {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Disposition": `attachment; filename="${file.fileName}"`,
      "Content-Type": "application/octet-stream",
    },
  });
}
