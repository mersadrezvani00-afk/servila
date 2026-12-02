import { AlertDashboard } from "@/components/admin/alert-dashboard";
import { getPersistentAlertSnapshot } from "@/lib/operations-observability";
import { requireAdminCrossTenantAccess } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function AdminAlertsPage() {
  await requireAdminCrossTenantAccess("View cross-tenant operational alerts");

  const snapshot = await getPersistentAlertSnapshot();
  return <AlertDashboard initialSnapshot={snapshot} />;
}
