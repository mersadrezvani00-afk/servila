import { DefaultSession } from "next-auth";
import type { RestaurantUserRole } from "@prisma/client";

declare module "next-auth" {
  interface User {
    role: "USER" | "SUPER_ADMIN";
    isActive: boolean;
    sessionVersion: number;
    adminSessionId?: string;
    activeRestaurantId?: string;
    restaurantSlug?: string;
    restaurantRole?: RestaurantUserRole;
  }

  interface Session {
    user: {
      id: string;
      role: "USER" | "SUPER_ADMIN";
      isActive: boolean;
      sessionVersion: number;
      adminSessionId?: string;
      activeRestaurantId?: string;
      restaurantSlug?: string;
      restaurantRole?: RestaurantUserRole;
    } & DefaultSession["user"];
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id: string;
    role: "USER" | "SUPER_ADMIN";
    isActive: boolean;
    sessionVersion?: number;
    adminSessionId?: string;
    activeRestaurantId?: string;
    restaurantSlug?: string;
    restaurantRole?: RestaurantUserRole;
  }
}
