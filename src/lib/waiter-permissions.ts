import { STAFF_PERMISSIONS, type StaffPermission } from "./staff-permission-options";

/** Initial preset for new waiter accounts; existing staff grants remain intact. */
export function waiterPermissions(): Record<StaffPermission, boolean> {
  return Object.fromEntries(Object.keys(STAFF_PERMISSIONS).map(key => [key, key === "pos"])) as Record<StaffPermission, boolean>;
}
