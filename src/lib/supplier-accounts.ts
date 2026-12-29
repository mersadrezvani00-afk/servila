import "server-only";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { ownedAccountingBranches } from "./branch-accounting";
import { customerError } from "./customer-auth";
import { withPaymentTransaction } from "./payments/order-hold";
import { assertRestaurantPlanFeature } from "./plan-features";
import { parseShiftMoney } from "./pos-shifts";

export async function supplierInvoices(
  restaurantId: string,
  currency: string,
  db: Prisma.TransactionClient = prisma,
  only?: { supplier: string; invoice: string },
) {
  const [purchases, payments] = await Promise.all([
    db.inventoryMovement.groupBy({
      by: ["counterparty", "documentRef"],
      where: {
        restaurantId,
        kind: "PURCHASE",
        documentCurrency: currency,
        ...(only ? { counterparty: only.supplier, documentRef: only.invoice } : {}),
      },
      _sum: { costAmount: true },
      _max: { createdAt: true },
      orderBy: { _max: { createdAt: "desc" } },
    }),
    db.supplierPayment.findMany({
      where: { restaurantId, currency, ...only },
      orderBy: { createdAt: "desc" },
      select: { invoice: true, supplier: true, reference: true, amount: true, createdAt: true },
    }),
  ]);
  const index = new Map<string, typeof payments>();
  for (const p of payments) {
    const key = JSON.stringify([p.supplier, p.invoice]);
    if (!index.has(key)) index.set(key, []);
    index.get(key)!.push(p);
  }
  return purchases.map((row) => {
    const invoice = row.documentRef!,
      supplier = row.counterparty!,
      total = row._sum.costAmount ?? BigInt(0);
    const receipts = index.get(JSON.stringify([supplier, invoice])) ?? [];
    const paid = receipts.reduce((v, r) => v + r.amount, BigInt(0));
    return { supplier, invoice, total, paid, balance: total - paid, receipts };
  });
}
export async function recordSupplierPayment(actorUserId: string, restaurantId: string, raw: unknown) {
  const { supplier, invoice, reference, amount } = z
    .object({
      supplier: z.string().trim().min(1).max(100),
      invoice: z.string().trim().min(1).max(64),
      reference: z.string().trim().min(2).max(64),
      amount: z.string().max(24),
    })
    .parse(raw);
  return withPaymentTransaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Restaurant" WHERE id=${restaurantId} FOR UPDATE`;
    const branch = (await ownedAccountingBranches(actorUserId, tx)).find((b) => b.id === restaurantId);
    if (!branch) throw customerError("دسترسی به شعبه مجاز نیست.", 403);
    const { currency } = branch;
    await assertRestaurantPlanFeature(tx, restaurantId, "orders");
    const value = parseShiftMoney(amount, currency);
    const [entry] = await supplierInvoices(restaurantId, currency, tx, { supplier, invoice });
    if (!entry || !value || value <= 0 || BigInt(value) > entry.balance)
      throw customerError("مبلغ پرداخت نباید از ماندهٔ فاکتور بیشتر باشد.");
    return tx.supplierPayment.create({
      data: { actorUserId, restaurantId, supplier, invoice, reference, currency, amount: value },
    });
  });
}
