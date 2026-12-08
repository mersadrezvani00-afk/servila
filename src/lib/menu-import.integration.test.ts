import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { WorkStore } from "next/dist/server/app-render/work-async-storage.external";
import { prisma } from "./prisma";
import { menuDraftImportRows, parseMenuDraft } from "./menu-draft";
import { readMenuCsv } from "./menu-import-file";
import { readModifierGroups } from "./menu-modifiers";

test("the restaurant menu import previews, applies and replays a bounded file", { skip: process.env.OPERATIONS_DB_TESTS !== "1" }, async t => {
  const database = new URL(process.env.DATABASE_URL!);
  assert.equal(database.hostname, "127.0.0.1");
  assert.equal(database.port, "15432");
  assert.match(database.pathname, /test$/);
  const origin = "http://127.0.0.1:3101", secret = "menu-import-fixture-unused-elsewhere-auth-secret";
  const env = { AUTH_URL: origin, AUTH_SECRET: secret, AUTH_TRUST_HOST: "true", REDIS_URL: "", OBSERVABILITY_STORAGE: "memory" };
  const previousEnv = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  const restaurantIds: string[] = [], userIds: string[] = [];
  let planId = "";
  try {
    await import("next/dist/server/node-environment");
    const [web, jwt, requestRuntime, workUnit, work, actions] = await Promise.all([
      import("next/server"), import("next-auth/jwt"), import("next/dist/server/async-storage/request-store"),
      import("next/dist/server/app-render/work-unit-async-storage.external"), import("next/dist/server/app-render/work-async-storage.external"),
      import("@/app/dashboard/[restaurantSlug]/menu/import/actions"),
    ]);
    const marker = `menu-import-${randomUUID()}`;
    const plan = await prisma.subscriptionPlan.create({ data: { name: marker, slug: marker, interval: "MONTHLY", priceInCents: 1, allowMenuManagement: true } });
    planId = plan.id;
    async function tenant(suffix: string) {
      const row = await prisma.restaurant.create({ data: { slug: `${marker}-${suffix}`, name: "رستوران آزمایشی", status: "ACTIVE", currency: "TOMAN" } });
      restaurantIds.push(row.id);
      await prisma.subscription.create({ data: { restaurantId: row.id, planId, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 60_000), currentPeriodEnd: new Date(Date.now() + 60_000) } });
      return row;
    }
    const restaurant = await tenant("main"), other = await tenant("other");
    async function member(suffix: string, role: "RESTAURANT_OWNER" | "STAFF", restaurants: string[]) {
      const user = await prisma.user.create({ data: { email: `${marker}-${suffix}@example.invalid` } });
      userIds.push(user.id);
      await prisma.restaurantUser.createMany({ data: restaurants.map(restaurantId => ({ userId: user.id, restaurantId, role })) });
      return jwt.encode({ secret, salt: "mizino.session-token", token: { id: user.id } });
    }
    const manager = await member("manager", "RESTAURANT_OWNER", [restaurant.id, other.id]);
    const secondManager = await member("second", "RESTAURANT_OWNER", [restaurant.id]);
    const hallStaff = await member("staff", "STAFF", [restaurant.id]);
    async function request<T>(slug: string, operation: () => Promise<T>, token = manager) {
      const pathname = `/dashboard/${slug}/menu/import`;
      const request = new web.NextRequest(`${origin}${pathname}`, { headers: { cookie: `mizino.session-token=${token}` } });
      const context = requestRuntime.createRequestStoreForAPI(request, { pathname }, { tags: [], expirationsByCacheKind: new Map() }, undefined, undefined);
      return work.workAsyncStorage.run({ isStaticGeneration: false, route: pathname, page: pathname, incrementalCache: {} } as WorkStore, () => workUnit.workUnitAsyncStorage.run(context, operation));
    }
    const preview = (csv: string, slug = restaurant.slug, token = manager) => request(slug, () => actions.previewMenuImport(slug, JSON.stringify(readMenuCsv(csv))), token);
    const apply = (batchId: string, confirmation = true, slug = restaurant.slug, token = manager) => request(slug, () => actions.confirmMenuImport(slug, batchId, confirmation), token);
    const category = await prisma.category.create({ data: { restaurantId: restaurant.id, name: "خوراک‌های آزمایشی", slug: "food" } });
    const foreignCategory = await prisma.category.create({ data: { restaurantId: other.id, name: "خوراک آزمایشی دیگر", slug: "food" } });
    const item = await prisma.menuItem.create({ data: { restaurantId: restaurant.id, categoryId: category.id, name: "چلو آزمایشی", slug: "fixture-rice", priceInCents: 180_000, isAvailable: true } });
    const foreign = await prisma.menuItem.create({ data: { restaurantId: other.id, categoryId: foreignCategory.id, name: "سوپ آزمایشی دیگر", slug: "fixture-other", priceInCents: 85_000 } });
    const headers = "شناسه,دسته,نام,قیمت,وضعیت,افزودنی‌ها";
    const price = async (id: string) => (await prisma.menuItem.findUniqueOrThrow({ where: { id } })).priceInCents;
    const count = () => prisma.menuItem.count({ where: { restaurantId: restaurant.id } });

    await t.test("preview distinguishes creates, stable-id updates, duplicate and invalid rows without editing the menu", async () => {
      const file = `${headers}\r\n${item.id},,,۱۹۵۰۰۰,,\r\n,دسر آزمایشی,کیک دارچین,۹۵۰۰۰,ناموجود,خامه=۱۰۰۰۰ | دارچین=۰\r\n,دسر آزمایشی,نوشیدنی تکراری,۸۰۰۰۰,موجود,\r\n,دسر آزمایشی,نوشيدني  تكراري,۹۰۰۰۰,موجود,\r\n${foreign.id},,,۹۹۹۹۹,,\r\n,دسر آزمایشی,آیتم خطادار,منفی,موجود,`;
      const proposal = await preview(file);
      assert.ok(proposal.success && proposal.data);
      assert.deepEqual(proposal.data.rows.map(row => row.status), ["update", "create", "duplicate", "duplicate", "error", "error"]);
      assert.equal(proposal.data.batchId, undefined);
      assert.equal(await count(), 1);
      assert.equal(await price(item.id), 180_000);
      assert.equal(await price(foreign.id), 85_000);
      assert.equal(await prisma.menuImportBatch.count({ where: { restaurantId: restaurant.id } }), 0);
    });

    await t.test("only the reviewed clean batch is applied and duplicate confirmation returns the same outcome", async () => {
      const file = `${headers}\r\n${item.id},دسته اشتباه,نام اشتباه,"۱۹۵٬۰۰۰",ناموجود,\r\n,دسر آزمایشی,کیک دارچین,۹۵۰۰۰,ناموجود,خامه=۱۰۰۰۰ | دارچین=۰`;
      const proposal = await preview(file);
      assert.ok(proposal.data?.batchId, proposal.message);
      const { batchId } = proposal.data;
      assert.equal(await price(item.id), 180_000);
      assert.equal(await count(), 1);
      assert.equal((await apply(batchId, false)).success, false);
      assert.equal((await apply(batchId, true, other.slug)).success, false);
      assert.equal((await apply(batchId, true, restaurant.slug, secondManager)).success, false);
      await assert.rejects(preview(file, restaurant.slug, hallStaff), (error: unknown) => !!error && typeof error === "object" && "status" in error && error.status === 403);
      const results = await Promise.all([apply(batchId), apply(batchId)]);
      assert.deepEqual(results.map(response => response.data?.alreadyApplied).sort(), [false, true]);
      assert.deepEqual(results.map(response => [response.data?.created, response.data?.updated, response.data?.categories]), [[1, 1, 1], [1, 1, 1]]);
      const updated = await prisma.menuItem.findUniqueOrThrow({ where: { id: item.id } });
      assert.deepEqual([updated.name, updated.categoryId, updated.isAvailable, updated.priceInCents], [item.name, category.id, true, 195_000]);
      const created = await prisma.menuItem.findFirstOrThrow({ where: { restaurantId: restaurant.id, name: "کیک دارچین" }, include: { category: true } });
      assert.deepEqual([created.category.name, created.priceInCents, created.isAvailable], ["دسر آزمایشی", 95_000, false]);
      assert.deepEqual(readModifierGroups(created.modifierGroups)[0].options.map(option => [option.name, option.priceInCents]), [["خامه", 10_000], ["دارچین", 0]]);
      assert.equal(await count(), 2);
      assert.equal(await prisma.auditLog.count({ where: { restaurantId: restaurant.id, action: "menu.import_applied", entityId: batchId } }), 1);
      assert.equal((await apply(batchId)).data?.alreadyApplied, true);
      assert.deepEqual((await preview(file)).data?.rows.map(row => row.status), ["unchanged", "duplicate"]);
    });

    await t.test("a changed item, currency or capacity rolls back the batch", async () => {
      const file = `${headers}\r\n${item.id},,,۲۱۰۰۰۰,,\r\n,دسته جدید,خوراک بعدی,۹۰۰۰۰,موجود,`;
      const stale = await preview(file);
      assert.ok(stale.data?.batchId);
      await prisma.menuItem.update({ where: { id: item.id }, data: { priceInCents: 200_000 } });
      const conflict = await apply(stale.data.batchId);
      assert.equal(conflict.success, false);
      assert.match(conflict.message, /بعد از پیش‌نمایش تغییر/);
      assert.equal(await count(), 2);
      assert.equal(await prisma.category.count({ where: { restaurantId: restaurant.id, name: "دسته جدید" } }), 0);
      assert.equal((await prisma.menuImportBatch.findUniqueOrThrow({ where: { id: stale.data.batchId } })).appliedAt, null);
      const next = await preview(file);
      assert.ok(next.data?.batchId);
      await prisma.restaurant.update({ where: { id: restaurant.id }, data: { currency: "IRR" } });
      assert.match((await apply(next.data.batchId)).message, /واحد پول رستوران تغییر کرده/);
      await prisma.restaurant.update({ where: { id: restaurant.id }, data: { currency: "TOMAN" } });
      await prisma.subscriptionPlan.update({ where: { id: planId }, data: { maxMenuItems: 2 } });
      assert.match((await apply(next.data.batchId)).message, /ظرفیت پلن/);
      assert.equal(await price(item.id), 200_000);
      assert.equal(await count(), 2);
    });

    await t.test("editable draft rows use the same preview and require an explicit confirmation", async () => {
      await prisma.subscriptionPlan.update({ where: { id: planId }, data: { maxMenuItems: 10 } });
      const [edited, needsReview] = parseMenuDraft("نوشیدنی تازه:\nلاته ۱۸۰٬۰۰۰ تومان\nچای سبز");
      const verifyDraft = (rows: ReturnType<typeof parseMenuDraft>) => request(restaurant.slug,
        () => actions.previewMenuImport(restaurant.slug, JSON.stringify(menuDraftImportRows(rows))));
      const incomplete = await verifyDraft([edited, needsReview]);
      assert.deepEqual(incomplete.data?.rows.map(row => row.status), ["create", "error"]);
      assert.equal(incomplete.data?.batchId, undefined);
      const proposal = await verifyDraft([{ ...edited, price: "۱۷۵٬۰۰۰" }, { ...needsReview, price: "۱۰۰٬۰۰۰" }]);
      assert.ok(proposal.data?.batchId, proposal.message);
      assert.equal(await count(), 2);
      assert.equal((await apply(proposal.data.batchId)).data?.created, 2);
      const latte = await prisma.menuItem.findFirstOrThrow({ where: { restaurantId: restaurant.id, name: "لاته" }, include: { category: true } });
      assert.deepEqual([latte.priceInCents, latte.category.name], [175_000, "نوشیدنی تازه"]);
    });
  } finally {
    await prisma.restaurant.deleteMany({ where: { id: { in: restaurantIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    if (planId) await prisma.subscriptionPlan.deleteMany({ where: { id: planId } });
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await prisma.$disconnect();
  }
});
