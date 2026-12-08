import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { prisma } from "./prisma";
import { advanceLaunchRequest, createLaunchRequest, readLaunchRequest } from "./restaurant-launch-requests";

test("an owner opens one launch request and staff move it through delivery", { skip: process.env.OPERATIONS_DB_TESTS !== "1" }, async () => {
  const database = new URL(process.env.DATABASE_URL!);
  assert.equal(database.hostname, "127.0.0.1");
  assert.equal(database.port, "15432");
  assert.match(database.pathname, /test$/);
  const slug = `launch-${randomUUID()}`;
  const restaurant = await prisma.restaurant.create({ data: { slug, name: "Launch test" } });
  const actor = await prisma.user.create({ data: { email: `${slug}@example.invalid` } });
  try {
    const form = new FormData();
    form.set("businessType", "کافه");
    form.set("branchCount", "۲");
    form.set("contactPhone", "۰۹۱۲۳۴۵۶۷۸۹");
    form.append("services", "MENU_ENTRY");
    form.set("menuFile", new File(["نام,قیمت"], "منو.csv", { type: "text/csv" }));
    const parsed = await readLaunchRequest(form);
    assert.ok("data" in parsed);
    assert.equal(parsed.data.branchCount, 2);
    assert.equal(parsed.data.contactPhone, "09123456789");
    assert.equal(parsed.data.fileName, "menu-source.csv");
    const created = await Promise.all([createLaunchRequest(restaurant.id, actor.id, parsed.data), createLaunchRequest(restaurant.id, actor.id, parsed.data)]);
    assert.equal(created.filter(Boolean).length, 1);
    const getRequest = () => prisma.restaurantLaunchRequest.findFirstOrThrow({ where: { restaurantId: restaurant.id } });
    const requested = await getRequest();
    assert.ok(requested.fileData?.length);

    async function change(row: Awaited<ReturnType<typeof getRequest>>, next: string) {
      const fields = new FormData();
      fields.set("id", row.id);
      fields.set("previous", row.status);
      fields.set("revision", row.updatedAt.toISOString());
      fields.set("next", next);
      fields.set("staffNotes", "پیام به مالک");
      return advanceLaunchRequest(fields, actor.id);
    }

    assert.equal(await change(requested, "DELIVERED"), false);
    assert.equal(await change(requested, "IN_PROGRESS"), true);
    assert.equal(await change(requested, "CANCELLED"), false);
    assert.equal(await change(await getRequest(), "READY"), true);
    assert.equal(await change(await getRequest(), "DELIVERED"), true);
    assert.equal((await getRequest()).staffNotes, "پیام به مالک");
    assert.equal(await createLaunchRequest(restaurant.id, actor.id, parsed.data), true);
  } finally {
    await prisma.restaurant.delete({ where: { id: restaurant.id } });
    await prisma.user.delete({ where: { id: actor.id } });
    await prisma.$disconnect();
  }
});
