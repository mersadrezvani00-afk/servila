import { Prisma, PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const confirmationFlag = "--confirm-production-cleanup";
const adminEmail =
  process.env.PRODUCTION_ADMIN_EMAIL?.trim().toLowerCase() ||
  "admin@myrestaurant.com";

function assertConfirmed() {
  if (!process.argv.includes(confirmationFlag)) {
    throw new Error(
      `Cleanup aborted. Re-run with ${confirmationFlag} after verifying DATABASE_URL.`,
    );
  }
}

async function main() {
  assertConfirmed();

  const admin = await prisma.user.findUnique({
    where: { email: adminEmail },
    select: {
      email: true,
      id: true,
      isActive: true,
      passwordHash: true,
      role: true,
    },
  });

  if (
    !admin ||
    admin.role !== "SUPER_ADMIN" ||
    !admin.isActive ||
    !admin.passwordHash
  ) {
    throw new Error(
      `Cleanup aborted. Active SUPER_ADMIN ${adminEmail} with a password was not found.`,
    );
  }

  const result = await prisma.$transaction(
    async (transaction) => {
      await transaction.smsDeliveryLog.deleteMany({});
      await transaction.notification.deleteMany({});
      await transaction.auditLog.deleteMany({});

      // Restaurant cascades remove orders, payments, subscriptions, tables,
      // sessions, waiter requests, menu data, memberships and settings.
      await transaction.restaurantPublicSlug.deleteMany({});
      await transaction.restaurant.deleteMany({});
      await transaction.subscriptionPlan.deleteMany({});

      await transaction.user.deleteMany({
        where: { id: { not: admin.id } },
      });
      await transaction.user.update({
        where: { id: admin.id },
        data: {
          isActive: true,
          role: "SUPER_ADMIN",
        },
      });

      const demoRestaurant = await transaction.restaurant.create({
        data: {
          currency: "TOMAN",
          description:
            "رستوران خالی برای بررسی رابط کاربری پیش از ورود اطلاعات واقعی.",
          locale: "fa-IR",
          name: "رستوران دمو",
          orderMode: "TABLE",
          orderingMode: "VIEW_ONLY",
          paymentMode: "BOTH",
          slug: "demo",
          status: "ACTIVE",
          themeSetting: {
            create: {
              accentColor: "#e75c00",
              backgroundColor: "#ffffff",
              borderRadius: "0.75rem",
              fontFamily: "IRANSansX",
              primaryColor: "#e75c00",
              secondaryColor: "#f7f7f7",
              textColor: "#171717",
            },
          },
          timezone: "Asia/Tehran",
        },
        select: { id: true, name: true, slug: true },
      });

      await transaction.platformSetting.updateMany({
        data: { platformName: "میزینو" },
        where: { platformName: "MenuPilot" },
      });

      return { admin, demoRestaurant };
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      maxWait: 10_000,
      timeout: 120_000,
    },
  );

  const [
    users,
    admins,
    restaurants,
    orders,
    payments,
    smsLogs,
    waiterRequests,
    subscriptions,
    subscriptionPlans,
    tables,
    tableSessions,
    menuItems,
    categories,
    memberships,
    auditLogs,
    notifications,
  ] = await Promise.all([
    prisma.user.count(),
    prisma.user.count({ where: { role: "SUPER_ADMIN" } }),
    prisma.restaurant.count(),
    prisma.order.count(),
    prisma.payment.count(),
    prisma.smsDeliveryLog.count(),
    prisma.waiterRequest.count(),
    prisma.subscription.count(),
    prisma.subscriptionPlan.count(),
    prisma.table.count(),
    prisma.tableSession.count(),
    prisma.menuItem.count(),
    prisma.category.count(),
    prisma.restaurantUser.count(),
    prisma.auditLog.count(),
    prisma.notification.count(),
  ]);

  const counts = {
    admins,
    auditLogs,
    categories,
    memberships,
    menuItems,
    notifications,
    orders,
    payments,
    restaurants,
    smsLogs,
    subscriptions,
    subscriptionPlans,
    tableSessions,
    tables,
    users,
    waiterRequests,
  };

  const valid =
    users === 1 &&
    admins === 1 &&
    restaurants === 1 &&
    [
      orders,
      payments,
      smsLogs,
      waiterRequests,
      subscriptions,
      subscriptionPlans,
      tables,
      tableSessions,
      menuItems,
      categories,
      memberships,
      auditLogs,
      notifications,
    ].every((count) => count === 0);

  if (!valid) {
    throw new Error(
      `Cleanup verification failed: ${JSON.stringify(counts)}`,
    );
  }

  console.log(
    JSON.stringify(
      {
        admin: result.admin.email,
        counts,
        demoRestaurant: result.demoRestaurant,
        success: true,
      },
      null,
      2,
    ),
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
