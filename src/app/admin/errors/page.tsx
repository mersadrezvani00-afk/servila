import { ErrorDashboard } from "@/components/admin/error-dashboard";
import { getPersistentErrorSnapshot } from "@/lib/operations-observability";
import { requireAdminCrossTenantAccess } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function AdminErrorsPage() {
  await requireAdminCrossTenantAccess("View cross-tenant system error intelligence");
  const snapshot = await getPersistentErrorSnapshot();
  return (
    <div className="space-y-4">
    <ErrorDashboard
      initialErrors={snapshot.errors}
      initialIntelligence={snapshot}
    />
    </div>
  );
}
