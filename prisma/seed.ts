import { Prisma, PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";

const prisma = new PrismaClient();

function adminPassword() {
  const configured = process.env.SEED_ADMIN_PASSWORD?.trim();
  if (!configured) {
    throw new Error("SEED_ADMIN_PASSWORD is required.");
  }
  if (configured.length < 14) {
    throw new Error("SEED_ADMIN_PASSWORD must contain at least 14 characters.");
  }
  return configured;
}

function adminEmail() {
  const configured = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  if (!configured) throw new Error("SEED_ADMIN_EMAIL is required.");
  return configured;
}

async function main() {
  const email = adminEmail();
  const passwordHash = await hash(adminPassword(), 12);

  const result = await prisma.$transaction(
    async (transaction) => {
      await transaction.smsDeliveryLog.deleteMany({});
      await transaction.notification.deleteMany({});
      await transaction.auditLog.deleteMany({});
      await transaction.restaurantPublicSlug.deleteMany({});
      await transaction.restaurant.deleteMany({});
      await transaction.subscriptionPlan.deleteMany({});
      await transaction.user.deleteMany({});

      const admin = await transaction.user.create({
        data: {
          email,
          isActive: true,
          name: "مدیر پلتفرم",
          passwordHash,
          role: "SUPER_ADMIN",
        },
        select: { email: true, id: true },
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

      await transaction.platformSetting.upsert({
        where: { key: "platform" },
        create: {
          defaultCurrency: "TOMAN",
          defaultLocale: "fa-IR",
          defaultTimezone: "Asia/Tehran",
          key: "platform",
          platformName: "میزینو",
        },
        update: {
          defaultCurrency: "TOMAN",
          defaultLocale: "fa-IR",
          defaultTimezone: "Asia/Tehran",
          platformName: "میزینو",
        },
      });

      return { admin, demoRestaurant };
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      maxWait: 10_000,
      timeout: 120_000,
    },
  );

  console.log(JSON.stringify({ ...result, seeded: true }, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
