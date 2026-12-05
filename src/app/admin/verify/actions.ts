"use server";

import type { AuthenticationResponseJSON } from "servila-webauthn-server";

import { finishAdminPasskey, prepareAdminPasskey } from "@/lib/auth/admin-passkeys";
import { claimSecurityAttempt } from "@/lib/auth/security-throttle";
import { requireSuperAdmin } from "@/lib/tenant";

export async function startAdminVerification() {
  const user = await requireSuperAdmin();
  if (!user.email || !user.adminSessionId) return null;
  if (!await claimSecurityAttempt({ scope: "admin-step-up", identifier: user.id, limit: 10, windowMs: 300_000 })) return null;
  return prepareAdminPasskey({ ...user, email: user.email }, { stepUp: true });
}

export async function completeAdminVerification(response: AuthenticationResponseJSON) {
  const user = await requireSuperAdmin();
  if (!user.adminSessionId) return false;
  try {
    return Boolean(await finishAdminPasskey(response, user));
  } catch {
    return false;
  }
}
