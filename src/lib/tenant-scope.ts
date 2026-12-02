import "server-only";

import type { Prisma } from "@prisma/client";

export type RestaurantScope = {
  restaurantId: string;
  where<TWhere extends object>(
    where?: TWhere,
  ): TWhere & { restaurantId: string };
};

export function createRestaurantScope(restaurantId: string): RestaurantScope {
  const normalized = restaurantId.trim();
  if (!normalized) throw new Error("Restaurant scope is required.");

  return {
    restaurantId: normalized,
    where<TWhere extends object>(where?: TWhere) {
      return {
        ...(where ?? ({} as TWhere)),
        restaurantId: normalized,
      };
    },
  };
}

export async function withRestaurantScope<TResult>(
  restaurantId: string,
  query: (scope: RestaurantScope) => Promise<TResult>,
) {
  return query(createRestaurantScope(restaurantId));
}

export function scopedOrderWhere(
  restaurantId: string,
  where: Prisma.OrderWhereInput = {},
): Prisma.OrderWhereInput {
  return createRestaurantScope(restaurantId).where(where);
}

export function scopedPaymentWhere(
  restaurantId: string,
  where: Prisma.PaymentWhereInput = {},
): Prisma.PaymentWhereInput {
  return createRestaurantScope(restaurantId).where(where);
}

export function scopedTableWhere(
  restaurantId: string,
  where: Prisma.TableWhereInput = {},
): Prisma.TableWhereInput {
  return createRestaurantScope(restaurantId).where(where);
}

export function scopedMenuItemWhere(
  restaurantId: string,
  where: Prisma.MenuItemWhereInput = {},
): Prisma.MenuItemWhereInput {
  return createRestaurantScope(restaurantId).where(where);
}

export function scopedSmsLogWhere(
  restaurantId: string,
  where: Prisma.SmsDeliveryLogWhereInput = {},
): Prisma.SmsDeliveryLogWhereInput {
  return createRestaurantScope(restaurantId).where(where);
}

