import { ProfileContent } from "@/components/profile/profile-content";
import { formatDisplayLabel } from "@/lib/localization";
import { prisma } from "@/lib/prisma";
import { requireSuperAdmin } from "@/lib/tenant";

export default async function AdminProfilePage() {
  const sessionUser = await requireSuperAdmin();
  const user = await prisma.user.findUnique({
    where: { id: sessionUser.id },
    select: { email: true, name: true, role: true },
  });

  if (!user) return null;

  return (
    <ProfileContent
      access={[]}
      email={user.email}
      name={user.name ?? "مدیر سیستم"}
      roleLabel={formatDisplayLabel(user.role)}
    />
  );
}
