"use client";
import { useState } from "react";
import { Label } from "@/components/ui/label";
import { STAFF_PERMISSIONS, staffPermissions, type StaffPermission } from "@/lib/staff-permission-options";
import { waiterPermissions } from "@/lib/waiter-permissions";
export function StaffPermissionFields({ initialRole, initial, newAccount = false }: { initialRole: "STAFF" | "KITCHEN_STAFF"; initial: Record<StaffPermission, boolean>; newAccount?: boolean }) {
  const [role, setRole] = useState(initialRole), [rights, set] = useState(initial);
  return <div className="space-y-4">{newAccount ? <Label className="block">نقش<select className="mt-2 min-h-11 w-full rounded-lg border bg-background px-3" name="role" value={role} onChange={event => { const role = event.target.value as typeof initialRole; setRole(role); set(role === "STAFF" ? waiterPermissions() : staffPermissions(role, null)); }}><option value="STAFF">گارسون / کارمند</option><option value="KITCHEN_STAFF">آشپزخانه</option></select></Label> : null}<fieldset className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3"><legend className="mb-3 font-semibold">مجوزهای این رستوران</legend>{Object.entries(STAFF_PERMISSIONS).map(([key, label]) => {
    const permission = key as StaffPermission, blocked = role === "KITCHEN_STAFF" && !["pos", "cancelOrders", "exports"].includes(key);
    return <Label className={`flex min-h-12 items-center gap-3 rounded-xl border p-3 ${blocked ? "opacity-50" : ""}`} key={key}><input className="size-5 accent-primary" type="checkbox" name={`permission:${key}`} disabled={blocked} checked={!blocked && rights[permission]} onChange={event => set({ ...rights, [permission]: event.target.checked })} />{label}{blocked ? " (نقش آشپزخانه)" : ""}</Label>;
  })}</fieldset></div>;
}
