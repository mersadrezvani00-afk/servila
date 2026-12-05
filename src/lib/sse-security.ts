import type { RestaurantUserRole } from "@prisma/client";

import { findAdminRestaurantWorkspace } from "@/lib/admin/restaurant-workspace";
import { prisma } from "@/lib/prisma";
import {
  getSecurityRedisClient,
  opaqueRateLimitIdentifier,
} from "@/lib/rate-limit";

const MAX_CONNECTIONS_PER_USER_AND_RESTAURANT = 4;
const CONNECTION_TTL_SECONDS = 90;

type LocalConnectionState = Map<string, number>;
const globalForSse = globalThis as typeof globalThis & {
  localSseConnections?: LocalConnectionState;
};
const localConnections = globalForSse.localSseConnections ?? new Map();
globalForSse.localSseConnections = localConnections;

function connectionKey(userId: string, restaurantId: string) {
  return `security:sse:${opaqueRateLimitIdentifier(userId)}:${restaurantId}`;
}

export async function acquireSseConnection(userId: string, restaurantId: string) {
  const key = connectionKey(userId, restaurantId);
  const redis = await getSecurityRedisClient();

  if (redis?.isOpen) {
    try {
      const count = Number(
        await redis.eval(
          "local n=redis.call('INCR',KEYS[1]); redis.call('EXPIRE',KEYS[1],ARGV[1]); if n>tonumber(ARGV[2]) then redis.call('DECR',KEYS[1]); return 0 end; return n",
          {
            keys: [key],
            arguments: [
              String(CONNECTION_TTL_SECONDS),
              String(MAX_CONNECTIONS_PER_USER_AND_RESTAURANT),
            ],
          },
        ),
      );
      if (count === 0) return null;

      let released = false;
      return {
        async refresh() {
          if (!released && redis.isOpen) {
            await redis.expire(key, CONNECTION_TTL_SECONDS).catch(() => undefined);
          }
        },
        async release() {
          if (released) return;
          released = true;
          if (!redis.isOpen) return;
          await redis.eval(
            "local n=tonumber(redis.call('GET',KEYS[1]) or '0'); if n<=1 then return redis.call('DEL',KEYS[1]) end; return redis.call('DECR',KEYS[1])",
            { keys: [key], arguments: [] },
          ).catch(() => undefined);
        },
      };
    } catch (error) {
      console.error("[sse-security] Redis quota failed; using local quota", error);
    }
  }

  const current = localConnections.get(key) ?? 0;
  if (current >= MAX_CONNECTIONS_PER_USER_AND_RESTAURANT) return null;
  localConnections.set(key, current + 1);
  let released = false;

  return {
    async refresh() {},
    async release() {
      if (released) return;
      released = true;
      const next = (localConnections.get(key) ?? 1) - 1;
      if (next <= 0) localConnections.delete(key);
      else localConnections.set(key, next);
    },
  };
}

export async function sseAccessIsCurrent(input: {
  allowedRoles: readonly RestaurantUserRole[];
  adminWorkspaceTokenHash?: string;
  adminSessionId?: string;
  sessionVersion?: number;
  restaurantId: string;
  userId: string;
}) {
  if (input.adminWorkspaceTokenHash) {
    const workspace = await findAdminRestaurantWorkspace(input.userId, input.adminWorkspaceTokenHash, input.adminSessionId, input.sessionVersion);
    return workspace?.restaurant.id === input.restaurantId;
  }

  const user = await prisma.user.findUnique({
    where: { id: input.userId },
    select: { isActive: true, role: true, sessionVersion: true },
  });
  if (!user?.isActive || user.role === "SUPER_ADMIN" || user.sessionVersion !== (input.sessionVersion ?? 0)) return false;

  const restaurant = await prisma.restaurant.findFirst({
    where: { id: input.restaurantId, status: "ACTIVE" },
    select: { id: true },
  });
  if (!restaurant) return false;

  const membership = await prisma.restaurantUser.findFirst({
    where: {
      isActive: true,
      restaurantId: input.restaurantId,
      role: { in: [...input.allowedRoles] },
      userId: input.userId,
    },
    select: { id: true },
  });
  return Boolean(membership);
}
