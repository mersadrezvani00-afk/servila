import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { prisma } from "./prisma";
import { accountRoles, accountingBookInput, saveAccountingBook, postAccountingMonth } from "./branch-accounting";
import { recordSupplierPayment, supplierInvoices } from "./supplier-accounts";
import { branchMenuDiff, syncBranchMenu } from "./branch-menu";
import { recordStockDocument } from "./stock-documents";
import { csvRow } from "./journal-csv";
import { registrationFunnel } from "./settled-sales";

test("journal export preserves commas and quotes and neutralizes formulas", () => {
  assert.equal(csvRow(["  =3", 'a,"b"']), '"\'  =3","a,""b"""');
});
test(
  "purchase, waste, branch transfer, ledger and permissions",
  { skip: process.env.OPERATIONS_DB_TESTS !== "1" },
  async () => {
    const db = new URL(process.env.DATABASE_URL!);
    assert.equal(db.host, "127.0.0.1:15432");
    assert.match(db.pathname, /test$/);
    const slug = "stock-" + randomUUID();
    const owner = await prisma.user.create({ data: { email: slug + "@example.invalid" } });
    const plan = await prisma.subscriptionPlan.create({
      data: { slug, name: slug, interval: "MONTHLY", priceInCents: 10, allowOrdering: true, allowMenuManagement: true },
    });
    const branches = await Promise.all(
      [1, 2].map((n) =>
        prisma.restaurant.create({
          data: {
            name: slug + n,
            slug: slug + n,
            currency: "TOMAN",
            timezone: "Asia/Tehran",
            users: { create: { userId: owner.id, role: "RESTAURANT_OWNER" } },
            subscriptions: {
              create: {
                planId: plan.id,
                status: "ACTIVE",
                currentPeriodStart: new Date(0),
                currentPeriodEnd: new Date("2099-01-01"),
              },
            },
          },
        }),
      ),
    );
    const [a, b] = branches;
    try {
      await registrationFunnel();
      const book = await saveAccountingBook(
        owner.id,
        a.id,
        accountingBookInput.parse({
          name: slug,
          restaurantIds: [a.id, b.id],
          accounts: Object.fromEntries(
            Object.entries(accountRoles).map(([k, label], i) => [k, { code: String(100 + i), label }]),
          ),
        }),
      );
      const [item, target] = await Promise.all(
        branches.map((branch) =>
          prisma.inventoryResource.create({
            data: {
              restaurantId: branch.id,
              name: "قهوه",
              currency: "TOMAN",
              unit: "KG",
              quantityMilli: 1000,
              unitCostInCents: 1000,
            },
          }),
        ),
      );
      const purchase = {
        resourceId: item.id,
        kind: "PURCHASE" as const,
        documentRef: "INV-1",
        supplier: "آزمایش",
        quantityMilli: 1000,
        unitCost: 3000,
      };
      const run = (data: Parameters<typeof recordStockDocument>[2]) => recordStockDocument(owner.id, a.id, data);
      await assert.rejects(recordStockDocument("foreign", a.id, purchase));
      const attempts = await Promise.allSettled([run(purchase), run(purchase)]);
      assert.equal(attempts.filter((t) => t.status === "fulfilled").length, 1);
      const transfer = {
        kind: "TRANSFER_OUT" as const,
        resourceId: item.id,
        documentRef: "X-1",
        destinationId: b.id,
        quantityMilli: 1000,
      };
      await assert.rejects(run({ ...transfer, destinationId: a.id }));
      await assert.rejects(run({ ...transfer, quantityMilli: 3000 }));
      await run(transfer);
      await assert.rejects(run(transfer));
      await run({ kind: "WASTE", resourceId: item.id, quantityMilli: 500, documentRef: "W-1" });
      const from = await prisma.inventoryResource.findUniqueOrThrow({ where: { id: item.id } });
      const to = await prisma.inventoryResource.findUniqueOrThrow({ where: { id: target.id } });
      assert.deepEqual(
        [from.quantityMilli, from.unitCostInCents, to.quantityMilli, to.unitCostInCents],
        [500, 2000, 2000, 1500],
      );
      const month = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tehran" }).format(new Date()).slice(0, 7);
      assert.equal((await postAccountingMonth(owner.id, month, false)).count, 4);
      assert.equal((await postAccountingMonth(owner.id, month, false)).count, 0);
      const lines = await prisma.accountingJournal.findMany({ where: { bookId: book.id } });
      assert.equal(
        lines.reduce((sum, l) => sum + Number(l.amount) * (l.debit === "INVENTORY" ? 1 : -1), 0),
        2000,
      );
      const warehouse = await prisma.inventoryResource.create({
        data: { warehouse: "سردخانه", restaurantId: a.id, name: item.name, currency: a.currency, unit: item.unit },
      });
      const move = {
        ...transfer,
        documentRef: "X-2",
        quantityMilli: 200,
        destinationId: a.id,
        destinationWarehouse: "سردخانه",
      };
      await assert.rejects(run({ ...move, destinationWarehouse: "اصلی" }));
      await run(move);
      assert.equal(
        (await prisma.inventoryResource.findUniqueOrThrow({ where: { id: warehouse.id } })).quantityMilli,
        200,
      );
      const pay = (reference: string, amount: string, user = owner.id) =>
        recordSupplierPayment(user, a.id, {
          supplier: purchase.supplier,
          invoice: purchase.documentRef,
          reference,
          amount,
        });
      await assert.rejects(pay("01", "100", "foreign"));
      const paid = await Promise.allSettled([pay("02", "2000"), pay("03", "2000")]);
      assert.equal(paid.filter((p) => p.status === "fulfilled").length, 1);
      assert.equal((await supplierInvoices(a.id, a.currency))[0].balance, BigInt(1000));
      await pay("04", "1000");
      await assert.rejects(pay("04", "1"));
      assert.equal((await supplierInvoices(a.id, a.currency))[0].balance, BigInt(0));
      assert.equal((await supplierInvoices(b.id, b.currency)).length, 0);
      assert.equal((await postAccountingMonth(owner.id, month, false)).count, 4);
      for (const b0 of branches) {
        const c = await prisma.category.create({ data: { name: "دسته", slug: "category", restaurantId: b0.id } });
        await prisma.menuItem.create({
          data: {
            name: b0.name,
            restaurantId: b0.id,
            categoryId: c.id,
            slug: "black",
            priceInCents: b0.id === a.id ? 100 : 200,
          },
        });
      }
      const preview = await branchMenuDiff(owner.id, a.id, b.id);
      assert.equal(preview.rows.length, 1);
      const changes = { versions: [preview.rows[0].version], prices: true, names: false };
      await assert.rejects(syncBranchMenu("foreign", a.id, b.id, changes));
      await syncBranchMenu(owner.id, a.id, b.id, changes);
      await assert.rejects(syncBranchMenu(owner.id, a.id, b.id, changes));
      const [local] = await prisma.menuItem.findMany({ where: { restaurantId: b.id } });
      assert.equal(local.name, b.name);
      assert.equal(local.priceInCents, 100);
    } finally {
      await prisma.accountingBook.deleteMany({ where: { ownerId: owner.id } });
      await prisma.restaurant.deleteMany({ where: { id: { in: [a.id, b.id] } } });
      await prisma.subscriptionPlan.delete({ where: { id: plan.id } });
      await prisma.user.delete({ where: { id: owner.id } });
      await prisma.$disconnect();
    }
  },
);
