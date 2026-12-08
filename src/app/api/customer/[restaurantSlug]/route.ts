import { NextResponse } from "next/server";
import { z } from "zod";
import { withApiErrorHandling } from "@/lib/errors/api-error-handler";
import { prisma } from "@/lib/prisma";
import { accountRestaurant, customerError, getCustomerSession, logoutCustomer, requestCustomerOtp, requireCustomerSession, verifyCustomerOtp } from "@/lib/customer-auth";
import { claimCustomerReward, getCustomerClubData } from "@/lib/customer-club";
import { clientIpFromHeaders } from "@/lib/rate-limit";
import { validBirthday } from "@/lib/customer-account-options";
import { walletBalance } from "@/lib/customer-wallet";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ restaurantSlug: string }> };
const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("requestOtp"), phone: z.string().max(30) }),
  z.object({ action: z.literal("verifyOtp"), challengeId: z.string().regex(/^c[a-f0-9]{32}$/), code: z.string().regex(/^\d{6}$/) }),
  z.object({ action: z.literal("logout") }),
  z.object({ action: z.literal("profile"), name: z.string().trim().min(1).max(80), birthday: z.string().max(10).default(""), marketingConsent: z.boolean().default(false) }),
  z.object({ action: z.literal("address"), id: z.string().cuid().optional(), title: z.string().trim().min(1).max(40), address: z.string().trim().min(5).max(300), isDefault: z.boolean().default(false) }),
  z.object({ action: z.literal("deleteAddress"), id: z.string().cuid() }),
  z.object({ action: z.literal("reward"), kind: z.enum(["POINTS", "COUPON", "BIRTHDAY"]), code: z.string().trim().max(40).default("") }),
]);
const reply = (body: unknown) => NextResponse.json(body, { headers: { "Cache-Control": "private, no-store" } });

export const GET = withApiErrorHandling<Context>(async (_request, context) => {
  const restaurant = await accountRestaurant((await context.params).restaurantSlug);
  const customer = await getCustomerSession(restaurant.id);
  const [data, wallet] = await Promise.all([
    getCustomerClubData(restaurant, customer),
    customer ? walletBalance({ customerId: customer.id, restaurantId: restaurant.id, currency: restaurant.currency }) : null,
  ]);
  return reply({ ...data, currentWalletBalance: Math.min(Number(wallet?.balance ?? 0), Number.MAX_SAFE_INTEGER) });
}, { module: "auth", trackHealth: false });

export const POST = withApiErrorHandling<Context>(async (request, context) => {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host") || new URL(request.url).host;
  if (!origin || new URL(origin).host !== host) throw customerError("درخواست معتبر نیست.", 403);
  const raw = await request.text();
  if (raw.length > 4096) throw customerError("اطلاعات ارسال‌شده بیش از حد مجاز است.");
  let input: unknown;
  try { input = JSON.parse(raw); } catch { throw customerError("اطلاعات فرم را بررسی کنید."); }
  const parsed = bodySchema.safeParse(input);
  if (!parsed.success) throw customerError("اطلاعات فرم را بررسی کنید.");
  const body = parsed.data;
  const slug = (await context.params).restaurantSlug;
  if (body.action === "requestOtp") return reply(await requestCustomerOtp(slug, body.phone, clientIpFromHeaders(request.headers)));
  if (body.action === "verifyOtp") await verifyCustomerOtp(slug, body.challengeId, body.code);
  const restaurant = await accountRestaurant(slug);
  if (body.action === "logout") {
    await logoutCustomer(restaurant.id);
    return reply(await getCustomerClubData(restaurant, null));
  }
  const customer = await requireCustomerSession(restaurant.id);
  if (body.action === "profile") {
    if (body.birthday && !validBirthday(body.birthday)) throw customerError("تاریخ تولد معتبر وارد کنید.");
    if (customer.birthday && body.birthday !== customer.birthday) throw customerError("برای اصلاح تاریخ تولد با رستوران تماس بگیرید.");
    const updated = await prisma.customerAccount.updateMany({ where: { id: customer.id, restaurantId: restaurant.id, birthday: customer.birthday }, data: { name: body.name, birthday: body.birthday || null, marketingConsent: body.marketingConsent } });
    if (!updated.count) throw customerError("مشخصات تغییر کرده است؛ صفحه را تازه‌سازی کنید.");
  }
  if (body.action === "address" || body.action === "deleteAddress") {
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "CustomerAccount" WHERE id = ${customer.id} AND "restaurantId" = ${restaurant.id} FOR UPDATE`;
      const scope = { restaurantId: restaurant.id, customerId: customer.id };
      if (body.action === "deleteAddress") {
        const deleted = await tx.customerAddress.deleteMany({ where: { ...scope, id: body.id } });
        if (!deleted.count) throw customerError("آدرس پیدا نشد.");
        if (!await tx.customerAddress.findFirst({ where: { ...scope, isDefault: true } })) {
          const first = await tx.customerAddress.findFirst({ where: scope, orderBy: { createdAt: "desc" } });
          if (first) await tx.customerAddress.update({ where: { id: first.id }, data: { isDefault: true } });
        }
      } else {
        const count = await tx.customerAddress.count({ where: scope });
        if (!body.id && count >= 5) throw customerError("حداکثر ۵ آدرس می‌توانید ذخیره کنید.");
        if (body.isDefault || count === 0) await tx.customerAddress.updateMany({ where: scope, data: { isDefault: false } });
        const current = body.id ? await tx.customerAddress.findFirst({ where: { ...scope, id: body.id } }) : null;
        const data = { title: body.title, address: body.address, isDefault: body.isDefault || count === 0 || (Boolean(current?.isDefault) && count === 1) };
        if (body.id) {
          const updated = await tx.customerAddress.updateMany({ where: { ...scope, id: body.id }, data });
          if (!updated.count) throw customerError("آدرس پیدا نشد.");
        } else await tx.customerAddress.create({ data: { ...scope, ...data } });
        if (!await tx.customerAddress.findFirst({ where: { ...scope, isDefault: true } })) {
          const first = await tx.customerAddress.findFirst({ where: scope, orderBy: { createdAt: "asc" } });
          if (first) await tx.customerAddress.update({ where: { id: first.id }, data: { isDefault: true } });
        }
      }
    });
  }
  if (body.action === "reward") await claimCustomerReward(restaurant, customer, body.kind, body.code);
  return reply(await getCustomerClubData(restaurant, await getCustomerSession(restaurant.id)));
}, { module: "auth", trackHealth: false });
