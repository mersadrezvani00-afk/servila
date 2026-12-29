import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { accountRoles, accountingBookInput, manualAccountingJournal, postAccountingMonth, reconcileAccountingBank, saveAccountingBook } from "./branch-accounting";
import { prisma } from "./prisma";

test("branch accounting imports each source once, reconciles bank movement and preserves closed periods", { skip: process.env.OPERATIONS_DB_TESTS !== "1" }, async () => {
  const database = new URL(process.env.DATABASE_URL!);
  assert.equal(database.host, "127.0.0.1:15432");
  assert.match(database.pathname, /test$/);
  const marker = "book-" + randomUUID();
  const owner = await prisma.user.create({ data: { email: `${marker}@example.invalid` } });
  const branches = await Promise.all([1, 2].map(index => prisma.restaurant.create({ data: { name: `${marker}-${index}`, slug: `${marker}-${index}`, currency: "TOMAN", timezone: "Asia/Tehran" } })));
  try {
    await prisma.restaurantUser.createMany({ data: branches.map(restaurant => ({ restaurantId: restaurant.id, userId: owner.id, role: "RESTAURANT_OWNER" })) });
    const account = accountingBookInput.parse({ name: marker, restaurantIds: branches.map(restaurant => restaurant.id),
      accounts: Object.fromEntries(Object.entries(accountRoles).map(([key, label], index) => [key, { label, code: String(100 + index) }])),
    });
    const book = await saveAccountingBook(owner.id, branches[0].id, account);
    const stamp = new Date("2020-12-03T09:00:00Z");
    const sale = await prisma.order.create({ data: { restaurantId: branches[0].id, orderNumber: 1, totalInCents: 150_000, currency: "TOMAN",
      createdAt: stamp, fulfilledAt: stamp, status: "COMPLETED",
      payments: { create: { restaurantId: branches[0].id, provider: "CARD", currency: "TOMAN", status: "SUCCEEDED", amountInCents: 150_000, paidAt: stamp } },
    } });
    await prisma.order.create({ data: { restaurantId: branches[1].id, orderNumber: 1, totalInCents: 40_000, currency: "TOMAN", createdAt: stamp, fulfilledAt: stamp, status: "COMPLETED",
      payments: { create: { restaurantId: branches[1].id, provider: "CASH", currency: "TOMAN", status: "SUCCEEDED", amountInCents: 40_000, paidAt: stamp } },
    } });
    const customer = await prisma.customerAccount.create({ data: { restaurantId: branches[0].id, phone: "09120000001" } });
    const wallet = await prisma.customerWallet.create({ data: { restaurantId: branches[0].id, customerId: customer.id, currency: "TOMAN" } });
    const walletSale = await prisma.order.create({ data: { restaurantId: branches[0].id, customerAccountId: customer.id, orderNumber: 2,
      totalInCents: 90_000, currency: "TOMAN", createdAt: stamp, fulfilledAt: stamp, status: "CANCELLED", fulfillmentType: "DELIVERY", deliveryStatus: "DELIVERED",
      payments: { create: { restaurantId: branches[0].id, provider: "WALLET", currency: "TOMAN", status: "REFUNDED", amountInCents: 90_000, paidAt: stamp } },
    } });
    assert.equal((await postAccountingMonth(owner.id, "2020-12", false)).count, 6);
    assert.equal((await postAccountingMonth(owner.id, "2020-12", false)).count, 0);
    const bank = await reconcileAccountingBank(owner.id, { id: randomUUID(), restaurantId: branches[0].id, month: "2020-12", statementNet: 145_000, reference: "Fixture bank statement" });
    assert.equal(bank.expectedNet, BigInt(150_000));
    assert.equal(bank.statementNet - bank.expectedNet, BigInt(-5000));
    await assert.rejects(postAccountingMonth(owner.id,"2099-12",true), /پایان ماه/);
    assert.ok((await postAccountingMonth(owner.id, "2020-12", true)).closed);
    const walletRefundDate = new Date("2021-01-03T09:00:00Z");
    await prisma.walletLedger.create({ data: { walletId: wallet.id, reference: `refund:${walletSale.id}`, delta: 90_000, balanceAfter: BigInt(90_000), createdAt: walletRefundDate } });
    assert.equal((await postAccountingMonth(owner.id, "2021-01", false)).count, 2);
    const walletRefundJournals = await prisma.accountingJournal.findMany({
      where: { bookId: book.id, sourceId: walletSale.id, dateKey: "2021-01-03" },
      orderBy: { sourceKey: "asc" }, select: { debit: true, credit: true, amount: true },
    });
    assert.deepEqual(walletRefundJournals, [
      { debit: "RECEIVABLE", credit: "CREDIT", amount: BigInt(90_000) },
      { debit: "RETURNS", credit: "RECEIVABLE", amount: BigInt(90_000) },
    ]);
    assert.equal((await postAccountingMonth(owner.id, "2021-01", false)).count, 0);
    const earlier = await prisma.accountingJournal.findFirstOrThrow({ where: { bookId: book.id, sourceKey: `sale:${sale.id}` } });
    const correction = { requestId: randomUUID(), restaurantId: branches[0].id, debit: "CASH" as const, credit: "EXPENSE" as const, amount: 1,
      memo: "Fixture reversal", correctionOf: earlier.id,
    };
    await assert.rejects(manualAccountingJournal(owner.id, { ...correction, dateKey: "2020-12-31" }), /بسته/);
    const reversed = await manualAccountingJournal(owner.id, { ...correction, dateKey: "2021-01-01" });
    assert.deepEqual([reversed.debit, reversed.credit, reversed.amount], [earlier.credit, earlier.debit, earlier.amount]);
    assert.equal((await manualAccountingJournal(owner.id, { ...correction, dateKey: "2021-01-01" })).id, reversed.id);
    await assert.rejects(manualAccountingJournal(owner.id, { ...correction, requestId: randomUUID(), dateKey: "2021-01-02" }), /قبلاً/);
  } finally {
    await prisma.accountingBook.deleteMany({ where: { ownerId: owner.id } });
    await prisma.restaurant.deleteMany({ where: { id: { in: branches.map(branch => branch.id) } } });
    await prisma.user.delete({ where: { id: owner.id } });
    await prisma.$disconnect();
  }
});
