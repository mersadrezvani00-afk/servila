"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { accountRestaurant, requireCustomerSession } from "@/lib/customer-auth";
import { redeemGiftCard } from "@/lib/customer-wallet";
import { AppError } from "@/lib/errors";
import { PaymentProviderError } from "@/lib/payments/provider";
import { startWalletPurchase } from "@/lib/payments/service";
import { parseShiftMoney } from "@/lib/pos-shifts";
import { checkRateLimit, clientIpFromHeaders } from "@/lib/rate-limit";

export async function purchaseWalletCredit(slug: string, id: string, form: FormData) {
  const restaurant = await accountRestaurant(slug);
  const customer = await requireCustomerSession(restaurant.id);
  const kind = z.enum(["TOP_UP", "GIFT"]).safeParse(form.get("kind"));
  const amount = parseShiftMoney(form.get("amount"), restaurant.currency);
  const scale = restaurant.currency === "IRR" ? 10 : 1;
  if (!kind.success || !z.uuid().safeParse(id).success || !["IRR", "TOMAN"].includes(restaurant.currency) ||
    amount === null || amount < 1000 * scale || amount > 5_000_000 * scale) {
    return { success: false, message: "مبلغ را بین ۱٬۰۰۰ و ۵٬۰۰۰٬۰۰۰ تومان یا معادل ریالی وارد کنید." };
  }
  const rate = await checkRateLimit({ scope: "wallet-purchase", identifier: `${restaurant.id}:${customer.id}`, limit: 8, windowMs: 15 * 60_000 });
  if (!rate.allowed) return { success: false, message: "برای درخواست بعدی کمی صبر کنید." };
  let url: string;
  try { url = await startWalletPurchase({ id, restaurantId: restaurant.id, customerId: customer.id, currency: restaurant.currency, amount, kind: kind.data }); }
  catch (error) {
    if (error instanceof PaymentProviderError || error instanceof AppError) return { success: false, message: error.message };
    throw error;
  }
  redirect(url);
}

export async function applyGiftCard(slug: string, form: FormData) {
  const restaurant = await accountRestaurant(slug);
  const customer = await requireCustomerSession(restaurant.id);
  const rate = await checkRateLimit({ scope: "gift-redemption", identifier: `${restaurant.id}:${clientIpFromHeaders(await headers())}:${customer.id}`,
    limit: 10, windowMs: 10 * 60_000 });
  if (!rate.allowed) return { success: false, message: "برای درخواست بعدی کمی صبر کنید." };
  const code = z.string().max(64).safeParse(form.get("code"));
  if (!code.success) return { success: false, message: "کد کارت هدیه را بررسی کنید." };
  try {
    await redeemGiftCard({ customerId: customer.id, restaurantId: restaurant.id, currency: restaurant.currency }, code.data);
    revalidatePath(`/m/${restaurant.slug}/wallet`);
    return { success: true, message: "اعتبار کارت به کیف پول اضافه شد." };
  } catch (error) {
    if (error instanceof AppError) return { success: false, message: error.message };
    throw error;
  }
}
