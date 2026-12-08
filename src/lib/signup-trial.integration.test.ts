import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createDefaultRestaurantSubscription } from "./default-plan";
import { getRestaurantPlanFeatureState } from "./plan-features";
import { prisma } from "./prisma";

test("public signup grants the configured trial and expiry ends its entitlements", { skip: process.env.OPERATIONS_DB_TESTS !== "1" }, async () => {
  const database = new URL(process.env.DATABASE_URL!);
  assert.equal(database.hostname, "127.0.0.1");
  assert.equal(database.port, "15432");
  assert.match(database.pathname, /test$/);

  try {
    await prisma.$transaction(async tx => {
      const slug = `signup-trial-${randomUUID()}`;
      const plan = await tx.subscriptionPlan.create({ data: { name: "Trial", slug, interval: "MONTHLY", currency: "TOMAN", priceInCents: 300_000, signupTrialDays: 20, publiclyListed: true } });
      await tx.platformSetting.upsert({ where: { key: "platform" }, create: { key: "platform", defaultPlanId: plan.id }, update: { defaultPlanId: plan.id } });
      const signup = await tx.restaurant.create({ data: { slug, name: "Signup" } });
      const admin = await tx.restaurant.create({ data: { slug: `${slug}-admin`, name: "Admin" } });

      const { id } = await createDefaultRestaurantSubscription(tx, signup.id, "signup");
      const trial = await tx.subscription.findUniqueOrThrow({ where: { id }, include: { _count: { select: { payments: true } } } });
      assert.equal(trial.status, "TRIALING");
      assert.equal(trial._count.payments, 0);
      assert.equal(trial.trialEndsAt?.getTime(), trial.currentPeriodEnd.getTime());
      assert.equal(trial.currentPeriodEnd.getTime() - trial.currentPeriodStart.getTime(), 20 * 86_400_000);
      assert.equal((await getRestaurantPlanFeatureState(tx, signup.id, "ordering")).enabled, true);

      const { id: adminSubscription } = await createDefaultRestaurantSubscription(tx, admin.id);
      assert.equal((await tx.subscription.findUniqueOrThrow({ where: { id: adminSubscription } })).status, "ACTIVE");

      const past = new Date(Date.now() - 60_000);
      await tx.subscription.update({ where: { id }, data: { trialEndsAt: past, currentPeriodEnd: past } });
      assert.equal((await getRestaurantPlanFeatureState(tx, signup.id, "ordering")).reason, "NO_ACTIVE_SUBSCRIPTION");
      assert.equal(await tx.restaurant.count({ where: { id: signup.id } }), 1);
      await tx.subscription.update({ where: { id }, data: { status: "ACTIVE", trialEndsAt: null, currentPeriodEnd: new Date(Date.now() + 60_000) } });
      assert.equal((await getRestaurantPlanFeatureState(tx, signup.id, "ordering")).enabled, true);

      throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  } finally {
    await prisma.$disconnect();
  }
});

const rollback = Symbol("discard temporary trial records");
