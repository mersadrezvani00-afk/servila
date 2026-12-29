import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { activeMenuVisit, recordMenuVisit, restaurantMenuFunnel } from "./menu-analytics";
import { prisma } from "./prisma";
import { publicRestaurantDirectory, saveDirectoryListing } from "./restaurant-directory";

test("menu conversion deduplicates events and the directory honors explicit publication", { skip: process.env.OPERATIONS_DB_TESTS !== "1" }, async () => {
  const database = new URL(process.env.DATABASE_URL!);
  assert.equal(database.host, "127.0.0.1:15432");
  assert.match(database.pathname, /test$/);
  const slug = `menu-discovery-${randomUUID()}`;
  const restaurant = await prisma.restaurant.create({ data: { slug, name: "کافهٔ نمونه", timezone: "Asia/Tehran" } });
  const other = await prisma.restaurant.create({ data: { slug: `${slug}-other`, name: "رستوران خصوصی" } });
  try {
    process.env.APP_URL="https://qa.example.invalid";
    const {default:sitemap}=await import("../app/sitemap");
    const table = await prisma.table.create({ data: { name: "میز", code: "test", restaurantId: restaurant.id } });
    const urls=(await sitemap()).map(row=>row.url);
    assert.ok(urls.includes("https://qa.example.invalid/pricing"));
    assert.ok(!urls.some(url=>url.includes(slug)||url.includes(table.publicToken)||url.includes("/dashboard")));
    const category = await prisma.category.create({ data: { name: "دسته", slug: "test", restaurantId: restaurant.id } });
    const item = await prisma.menuItem.create({ data: { name: "قهوه", slug: "test", restaurantId: restaurant.id, categoryId: category.id, priceInCents: 150 } });
    const now = new Date("2026-12-08T12:00:00Z");
    const browserKey = randomUUID();
    const attempts = await Promise.all([1, 2, 3].map(() => recordMenuVisit(slug, { browserKey, qr: true, items: [item.id, item.id], checkout: true }, now)));
    assert.equal(new Set(attempts).size, 1);
    const id = attempts[0]!;
    assert.ok(await activeMenuVisit(prisma, id, restaurant.id, restaurant.timezone, now));
    assert.equal(await activeMenuVisit(prisma, id, other.id, restaurant.timezone, now), null);
    assert.equal(await activeMenuVisit(prisma, id, restaurant.id, restaurant.timezone, new Date("2026-12-09T12:00:00Z")), null);
    await recordMenuVisit(slug, { browserKey }, now);
    await recordMenuVisit(slug, { browserKey, tableToken: table.publicToken }, now);
    const publicRows = await restaurantMenuFunnel(restaurant.id, "2026-12-08", "2026-12-08");
    assert.deepEqual(publicRows.map(row => row.source).sort(), ["LINK", "MENU_QR", "TABLE_QR"]);
    const order = await prisma.order.create({ data: { restaurantId: restaurant.id, orderNumber: 1, status: "AWAITING_PAYMENT", menuVisitId: id } });
    const funnel = () => restaurantMenuFunnel(restaurant.id, "2026-12-08", "2026-12-08", "MENU_QR");
    assert.deepEqual(await funnel(), [{ source: "MENU_QR", visits: 1, itemViews: 1, checkouts: 1, converted: 0, orders: 0, sales: 0 }]);
    await prisma.order.update({ where: { id: order.id }, data: { status: "NEW" } });
    await prisma.order.create({ data: { restaurantId: restaurant.id, orderNumber: 2, status: "NEW", menuVisitId: id } });
    assert.deepEqual(await funnel(), [{ source: "MENU_QR", visits: 1, itemViews: 1, checkouts: 1, converted: 1, orders: 2, sales: 0 }]);
    await prisma.order.update({where:{id:order.id},data:{status:"REJECTED",totalInCents:150,currency:"TOMAN",payments:{create:{restaurantId:restaurant.id,amountInCents:150,currency:"TOMAN",provider:"CASH",status:"SUCCEEDED"}}}});
    assert.equal((await funnel())[0].sales,0);
    await prisma.order.update({where:{id:order.id},data:{status:"COMPLETED"}});
    assert.equal((await funnel())[0].sales,1);
    await prisma.payment.updateMany({where:{orderId:order.id},data:{status:"REFUNDED"}});
    assert.equal((await funnel())[0].sales,0);

    const imageUrl = `/uploads/images/${restaurant.id}/${randomUUID()}.webp`;
    assert.equal(saveDirectoryListing(other.id, { city: "کرج", venueType: "cafe", imageUrl, isPublished: true }), null);
    const draft = { city: "کرج", venueType: "cafe", imageUrl, isPublished: false };
    await saveDirectoryListing(restaurant.id, draft);
    assert.deepEqual((await publicRestaurantDirectory("كرج", "cafe", 1)).filter(row => row.slug === slug), []);
    await saveDirectoryListing(restaurant.id, { ...draft, isPublished: true });
    const published=(await sitemap()).map(row=>row.url);
    assert.ok(published.includes("https://qa.example.invalid/m/"+slug+"/main"));
    assert.ok(!published.some(url=>url.includes(table.publicToken)||url.includes(other.slug)));
    assert.deepEqual((await publicRestaurantDirectory("كرج", "cafe", 1)).filter(row => row.slug === slug),
      [{ name: restaurant.name, slug, city: "کرج", venueType: "cafe", imageUrl, hasAbout: false }]);
    assert.ok((await publicRestaurantDirectory("كافهٔ نمونه", "", 1)).some(row => row.slug === slug));
    await saveDirectoryListing(restaurant.id, draft);
    assert.ok(!(await publicRestaurantDirectory("کرج", "cafe", 1)).some(row => row.slug === slug));
  } finally {
    await prisma.restaurant.deleteMany({ where: { id: { in: [restaurant.id, other.id] } } });
    await prisma.$disconnect();
  }
});
