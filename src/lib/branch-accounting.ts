import "server-only";
import type { AccountingBook, Prisma } from "@prisma/client";
import { z } from "zod";
import { customerError } from "./customer-auth";
import { hasOrderHandoff } from "./order-feedback";
import { withPaymentTransaction } from "./payments/order-hold";
import { prisma } from "./prisma";
import { restaurantDateRange } from "./restaurant-dates";
import { localClock } from "./restaurant-operation-options";

export const accountRoles = {
  SALES: "فروش", RETURNS: "برگشت از فروش", RECEIVABLE: "دریافتنی", CASH: "صندوق", BANK: "بانک",
  INVENTORY: "موجودی کالا", COGS: "بهای تمام‌شده", EXPENSE: "هزینه", CLEARING: "حساب تسویه", CREDIT: "اعتبار مشتری", TAX: "مالیات پرداختنی",
};
export type AccountRole = keyof typeof accountRoles;
const zero = BigInt(0);
export const accountRole = z.enum(Object.keys(accountRoles) as [AccountRole, ...AccountRole[]]);
const mapping = z.record(accountRole, z.object({ code: z.string().trim().min(1).max(20), label: z.string().trim().min(2).max(100) }))
  .refine(value => new Set(Object.values(value).map(account => account.code)).size === Object.keys(accountRoles).length);
export const monthKey = z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/);
export const accountingBookInput = z.object({
  name: z.string().trim().min(2).max(100), restaurantIds: z.array(z.cuid()).min(1).max(25),
  accounts: mapping,
}).refine(data => new Set(data.restaurantIds).size === data.restaurantIds.length);

export function ownedAccountingBranches(ownerId: string, db: Prisma.TransactionClient = prisma) {
  return db.restaurant.findMany({
    where: { status: "ACTIVE", users: { some: { userId: ownerId, role: "RESTAURANT_OWNER", isActive: true, user: { isActive: true } } } },
    select: { id: true, slug: true, name: true, currency: true, timezone: true, accountingBranch: { select: { bookId: true } } },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
}

export function saveAccountingBook(ownerId: string, baseRestaurantId: string, input: z.infer<typeof accountingBookInput>) {
  return withPaymentTransaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id=${ownerId} AND "isActive" FOR UPDATE`;
    const branches = await ownedAccountingBranches(ownerId, tx);
    const base = branches.find(branch => branch.id === baseRestaurantId);
    const previous = await tx.accountingBook.findUnique({ where: { ownerId } });
    const currency = previous?.currency ?? base?.currency;
    if (!base || !currency) throw customerError("دسترسی شعبهٔ اصلی معتبر نیست.", 403);
    if (input.restaurantIds.some(id => !branches.some(branch => branch.id === id && branch.currency === currency &&
      (!branch.accountingBranch || branch.accountingBranch.bookId === previous?.id)))) {
      throw customerError("فقط شعبه‌های تحت مالکیت و دارای واحد پول دفتر قابل افزودن‌اند.", 409);
    }
    if (previous) {
      await tx.$queryRaw`SELECT id FROM "AccountingBook" WHERE id=${previous.id} FOR UPDATE`;
      if (await tx.accountingJournal.findFirst({ where: { bookId: previous.id, restaurantId: { notIn: input.restaurantIds } }, select: { id: true } })) {
        throw customerError("شعبه‌ای که سند ثبت‌شده دارد باید در دفتر بماند.", 409);
      }
    }
    const book = await tx.accountingBook.upsert({
      where: { ownerId }, create: { ownerId, name: input.name, accounts: input.accounts, currency, timezone: base.timezone },
      update: { name: input.name, accounts: input.accounts },
    });
    await tx.accountingBranch.deleteMany({ where: { bookId: book.id, restaurantId: { notIn: input.restaurantIds } } });
    await tx.accountingBranch.createMany({ data: input.restaurantIds.map(restaurantId => ({ restaurantId, bookId: book.id })), skipDuplicates: true });
    const selected = await tx.accountingBranch.count({ where: { bookId: book.id, restaurantId: { in: input.restaurantIds } } });
    if (selected !== input.restaurantIds.length) throw customerError("عضویت شعبه هم‌زمان تغییر کرده است.", 409);
    return book;
  });
}

async function lockBook(tx: Prisma.TransactionClient, ownerId: string) {
  await tx.$queryRaw`SELECT id FROM "AccountingBook" WHERE "ownerId"=${ownerId} FOR UPDATE`;
  const book = await tx.accountingBook.findUnique({ where: { ownerId } });
  if (!book) throw customerError("حساب‌های دفتر و شعبه‌ها را ابتدا تنظیم کنید.", 409);
  const branches = (await ownedAccountingBranches(ownerId, tx)).filter(branch => branch.accountingBranch?.bookId === book.id);
  if (!branches.length) throw customerError("شعبهٔ مجاز در دفتر وجود ندارد.", 403);
  return { book, branches };
}

export function accountingRange(month: string, timezone: string) {
  const first = `${month}-01`;
  const date = new Date(`${first}T12:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + 1, 0);
  const last = date.toISOString().slice(0, 10);
  return { first, last, window: restaurantDateRange(first, last, timezone)! };
}

const paymentAccount = (provider: string): AccountRole => provider === "CASH" ? "CASH" :
  provider === "WALLET" ? "CREDIT" : ["CARD", "STRIPE", "ZARINPAL", "BANK_TRANSFER", "GATEWAY"].includes(provider) ? "BANK" : "CLEARING";

async function collectMonth(tx: Prisma.TransactionClient, book: AccountingBook, ids: string[], ownerId: string, month: string) {
  const { window } = accountingRange(month, book.timezone);
  const scope = { restaurantId: { in: ids }, currency: book.currency };
  const [orders, payments, refunds, moves, walletRefunds, deposits, resolved, documents, corrections, supplierPayments] = await Promise.all([
    tx.order.findMany({ where: { ...scope, OR: [{ fulfilledAt: window }, { fulfilledAt: null, createdAt: window, status: { in: ["READY", "SERVED", "COMPLETED"] } }] },
      select: { id: true, restaurantId: true, totalInCents: true, taxInCents: true, createdAt: true, fulfilledAt: true, status: true, fulfillmentType: true, deliveryStatus: true,
        inventoryAllocations: { where: { status: "DEDUCTED", currency: book.currency }, select: { costInCents: true } },
      },
    }),
    tx.payment.findMany({ where: { ...scope, provider: { not: "MANUAL" }, status: { in: ["SUCCEEDED", "REFUNDED"] }, paidAt: window,
      OR: [{ orderId: { not: null } }, { walletPurchaseId: { not: null } }],
    }, select: { id: true, provider: true, paidAt: true, amountInCents: true, orderId: true, walletPurchaseId: true, restaurantId: true } }),
    tx.posRefund.findMany({ where: { ...scope, createdAt: window }, select: { id: true, restaurantId: true, createdAt: true, provider: true, refundMethod: true,
      amountInCents: true, payment: { select: { orderId: true, order: { select: { id: true, fulfilledAt: true } } } },
    } }),
    tx.posCashMovement.findMany({ where: { restaurantId: { in: ids }, createdAt: window, shift: { currency: book.currency } },
      select: { id: true, restaurantId: true, amountInCents: true, createdAt: true, reason: true },
    }),
    tx.walletLedger.findMany({ where: { reference: { startsWith: "refund:" }, createdAt: window, wallet: { ...scope } }, select: {
      id: true, reference: true, delta: true, createdAt: true, wallet: { select: { restaurantId: true } },
    } }),
    tx.payment.findMany({where:{...scope,reservationId:{not:null},paidAt:window,status:{in:["SUCCEEDED","REFUNDED"]}},select:{id:true,restaurantId:true,reservationId:true,paidAt:true,amountInCents:true}}),
    tx.reservation.findMany({where:{restaurantId:{in:ids},depositResolvedAt:window,payment:{currency:book.currency}},include:{payment:true}}),
    tx.inventoryMovement.findMany({where:{restaurantId:{in:ids},documentCurrency:book.currency,documentRef:{not:null},createdAt:window}}),
    tx.courierSettlementAdjustment.findMany({where:{createdAt:window,settlement:scope},include:{settlement:{select:{restaurantId:true}}}}),
    tx.supplierPayment.findMany({where:{restaurantId:{in:ids},currency:book.currency,createdAt:window}}),
  ]);
  const fulfilledWalletOrders = await tx.order.findMany({
    where: { ...scope, fulfilledAt: { not: null }, id: { in: walletRefunds.map(refund => refund.reference.slice("refund:".length)) } },
    select: { id: true, restaurantId: true },
  });
  const fulfilledWalletOrderBranches = new Map(fulfilledWalletOrders.map(order => [order.id, order.restaurantId]));
  const rows: Prisma.AccountingJournalCreateManyInput[] = [];
  function add(restaurantId: string, key: string, sourceType: string, sourceId: string | null, time: Date, debit: AccountRole, credit: AccountRole, amount: bigint, memo: string) {
    if (amount <= zero) return;
    rows.push({ bookId: book.id, restaurantId, dateKey: localClock(time, book.timezone).date, sourceKey: key,
      sourceType, sourceId, debit, credit, amount, memo, actorUserId: ownerId,
    });
  }
  for (const order of orders) {
    if (!order.fulfilledAt && !hasOrderHandoff(order)) continue;
    const date = order.fulfilledAt ?? order.createdAt;
    add(order.restaurantId, `sale:${order.id}`, "order", order.id, date, "RECEIVABLE", "SALES", BigInt(order.totalInCents - order.taxInCents), "فروش سفارش تحویل‌شده");
    add(order.restaurantId, `tax:${order.id}`, "order", order.id, date, "RECEIVABLE", "TAX", BigInt(order.taxInCents), "مالیات فروش سفارش");
    add(order.restaurantId, `stock:${order.id}`, "order", order.id, date, "COGS", "INVENTORY", order.inventoryAllocations.reduce((sum, item) => sum + item.costInCents, zero), "بهای مصرف موجودی سفارش");
  }
  for (const p of deposits) add(p.restaurantId,"deposit:"+p.id,"deposit",p.reservationId,p.paidAt!,"BANK","CREDIT",BigInt(p.amountInCents),"دریافت بیعانه");
  for (const r of resolved) {
    if(!r.payment || r.payment.restaurantId!==r.restaurantId || !r.depositResolvedAt) continue;
    const refund=r.depositOutcome==="REFUND";
    add(r.restaurantId,"settle:"+r.id,"deposit",r.id,r.depositResolvedAt,"CREDIT",refund?"BANK":"RECEIVABLE",BigInt(r.payment.amountInCents),refund?"برگشت بیعانه":"کسر بیعانه از فاکتور");
  }
  for (const payment of payments) {
    if (payment.provider==="DEPOSIT") continue;
    const wallet = Boolean(payment.walletPurchaseId);
    add(payment.restaurantId, `receipt:${payment.id}`, wallet ? "wallet" : "order", payment.orderId ?? payment.walletPurchaseId,
      payment.paidAt!, paymentAccount(payment.provider), wallet ? "CREDIT" : "RECEIVABLE", BigInt(payment.amountInCents), wallet ? "خرید اعتبار مشتری" : "دریافت وجه سفارش");
  }
  for (const refund of refunds) {
    add(refund.restaurantId, `posrefund:${refund.id}`, "order", refund.payment.orderId, refund.createdAt,
      "RECEIVABLE", paymentAccount(refund.refundMethod ?? refund.provider), BigInt(refund.amountInCents), "برگشت وجه سفارش");
    if (refund.payment.order?.fulfilledAt) add(refund.restaurantId, `return:${refund.id}`, "order", refund.payment.orderId, refund.createdAt,
      "RETURNS", "RECEIVABLE", BigInt(refund.amountInCents), "برگشت از فروش");
  }
  for (const refund of walletRefunds) {
    const orderId = refund.reference.slice("refund:".length);
    add(refund.wallet.restaurantId, `walletrefund:${refund.id}`, "order", orderId, refund.createdAt, "RECEIVABLE", "CREDIT", BigInt(refund.delta), "برگشت به کیف پول");
    if (fulfilledWalletOrderBranches.get(orderId) === refund.wallet.restaurantId) {
      add(refund.wallet.restaurantId, `walletreturn:${refund.id}`, "order", orderId, refund.createdAt, "RETURNS", "RECEIVABLE", BigInt(refund.delta), "برگشت از فروش");
    }
  }
  for(const p of supplierPayments) add(p.restaurantId,"supplier:"+p.id,"supplier",p.id,p.createdAt,"CLEARING","BANK",p.amount,"پرداخت به "+p.supplier+" · "+p.invoice+" · "+p.reference);
  for (const doc of documents){
    const incoming=doc.kind==="PURCHASE" || doc.kind==="TRANSFER_IN";
    const contra=doc.kind==="WASTE"?"EXPENSE":"CLEARING";
    add(doc.restaurantId,"stockdoc:"+doc.id,"inventory",doc.id,doc.createdAt,incoming?"INVENTORY":contra,incoming?contra:"INVENTORY",doc.costAmount??zero,doc.reason);
  }
  // The original net cash movement posts against clearing. Reclassify the wage component only.
  for(const c of corrections){
    add(c.settlement.restaurantId,"courierwage:"+c.id,"courier",c.id,c.createdAt,c.wageDelta>0?"EXPENSE":"CLEARING",c.wageDelta>0?"CLEARING":"EXPENSE",BigInt(Math.abs(c.wageDelta)),c.reason);
  }
  for (const movement of moves) {
    const contra = movement.reason.startsWith("دستمزد پیک") ? "EXPENSE" : "CLEARING";
    const incoming = movement.amountInCents > 0;
    add(movement.restaurantId, `cash:${movement.id}`, "shift", movement.id, movement.createdAt,
      incoming ? "CASH" : contra, incoming ? contra : "CASH", BigInt(Math.abs(movement.amountInCents)), movement.reason);
  }
  let count = 0;
  for (let index = 0; index < rows.length; index += 500) {
    count += (await tx.accountingJournal.createMany({ data: rows.slice(index, index + 500), skipDuplicates: true })).count;
  }
  return count;
}

export function postAccountingMonth(ownerId: string, month: string, close: boolean) {
  return withPaymentTransaction(async tx => {
    const { book, branches } = await lockBook(tx, ownerId);
    const prior = await tx.accountingPeriod.findUnique({ where: { bookId_month: { bookId: book.id, month } } });
    if (prior) throw customerError("این دوره بسته شده است. اصلاح را در دورهٔ باز ثبت کنید.", 409);
    if (close && month >= localClock(new Date(),book.timezone).date.slice(0,7)) throw customerError("بستن دوره فقط پس از پایان ماه دفتر ممکن است.",409);
    if (month !== monthKey.parse(month)) throw customerError("بازهٔ دفتر معتبر نیست.");
    if (await tx.accountingBranch.count({ where: { bookId: book.id } }) !== branches.length) throw customerError("دسترسی یکی از شعبه‌های دفتر تغییر کرده است.", 403);
    const count = await collectMonth(tx, book, branches.map(branch => branch.id), ownerId, month);
    if (close) await tx.accountingPeriod.create({ data: { bookId: book.id, month, actorUserId: ownerId } });
    return { count, closed: close };
  });
}

export function manualAccountingJournal(ownerId: string, input: {
  requestId: string; restaurantId: string; dateKey: string; debit: AccountRole; credit: AccountRole; amount: number; memo: string; correctionOf?: string;
}) {
  return withPaymentTransaction(async tx => {
    const { book, branches } = await lockBook(tx, ownerId);
    const { restaurantId, dateKey, memo } = input;
    if (!branches.some(branch => branch.id === restaurantId)) throw customerError("شعبه در دفتر در دسترس نیست.", 403);
    const sourceKey = `manual:${input.requestId}`;
    const previous = await tx.accountingJournal.findUnique({ where: { bookId_sourceKey: { bookId: book.id, sourceKey } } });
    if (previous) return previous;
    if (await tx.accountingPeriod.findUnique({ where: { bookId_month: { bookId: book.id, month: dateKey.slice(0, 7) } } })) throw customerError("این دوره بسته است.", 409);
    const correction = input.correctionOf ? await tx.accountingJournal.findFirst({ where: { bookId: book.id, restaurantId, id: input.correctionOf } }) : null;
    if (input.correctionOf && !correction) throw customerError("سند مبنای اصلاح پیدا نشد.", 409);
    const debit = correction?.credit ?? input.debit, credit = correction?.debit ?? input.credit;
    const amount = correction?.amount ?? BigInt(input.amount);
    if (debit === credit || amount <= zero) throw customerError("دو حساب متفاوت و یک مبلغ مثبت وارد کنید.");
    if (correction && await tx.accountingJournal.findFirst({ where: { bookId: book.id, correctionOf: correction.id } })) throw customerError("برای این سند قبلاً ثبت معکوس انجام شده است.", 409);
    return tx.accountingJournal.create({ data: { bookId: book.id, actorUserId: ownerId, restaurantId, dateKey, amount, debit, credit,
      sourceType: correction ? "correction" : "manual", sourceKey, sourceId: correction?.id, correctionOf: correction?.id, memo,
    } });
  });
}

export function reconcileAccountingBank(ownerId: string, input: { id: string; restaurantId: string; month: string; statementNet: number; reference: string }) {
  return withPaymentTransaction(async tx => {
    const { book, branches } = await lockBook(tx, ownerId);
    if (!branches.some(branch => branch.id === input.restaurantId)) throw customerError("شعبه در دفتر در دسترس نیست.", 403);
    const prior = await tx.accountingReconciliation.findFirst({ where: { id: input.id, bookId: book.id, restaurantId: input.restaurantId } });
    if (prior) return prior;
    const { first, last } = accountingRange(input.month, book.timezone);
    const where = { bookId: book.id, restaurantId: input.restaurantId, dateKey: { gte: first, lte: last } };
    const [debit, credit] = await Promise.all([
      tx.accountingJournal.aggregate({ where: { ...where, debit: "BANK" }, _sum: { amount: true } }),
      tx.accountingJournal.aggregate({ where: { ...where, credit: "BANK" }, _sum: { amount: true } }),
    ]);
    return tx.accountingReconciliation.create({ data: { ...input, bookId: book.id, actorUserId: ownerId,
      expectedNet: (debit._sum.amount ?? zero) - (credit._sum.amount ?? zero), statementNet: BigInt(input.statementNet),
    } });
  });
}
