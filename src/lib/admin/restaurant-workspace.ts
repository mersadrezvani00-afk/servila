import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { cache } from "react";

import { prisma } from "@/lib/prisma";

const cookieName = "mizino-admin-restaurant-workspace";
const workspaceDurationMs = 60 * 60 * 1_000;

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function findAdminRestaurantWorkspace(userId: string, tokenHash: string, adminSessionId?: string, sessionVersion?: number) {
  if (!adminSessionId || sessionVersion === undefined) return null;
  return prisma.adminRestaurantWorkspace.findUnique({
    where: {
      tokenHash,
      userId,
      adminSessionId,
      expiresAt: { gt: new Date() },
      user: { role: "SUPER_ADMIN", isActive: true, sessionVersion },
      adminSession: { userId, sessionVersion, expiresAt: { gt: new Date() } },
      restaurant: { status: "ACTIVE" },
    },
    select: {
      tokenHash: true,
      restaurant: { select: { id: true, name: true, slug: true, status: true } },
    },
  });
}

export const getAdminRestaurantWorkspace = cache(async (userId: string, adminSessionId?: string, sessionVersion?: number) => {
  const token = (await cookies()).get(cookieName)?.value;
  return token ? findAdminRestaurantWorkspace(userId, hashToken(token), adminSessionId, sessionVersion) : null;
});

export async function startAdminRestaurantWorkspace(userId: string, restaurantId: string, adminSessionId: string) {
  const cookieStore = await cookies();
  const previousToken = cookieStore.get(cookieName)?.value;
  const token = randomBytes(32).toString("base64url");
  const now = new Date();
  const expiresAt = new Date(now.getTime() + workspaceDurationMs);

  const restaurant = await prisma.$transaction(async (tx) => {
    const selected = await tx.restaurant.findUnique({
      where: { id: restaurantId, status: "ACTIVE" },
      select: { id: true, slug: true },
    });
    if (!selected) return null;

    await tx.adminRestaurantWorkspace.deleteMany({
      where: {
        userId,
        OR: [
          { expiresAt: { lte: now } },
          ...(previousToken ? [{ tokenHash: hashToken(previousToken) }] : []),
        ],
      },
    });
    await tx.adminRestaurantWorkspace.create({
      data: { tokenHash: hashToken(token), userId, restaurantId, adminSessionId, expiresAt },
    });
    await tx.auditLog.create({
      data: {
        action: "restaurant.workspace_opened",
        actorUserId: userId,
        restaurantId,
        entityType: "Restaurant",
        entityId: restaurantId,
      },
    });
    return selected;
  });

  if (restaurant) {
    cookieStore.set(cookieName, token, {
      expires: expiresAt,
      httpOnly: true,
      path: "/",
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    });
  }

  return restaurant;
}

export async function endAdminRestaurantWorkspace(userId: string) {
  const cookieStore = await cookies();
  const token = cookieStore.get(cookieName)?.value;
  if (!token) return;

  await prisma.adminRestaurantWorkspace.deleteMany({ where: { tokenHash: hashToken(token), userId } });
  cookieStore.delete(cookieName);
}
