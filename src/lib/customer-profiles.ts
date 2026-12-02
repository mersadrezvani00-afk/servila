import "server-only";
import { prisma } from "./prisma";
import { customerProfileSchema, type CustomerProfileInput } from "./customer-profile-options";

// The caller authenticates the owner; this layer still enforces tenant scope.
// Consent, phone verification and credentials cannot be changed by this form.
export async function updateOwnerCustomerProfile(input: {
  restaurantId: string; actorUserId: string; profile: CustomerProfileInput;
}) {
  if (!input.restaurantId || !input.actorUserId) throw new Error("Owner and restaurant context are required");
  // Revalidate transformed tags when used outside the form action too.
  const profile = customerProfileSchema.parse({ ...input.profile, tags: input.profile.tags.join("،") });
  return prisma.$transaction(async (tx) => {
    const updated = await tx.customerAccount.updateMany({
      where: { id: profile.id, restaurantId: input.restaurantId },
      data: { name: profile.name || null, notes: profile.notes || null, birthday: profile.birthday || null, tags: profile.tags, isActive: profile.isActive },
    });
    if (!updated.count) return false;
    await tx.auditLog.create({ data: {
      actorUserId: input.actorUserId, restaurantId: input.restaurantId,
      entityType: "CustomerAccount", entityId: profile.id, action: "customer.profile_updated",
    } });
    return true;
  });
}
