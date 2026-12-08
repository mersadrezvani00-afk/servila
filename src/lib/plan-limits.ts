import { planEntitlementWhere } from "@/lib/subscriptions";
import type { PrismaClient } from "@prisma/client";

type PrismaTransaction = Omit<
  PrismaClient,
  "$connect" | "$disconnect" | "$on" | "$transaction" | "$use" | "$extends"
>;

type LimitResource = "categories" | "menuItems" | "tables";

const RESOURCE_CONFIG = {
  categories: {
    countKey: "categories",
    limitKey: "maxCategories",
    label: "categories",
  },
  menuItems: {
    countKey: "menuItems",
    limitKey: "maxMenuItems",
    label: "menu items",
  },
  tables: {
    countKey: "tables",
    limitKey: "maxTables",
    label: "tables",
  },
} as const satisfies Record<
  LimitResource,
  {
    countKey: "categories" | "menuItems" | "tables";
    limitKey: "maxCategories" | "maxMenuItems" | "maxTables";
    label: string;
  }
>;

export async function assertRestaurantPlanLimit(
  prismaClient: PrismaClient | PrismaTransaction,
  restaurantId: string,
  resource: LimitResource,
  currentRecordId?: string | null,
  additionalRecords = 1,
) {
  if (currentRecordId || additionalRecords === 0) return;

  const config = RESOURCE_CONFIG[resource];
  const subscription = await prismaClient.subscription.findFirst({
    where: {
      restaurantId,
      ...planEntitlementWhere(),
    },
    orderBy: { createdAt: "desc" },
    select: {
      plan: {
        select: {
          maxCategories: true,
          maxMenuItems: true,
          maxTables: true,
        },
      },
    },
  });

  const limit = subscription?.plan[config.limitKey];
  if (limit === null || limit === undefined) return;

  const restaurant = await prismaClient.restaurant.findUnique({
    where: { id: restaurantId },
    select: {
      _count: {
        select: {
          [config.countKey]: true,
        },
      },
    },
  });

  const count = restaurant?._count[config.countKey] ?? 0;
  if (count + additionalRecords > limit) {
    throw new Error(`Plan limit reached: maximum ${config.label} is ${limit}.`);
  }
}
