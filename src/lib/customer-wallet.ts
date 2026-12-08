import "server-only";
import { createHash, createHmac } from "node:crypto";
import type { Prisma, WalletPurchase } from "@prisma/client";
import { customerError } from "./customer-auth";
import { withPaymentTransaction } from "./payments/order-hold";
import { prisma } from "./prisma";

type WalletScope = { customerId: string; restaurantId: string; currency: string };
const maxMoney = 2_147_483_647;
const digest = (code: string) => createHash("sha256").update(code).digest("hex");

export function giftCode(purchase: { id: string; restaurantId: string }) {
  const key = process.env.ORDER_TRACKING_SECRET || process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!key || key.length < 32) throw customerError("صدور کارت هدیه در دسترس نیست.", 503);
  return createHmac("sha256", key).update(`servila-gift:${purchase.restaurantId}:${purchase.id}`).digest("hex").slice(0, 28).toUpperCase();
}

export function walletBalance(scope: WalletScope) {
  return prisma.customerWallet.findUnique({ where: { customerId_restaurantId_currency: scope }, select: { balance: true } });
}

export async function walletEntry(tx: Prisma.TransactionClient, scope: WalletScope, reference: string, delta: number) {
  if (!Number.isInteger(delta) || !delta || Math.abs(delta) > maxMoney) throw customerError("مبلغ کیف پول معتبر نیست.");
  if (delta > 0) await tx.customerWallet.createMany({ data: scope, skipDuplicates: true });
  const wallet = await tx.customerWallet.findUnique({ where: { customerId_restaurantId_currency: scope }, select: { id: true } });
  if (!wallet) throw customerError("اعتبار کیف پول کافی نیست.", 409);
  await tx.$queryRaw`SELECT id FROM "CustomerWallet" WHERE id=${wallet.id} FOR UPDATE`;
  const old = await tx.walletLedger.findUnique({ where: { walletId_reference: { walletId: wallet.id, reference } } });
  if (old) {
    if (old.delta !== delta) throw customerError("تراکنش کیف پول با درخواست قبلی مطابقت ندارد.", 409);
    return old;
  }
  const changed = await tx.customerWallet.updateMany({
    where: { id: wallet.id, ...(delta < 0 ? { balance: { gte: BigInt(-delta) } } : {}) },
    data: { balance: { increment: BigInt(delta) } },
  });
  if (!changed.count) throw customerError(delta < 0 ? "اعتبار کیف پول کافی نیست." : "مبلغ از سقف ماندهٔ کیف پول بیشتر است.", 409);
  const { balance } = await tx.customerWallet.findUniqueOrThrow({ where: { id: wallet.id }, select: { balance: true } });
  return tx.walletLedger.create({ data: { walletId: wallet.id, reference, delta, balanceAfter: balance } });
}

export async function refundWalletOrder(tx: Prisma.TransactionClient, restaurantId: string, orderId: string) {
  const order = await tx.order.findFirst({ where: { id: orderId, restaurantId }, select: {
    customerAccountId: true, currency: true,
    payments: { where: { restaurantId, provider: "WALLET", status: "SUCCEEDED" }, select: { id: true, currency: true, amountInCents: true } },
  } });
  if (!order?.payments.length) return;
  if (!order.customerAccountId || !order.currency || order.payments.length !== 1 || order.payments[0].currency !== order.currency) {
    throw customerError("رسید کیف پول نیاز به بررسی دارد.", 409);
  }
  const payment = order.payments[0];
  await walletEntry(tx, { customerId: order.customerAccountId, restaurantId, currency: order.currency }, `refund:${orderId}`, payment.amountInCents);
  await tx.payment.update({ where: { id: payment.id }, data: { status: "REFUNDED" } });
}

export async function confirmWalletPurchase(tx: Prisma.TransactionClient, purchase: WalletPurchase, now: Date) {
  if (purchase.paidAt) return;
  if (purchase.kind === "TOP_UP") {
    await walletEntry(tx, { customerId: purchase.customerId, restaurantId: purchase.restaurantId, currency: purchase.currency }, `topup:${purchase.id}`, purchase.amount);
  }
  await tx.walletPurchase.update({ where: { id: purchase.id }, data: purchase.kind === "GIFT"
    ? { paidAt: now, giftHash: digest(giftCode(purchase)), giftExpiresAt: new Date(+now + 180 * 86_400_000) }
    : { paidAt: now } });
}

export function redeemGiftCard(scope: WalletScope, input: string) {
  const code = input.replace(/[\s-]/g, "").toUpperCase();
  if (!/^[A-F0-9]{28}$/.test(code)) throw customerError("کد کارت هدیه معتبر نیست.");
  return withPaymentTransaction(async tx => {
    const now = new Date();
    const card = await tx.walletPurchase.findFirst({ where: { restaurantId: scope.restaurantId, currency: scope.currency, kind: "GIFT", giftHash: digest(code),
      paidAt: { not: null }, giftExpiresAt: { gt: now },
    } });
    if (card?.redeemedById === scope.customerId) return card.amount;
    if (!card || card.redeemedAt) throw customerError("کارت هدیه معتبر یا قابل استفاده نیست.", 409);
    const changed = await tx.walletPurchase.updateMany({ where: { id: card.id, redeemedAt: null }, data: { redeemedAt: now, redeemedById: scope.customerId } });
    if (!changed.count) throw customerError("کارت هدیه قبلاً استفاده شده است.", 409);
    await walletEntry(tx, scope, `gift:${card.id}`, card.amount);
    return card.amount;
  });
}
