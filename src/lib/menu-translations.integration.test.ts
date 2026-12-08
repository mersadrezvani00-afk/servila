import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { WorkStore } from "next/dist/server/app-render/work-async-storage.external";
import * as React from "react";
import { readMenuTranslations } from "./menu-translations";
import { prisma } from "./prisma";

test("tenant owner approval, plan and platform gates, shared checkout and locale projections", { skip: process.env.OPERATIONS_DB_TESTS !== "1" }, async t => {
  const database = new URL(process.env.DATABASE_URL!);
  assert.equal(database.hostname, "127.0.0.1");
  assert.equal(database.port, "15432");
  assert.match(database.pathname, /test$/);
  const origin = "http://127.0.0.1:3101", secret = "menu-translation-fixture-authorization-secret";
  const env = { AUTH_URL: origin, AUTH_SECRET: secret, AUTH_TRUST_HOST: "true", ORDER_TRACKING_SECRET: secret, REDIS_URL: "", OBSERVABILITY_STORAGE: "memory" };
  const previousEnv = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  const runtime = globalThis as typeof globalThis & { React?: typeof React }, priorReact = runtime.React;
  runtime.React = React;
  const slug = `menu-language-${randomUUID()}`;
  const restaurantIds: string[] = [], userIds: string[] = [];
  let planId = "", priorPlatform: boolean | null = null;
  try {
    await import("next/dist/server/node-environment");
    const [web, jwt, store, work, unit, { AfterContext }, translation, manager, publicMenu, { PublicMenuClient }, checkout] = await Promise.all([
      import("next/server"), import("next-auth/jwt"), import("next/dist/server/async-storage/request-store"),
      import("next/dist/server/app-render/work-async-storage.external"), import("next/dist/server/app-render/work-unit-async-storage.external"),
      import("next/dist/server/after/after-context"), import("@/app/dashboard/[restaurantSlug]/menu/translations/actions"),
      import("@/app/dashboard/[restaurantSlug]/menu/translations/page"), import("@/app/m/[restaurantSlug]/[menuSlug]/page"),
      import("@/components/public-menu/public-menu-client"), import("@/app/m/[restaurantSlug]/[menuSlug]/actions"),
    ]);
    const oldPlatform = await prisma.platformSetting.findUnique({ where: { key: "platform" }, select: { enableMultiLanguage: true } });
    priorPlatform = oldPlatform?.enableMultiLanguage ?? null;
    const platform = (enableMultiLanguage: boolean) => prisma.platformSetting.upsert({
      where: { key: "platform" }, create: { key: "platform", enableMultiLanguage }, update: { enableMultiLanguage },
    });
    await platform(false);
    const restaurant = await prisma.restaurant.create({ data: { slug, name: "رستوران آزمایشی", timezone: "Asia/Tehran",
      locale: "fa-IR", currency: "TOMAN", orderMode: "OPEN", orderingMode: "ORDER_ACTIVE", paymentMode: "CASH_ONLY" } });
    restaurantIds.push(restaurant.id);
    const foreign = await prisma.restaurant.create({ data: { slug: `${slug}-foreign`, name: "رستوران آزمایشی دوم" } });
    restaurantIds.push(foreign.id);
    const restaurantId = restaurant.id;
    const newUser = (role: "RESTAURANT_OWNER" | "STAFF") => prisma.user.create({ data: { email: `${slug}-${role}@example.invalid`,
      restaurantUsers: { create: { restaurantId, role } } } });
    const owner = await newUser("RESTAURANT_OWNER"), staff = await newUser("STAFF");
    userIds.push(owner.id, staff.id);
    const plan = await prisma.subscriptionPlan.create({ data: { slug, name: slug, interval: "MONTHLY", priceInCents: 1, allowMultiLanguage: false } });
    planId = plan.id;
    await prisma.subscription.create({ data: { restaurantId, planId, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 3600_000), currentPeriodEnd: new Date(Date.now() + 3600_000) } });
    const category = await prisma.category.create({ data: { restaurantId, name: "غذاهای آزمایشی", slug: "food" } });
    const outsider = await prisma.category.create({ data: { restaurantId: foreign.id, name: "دستهٔ آزمایشی دیگر", slug: "other" } });
    const stock = await prisma.inventoryResource.create({ data: { restaurantId, name: "افزودنی آزمایشی", currency: "TOMAN", quantityMilli: 1000 } });
    const groupId = randomUUID(), optionId = randomUUID(), alternativeId = randomUUID();
    const groups = [{ id: groupId, name: "افزودنی", minSelections: 0, maxSelections: 1, options: [
      { id: optionId, name: "سس گوجه", priceInCents: 8_500, isAvailable: true },
      { id: alternativeId, name: "سس سبز", priceInCents: 4_500, isAvailable: true },
    ] }];
    const dish = await prisma.menuItem.create({ data: { restaurantId, categoryId: category.id, slug: "dish", name: "خوراک آزمایشی",
      description: "توضیح فارسی", priceInCents: 120_000, modifierGroups: groups,
      inventoryRecipe: { base: [], options: [{ optionId, entries: [{ resourceId: stock.id, quantityMilli: 1000 }] }] } } });
    const fallback = await prisma.menuItem.create({ data: { restaurantId, categoryId: category.id, slug: "fallback", name: "نوشیدنی آزمایشی", priceInCents: 10_000 } });
    const sessionCookie = "mizino.session-token";
    const authCookie = async (id: string) => `${sessionCookie}=${await jwt.encode({
      secret, salt: sessionCookie, token: { id, role: "USER", sessionVersion: 0 },
    })}`;
    const ownerCookie = await authCookie(owner.id), staffCookie = await authCookie(staff.id);
    let calls = 0;
    async function request<T>(path: string, action: () => T | Promise<T>, cookie = "") {
      const req = new web.NextRequest(`${origin}${path}`, { headers: { host: "127.0.0.1:3101", cookie, "x-forwarded-for": `192.0.2.${++calls}` } });
      const pathname = req.nextUrl.pathname;
      const requestStore = store.createRequestStoreForAPI(req, { pathname }, { tags: [], expirationsByCacheKind: new Map() }, undefined, undefined);
      const closes: (() => void)[] = [], pending: Promise<unknown>[] = [];
      const afterContext = new AfterContext({ waitUntil: task => { pending.push(task); }, onClose: close => { closes.push(close); }, onTaskError: undefined });
      const workStore = { isStaticGeneration: false, page: pathname, route: pathname, incrementalCache: {}, afterContext } as WorkStore;
      const result = await work.workAsyncStorage.run(workStore, () => unit.workUnitAsyncStorage.run(requestStore, action));
      closes.forEach(close => close());
      await Promise.all(pending);
      return result;
    }
    const form = (fields: Record<string, string>) => {
      const result = new FormData(); for (const [key, value] of Object.entries(fields)) result.set(key, value); return result;
    };
    const dashboard = `/dashboard/${slug}/menu/translations`;
    const select = (language: string, cookie = ownerCookie) => request(dashboard, () => translation.saveMenuLanguage(form({ restaurantSlug: slug, language })), cookie);
    const save = async (entity: "category" | "item", entityId: string, step: "draft" | "publish", texts: Record<string, string> = {}, options: { language?: string; cookie?: string; version?: string } = {}) => {
      const where = { id: entityId };
      const row = entity === "category" ? await prisma.category.findUniqueOrThrow({ where }) : await prisma.menuItem.findUniqueOrThrow({ where });
      return request(dashboard, () => translation.saveMenuTranslation(form({ restaurantSlug: slug, entity, entityId, step,
        language: options.language ?? "en", version: options.version ?? row.updatedAt.toISOString(), ...texts })), options.cookie ?? ownerCookie);
    };
    async function menu(language?: string) {
      const view = await request(`/m/${slug}/main?skipTable=1`, () => publicMenu.default({
        params: Promise.resolve({ restaurantSlug: slug, menuSlug: "main" }),
        searchParams: Promise.resolve({ skipTable: "1", lang: language }),
      }));
      const client = React.Children.toArray(view.props.children).find(element => React.isValidElement(element) && element.type === PublicMenuClient);
      assert.ok(React.isValidElement<React.ComponentProps<typeof PublicMenuClient>>(client));
      return { ...client.props, dish: client.props.restaurant.categories[0].menuItems.find(item => item.id === dish.id)! };
    }
    const check = (result: { success: boolean; message: string }) => assert.ok(result.success, result.message);
    const hasPlan = (allowMultiLanguage: boolean) => prisma.subscriptionPlan.update({ where: { id: planId }, data: { allowMultiLanguage } });

    await t.test("read and write paths require platform, applicable plan and owner permission", async () => {
      await platform(true);
      assert.equal((await select("en")).success, false);
      assert.equal((await menu("en")).restaurant.menuSecondaryLanguage, undefined);
      await hasPlan(true); await platform(false);
      assert.equal((await select("en")).success, false);
      await platform(true);
      assert.equal((await select("tr")).success, false);
      assert.equal((await select("en", staffCookie)).success, false);
      await assert.rejects(() => request(dashboard, () => manager.default({ params: Promise.resolve({ restaurantSlug: slug }) }), staffCookie));
      check(await select("en"));
      assert.equal((await menu("en")).initialLanguage, "en");
      assert.equal((await menu("ar")).initialLanguage, undefined);
      assert.equal((await save("category", outsider.id, "draft", { name: "Wrong tenant" })).success, false);
    });

    await t.test("only approved text is projected and later drafts stay private", async () => {
      check(await save("category", category.id, "draft", { name: "Test dishes", description: "Restaurant sample catalog" }));
      check(await save("item", dish.id, "draft", { name: "Test main dish", description: "Approved sample description",
        [`group-${groupId}`]: "Add-ons", [`option-${optionId}`]: "Tomato sauce" }));
      const unpublished = await menu("en");
      assert.equal(unpublished.dish.translated, undefined);
      assert.doesNotMatch(JSON.stringify(unpublished), /Test dishes|Test main dish|Tomato sauce|menuTranslations/);
      check(await save("category", category.id, "publish"));
      const previousVersion = (await prisma.menuItem.findUniqueOrThrow({ where: { id: dish.id } })).updatedAt.toISOString();
      check(await save("item", dish.id, "publish"));
      assert.equal((await save("item", dish.id, "draft", { name: "Unrelated draft" }, { version: previousVersion })).success, false);
      check(await save("item", dish.id, "draft", { name: "Private revised draft" }));
      const published = await menu("en");
      assert.equal(published.restaurant.categories[0].translated?.name, "Test dishes");
      assert.equal(published.dish.translated?.name, "Test main dish");
      assert.equal(published.dish.translated?.groups?.[groupId].options?.[optionId], "Tomato sauce");
      assert.equal(published.dish.translated?.groups?.[groupId].options?.[alternativeId], undefined);
      assert.equal(published.restaurant.categories[0].menuItems.find(item => item.id === fallback.id)?.translated, undefined);
      assert.doesNotMatch(JSON.stringify(published), /Private revised draft|menuTranslations/);
    });

    await t.test("switching the second language preserves earlier approvals and disabling gates excludes them", async () => {
      check(await select("ar"));
      check(await save("item", dish.id, "draft", { name: "طبق تجريبي" }, { language: "ar" }));
      check(await save("item", dish.id, "publish", {}, { language: "ar" }));
      assert.equal((await menu("ar")).dish.translated?.name, "طبق تجريبي");
      assert.equal((await menu("en")).initialLanguage, undefined);
      const both = form({ restaurantSlug: slug, languageSelection: "multiple" });
      both.append("languages", "en");
      both.append("languages", "ar");
      check(await request(dashboard, () => translation.saveMenuLanguage(both), ownerCookie));
      assert.deepEqual((await menu()).restaurant.menuLanguages, ["en", "ar"]);
      assert.equal((await menu("ar")).initialLanguage, "ar");
      assert.equal((await menu("ar")).dish.translations?.ar?.name, "طبق تجريبي");
      assert.equal((await menu("en")).dish.translations?.en?.name, "Test main dish");
      check(await select("en"));
      assert.equal((await menu("en")).dish.translated?.name, "Test main dish");
      await hasPlan(false);
      assert.equal((await menu("en")).dish.translated, undefined);
      assert.equal((await save("item", dish.id, "publish")).success, false);
      await hasPlan(true); await platform(false);
      assert.equal((await menu("en")).dish.translated, undefined);
      await platform(true);
      assert.equal(readMenuTranslations((await prisma.menuItem.findUniqueOrThrow({ where: { id: dish.id } })).menuTranslations).ar?.published?.texts.name, "طبق تجريبي");
    });

    await t.test("both languages use the actual price, option ID and stock, and edited words fall back", async () => {
      await prisma.menuItem.update({ where: { id: dish.id }, data: { priceInCents: 125_000 } });
      const [fa, en] = await Promise.all([menu(), menu("en")]);
      assert.equal(fa.dish.priceInCents, 125_000);
      assert.equal(en.dish.priceInCents, fa.dish.priceInCents);
      assert.equal(en.dish.translated?.name, "Test main dish");
      assert.deepEqual(en.dish.modifierGroups, fa.dish.modifierGroups);
      const cart = [{ id: dish.id, quantity: 1, selections: [{ groupId, optionId }], expectedUnitPriceInCents: 133_500 }];
      const record = await request(`/m/${slug}/main?lang=en`, () => checkout.createTableOrder({ success: false, message: "" }, form({
        restaurantSlug: slug, paymentMethod: "CASH", fulfillmentType: "DINE_IN", idempotencyKey: randomUUID(), cart: JSON.stringify(cart),
      })));
      check(record);
      const order = await prisma.order.findUniqueOrThrow({ where: { id: record.data!.orderId }, include: { items: true } });
      assert.equal(order.totalInCents, 133_500);
      assert.equal(order.items[0].itemNameSnapshot, dish.name);
      assert.match(order.items[0].itemNotes!, /سس گوجه/);
      for (const language of [undefined, "en"]) {
        assert.deepEqual((await menu(language)).dish.stockUnavailableOptionIds, [optionId]);
      }
      await prisma.menuItem.update({ where: { id: dish.id }, data: { name: "خوراک آزمایشی با نام تازه" } });
      const changed = await menu("en");
      assert.equal((await save("item", dish.id, "publish")).success, false);
      assert.equal(changed.dish.translated?.name, undefined);
      assert.equal(changed.dish.translated?.description, "Approved sample description");
      assert.equal(changed.dish.translated?.groups?.[groupId].options?.[optionId], "Tomato sauce");
    });
  } finally {
    runtime.React = priorReact;
    if (restaurantIds.length) await prisma.restaurant.deleteMany({ where: { id: { in: restaurantIds } } });
    if (userIds.length) await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    if (planId) await prisma.subscriptionPlan.deleteMany({ where: { id: planId } });
    if (priorPlatform !== null) await prisma.platformSetting.updateMany({ where: { key: "platform" }, data: { enableMultiLanguage: priorPlatform } });
    else await prisma.platformSetting.deleteMany({ where: { key: "platform" } });
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await prisma.$disconnect();
  }
});
