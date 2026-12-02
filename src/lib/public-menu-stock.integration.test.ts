import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { WorkStore } from "next/dist/server/app-render/work-async-storage.external";
import * as React from "react";
import { prisma } from "./prisma";

test("the public menu projects live size, addon and base availability without inventory records", { skip: process.env.OPERATIONS_DB_TESTS !== "1" }, async () => {
  const database = new URL(process.env.DATABASE_URL!);
  assert.equal(database.hostname, "127.0.0.1");
  assert.equal(database.port, "15432");
  assert.match(database.pathname, /test$/);
  const runtime = globalThis as typeof globalThis & { React?: typeof React };
  const priorReact = runtime.React;
  runtime.React = React;
  let restaurantId = "";
  try {
    await import("next/dist/server/node-environment");
    const [web, requestRuntime, work, workUnit, page, { PublicMenuClient }] = await Promise.all([
      import("next/server"), import("next/dist/server/async-storage/request-store"), import("next/dist/server/app-render/work-async-storage.external"),
      import("next/dist/server/app-render/work-unit-async-storage.external"), import("@/app/m/[restaurantSlug]/[menuSlug]/page"),
      import("@/components/public-menu/public-menu-client"),
    ]);
    const slug = `stock-menu-${randomUUID()}`;
    const restaurant = await prisma.restaurant.create({ data: { slug, name: "رستوران آزمایشی", status: "ACTIVE", currency: "TOMAN", timezone: "Asia/Tehran", orderMode: "OPEN", orderingMode: "ORDER_ACTIVE", paymentMode: "CASH_ONLY" } });
    restaurantId = restaurant.id;
    const category = await prisma.category.create({ data: { restaurantId, slug: "fixture-dishes", name: "آزمایشی" } });
    const resource = (name: string) => prisma.inventoryResource.create({ data: { restaurantId, name, quantityMilli: 1_000, unitCostInCents: 31_111, currency: "TOMAN" } });
    const base = await resource("fixture-recipe-base"), quota = await resource("fixture-recipe-size"), topping = await resource("fixture-recipe-addon");
    const size = randomUUID(), addon = randomUUID(), regular = randomUUID(), family = randomUUID(), mushroom = randomUUID(), olive = randomUUID(), disabled = randomUUID();
    const large = { id: family, name: "خانوادگی", priceInCents: 80_000, isAvailable: true };
    const modifiers = [
      { id: size, name: "اندازه", minSelections: 1, maxSelections: 1, options: [large, { id: regular, name: "معمولی", priceInCents: 0, isAvailable: true }] },
      { id: addon, name: "افزودنی", minSelections: 0, maxSelections: 3, options: [
        { id: mushroom, name: "قارچ اضافه", priceInCents: 25_000, isAvailable: true },
        { id: olive, name: "زیتون", priceInCents: 10_000, isAvailable: true },
        { id: disabled, name: "فلفل", priceInCents: 5_000, isAvailable: false },
      ] },
    ];
    const entries = [{ optionId: family, entries: [{ resourceId: quota.id, quantityMilli: 1_000 }] }, { optionId: mushroom, entries: [{ resourceId: topping.id, quantityMilli: 1_000 }] }];
    const common = { restaurantId, categoryId: category.id, priceInCents: 180_000 };
    await prisma.menuItem.createMany({ data: [
      { ...common, slug: "kebab", name: "چلو کباب کوبیده", modifierGroups: modifiers, inventoryRecipe: { base: [{ resourceId: base.id, quantityMilli: 1_000 }], options: entries } },
      { ...common, slug: "large-only", name: "چلو کباب خانوادگی", modifierGroups: [{ ...modifiers[0], options: [large] }], inventoryRecipe: { base: [], options: [entries[0]] } },
      { ...common, slug: "alternative", name: "چلو کباب سبزیجات" },
    ] });

    async function menu() {
      const url = new URL(`http://127.0.0.1:3101/m/${slug}/main?skipTable=1`);
      const request = new web.NextRequest(url, { headers: { host: "127.0.0.1:3101" } });
      const store = requestRuntime.createRequestStoreForAPI(request, { pathname: url.pathname }, { tags: [], expirationsByCacheKind: new Map() }, undefined, undefined);
      const screen = await work.workAsyncStorage.run({ isStaticGeneration: false, page: url.pathname, route: url.pathname } as WorkStore, () => workUnit.workUnitAsyncStorage.run(store, () => page.default({ params: Promise.resolve({ restaurantSlug: slug, menuSlug: "main" }), searchParams: Promise.resolve({ skipTable: "1" }) })));
      const props = React.Children.toArray(screen.props.children).find(element => React.isValidElement(element) && element.type === PublicMenuClient);
      assert.ok(React.isValidElement<React.ComponentProps<typeof PublicMenuClient>>(props));
      const items = props.props.restaurant.categories.flatMap(group => group.menuItems);
      const publicJson = JSON.stringify(items);
      for (const value of [base.id, quota.id, topping.id, base.name, quota.name, topping.name, "unitCostInCents", "quantityMilli", "inventoryRecipe"]) assert.ok(!publicJson.includes(value));
      return new Map(items.map(item => [item.slug, item]));
    }

    const before = (await menu()).get("kebab")!;
    assert.equal(before.isAvailable, true);
    assert.equal(before.stockUnavailableOptionIds, undefined);
    await prisma.inventoryResource.updateMany({ where: { restaurantId, id: { in: [quota.id, topping.id] } }, data: { quantityMilli: 0 } });
    const after = await menu();
    const dish = after.get("kebab")!, required = after.get("large-only")!;
    assert.equal(dish.isAvailable, true);
    assert.deepEqual(dish.stockUnavailableOptionIds, [family, mushroom]);
    assert.deepEqual(dish.modifierGroups?.flatMap(group => group.options.filter(option => option.isAvailable).map(option => option.id)), [regular, olive]);
    assert.equal(required.isAvailable, false);
    assert.equal(required.availabilityIssue, "required-options");
    assert.deepEqual(required.stockUnavailableOptionIds, [family]);
    assert.equal(after.get("alternative")?.isAvailable, true);

    await prisma.inventoryResource.update({ where: { id: base.id }, data: { quantityMilli: 0 } });
    const exhausted = (await menu()).get("kebab")!;
    assert.equal(exhausted.isAvailable, false);
    assert.equal(exhausted.availabilityIssue, "inventory");
    assert.equal(exhausted.stockUnavailableOptionIds, undefined);
  } finally {
    runtime.React = priorReact;
    if (restaurantId) await prisma.restaurant.delete({ where: { id: restaurantId } });
    await prisma.$disconnect();
  }
});
