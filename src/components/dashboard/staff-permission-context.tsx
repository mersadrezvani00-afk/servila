"use client";
import { createContext, useContext, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import type { StaffPermission } from "@/lib/staff-permission-options";
export const StaffPermissionContext = createContext<Record<StaffPermission, boolean> | null>(null);
export function StaffPermissionProvider({ permissions, children }: { permissions: Record<StaffPermission, boolean> | null; children: ReactNode }) { return <StaffPermissionContext.Provider value={permissions}>{children}</StaffPermissionContext.Provider>; }
export const useStaffPermissions = () => useContext(StaffPermissionContext);
export function RestaurantStaffPermissions({ restaurants, children }: { restaurants: { slug: string; permissions: Record<StaffPermission, boolean> }[]; children: ReactNode }) {
  const pathname = usePathname(), active = restaurants.find(restaurant => pathname === `/dashboard/${restaurant.slug}` || pathname.startsWith(`/dashboard/${restaurant.slug}/`));
  return <StaffPermissionProvider permissions={active?.permissions ?? null}>{children}</StaffPermissionProvider>;
}
