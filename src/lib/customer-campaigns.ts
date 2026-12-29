import { planEntitlementWhere } from "@/lib/subscriptions";
import "server-only";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { assertCustomerSmsQuota } from "./customer-auth";
import { AppError, createAppError, reportAppError } from "./errors";
import { getSMSGlobalState } from "./sms/global-state";
import { sendSMS } from "./sms/sms-router";
import { getCampaignAudience } from "./customer-engagement";
import { normalizeCustomerPhone } from "./loyalty";
import { canReceiveCustomerGroupCoupon } from "./customer-group-offers";
import type { CampaignRecipient } from "./customer-reward-notifications";
import { CAMPAIGN_KINDS, campaignDedupeKey, campaignEvent, campaignPeriod, customerCampaignSettings, renderCampaignMessage, type CampaignKind, type CustomerCampaignSettings } from "./customer-campaign-options";

type DB = Prisma.TransactionClient | typeof prisma;
export type CampaignScope = { type: "restaurant"; restaurantId: string } | { type: "system"; explicitOverride: true };
type Result = { restaurants: number; queued: number; sent: number; skipped: number; unknown: number; failed: number; quotaBlocked: number };
const ACTIVE_STATUSES = ["PENDING", "SENDING", "SENT", "FAILED", "UNKNOWN"];
const campaignError = () => createAppError({ code: "RES_503", message: "پردازش پیامک کمپین انجام نشد؛ نتیجهٔ ارسال را بررسی کنید.", module: "restaurant", status: 503, severity: "LOW", retryable: false });

async function lock(tx: Prisma.TransactionClient, restaurantId: string) {
  // Shared with OTP and existing manual club messages, across all app instances.
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`otp-restaurant:${restaurantId}`}))::text`;
}
async function context(db: DB, restaurantId: string, now: Date) {
  const restaurant = await db.restaurant.findUnique({ where: { id: restaurantId }, select: {
    id: true, name: true, currency: true, status: true, customerAccountEnabled: true,
    customerCampaignSetting: true, smsSetting: { select: { enabled: true, adminDisabled: true } },
    subscriptions: { where: { ...planEntitlementWhere(now) }, orderBy: { currentPeriodEnd: "desc" }, take: 1, select: { plan: { select: { smsEnabled: true, allowOrdering: true } } } },
  } });
  const settings = customerCampaignSettings(restaurant?.customerCampaignSetting?.settings);
  const enabled = Boolean(restaurant?.customerCampaignSetting?.enabled && restaurant.status === "ACTIVE" && restaurant.customerAccountEnabled);
  const smsAllowed = Boolean(restaurant?.smsSetting?.enabled && !restaurant.smsSetting.adminDisabled && restaurant.subscriptions[0]?.plan.smsEnabled && restaurant.subscriptions[0]?.plan.allowOrdering);
  return { restaurant, settings, enabled, smsAllowed };
}
async function coupon(db: DB, restaurantId: string, currency: string, settings: CustomerCampaignSettings, kind: CampaignKind, now: Date) {
  const id = campaignEvent(settings, kind).couponId;
  if (!id) return { valid: true, code: "", id: "" };
  const item = await db.customerCoupon.findFirst({ where: { id, restaurantId, currency, isActive: true, expiresAt: { gt: now } }, select: { code: true } });
  return { valid: Boolean(item), code: item?.code ?? "", id };
}
async function coolingDown(tx: Prisma.TransactionClient, restaurantId: string, customerId: string, now: Date, days: number, excludeId?: string) {
  const since = new Date(now.valueOf() - days * 86_400_000);
  const [delivery, manual, sent] = await Promise.all([
    tx.customerCampaignDelivery.findFirst({ where: { restaurantId, customerId, status: { in: ["SENDING", "SENT", "UNKNOWN"] }, claimedAt: { gte: since }, ...(excludeId ? { id: { not: excludeId } } : {}) }, select: { id: true } }),
    tx.auditLog.findFirst({ where: { restaurantId, entityId: customerId, action: "customer.club_message_queued", createdAt: { gte: since } }, select: { id: true } }),
    tx.smsDeliveryLog.findFirst({ where: { restaurantId, entityId: customerId, eventType: "LOYALTY_MESSAGE", status: "SENT", createdAt: { gte: since } }, select: { id: true } }),
  ]);
  return Boolean(delivery || manual || sent);
}
async function quotaUsage(tx: Prisma.TransactionClient, restaurantId: string, now: Date, includePending: boolean) {
  const period = campaignPeriod(now);
  const status = { in: includePending ? ACTIVE_STATUSES : ACTIVE_STATUSES.filter((s) => s !== "PENDING") };
  const [daily, monthly] = await Promise.all([
    tx.customerCampaignDelivery.count({ where: { restaurantId, status, campaignDay: period.day } }),
    tx.customerCampaignDelivery.count({ where: { restaurantId, status, scheduledAt: { gte: period.monthStart } } }),
  ]);
  return { daily, monthly };
}

async function queueRestaurant(restaurantId: string, now: Date, result: Result) {
  const sms = await getSMSGlobalState(restaurantId);
  await prisma.$transaction(async (tx) => {
    await lock(tx, restaurantId);
    const current = await context(tx, restaurantId, now);
    if (!current.restaurant || !current.enabled || !current.smsAllowed || !sms.fullyEnabled) return;
    const { settings, restaurant } = current;
    const period = campaignPeriod(now, settings.sendTime);
    if (now < period.due || now >= period.end) return;
    const usage = await quotaUsage(tx, restaurantId, now, true);
    let available = Math.min(settings.dailyLimit - usage.daily, settings.monthlyLimit - usage.monthly, 200);
    if (available <= 0) { result.quotaBlocked++; return; }
    // Birthdays get first access to the daily budget.
    for (const kind of CAMPAIGN_KINDS) {
      if (!campaignEvent(settings, kind).enabled || available <= 0) continue;
      if (!(await coupon(tx, restaurantId, restaurant.currency, settings, kind, now)).valid) continue;
      const audience = await getCampaignAudience({ restaurantId, currency: restaurant.currency, settings, kind, excludeQueued: true, excludeCoolingDown: true, limit: 200 }, now, tx);
      for (const customer of audience) {
        if (available <= 0) break;
        if (await coolingDown(tx, restaurantId, customer.id, now, settings.customerCooldownDays)) continue;
        try { await assertCustomerSmsQuota(tx, restaurantId, now); }
        catch (error) { if (error instanceof AppError && error.code === "CUS_429") { result.quotaBlocked++; return; } throw error; }
        const dedupeKey = campaignDedupeKey(kind, now, settings.birthdayLeadDays, customer.lastPaidOrderId, customer.notificationKey);
        if (!dedupeKey) continue;
        const inserted = await tx.customerCampaignDelivery.createMany({ data: [{ restaurantId, customerId: customer.id, kind, dedupeKey, campaignDay: period.day, traceId: randomUUID(), scheduledAt: period.due }], skipDuplicates: true });
        if (inserted.count) { available--; result.queued++; }
      }
    }
  }, { timeout: 20_000 });
}

async function claimNext(restaurantId: string, now: Date, result: Result) {
  return prisma.$transaction(async (tx) => {
    await lock(tx, restaurantId);
    const row = await tx.customerCampaignDelivery.findFirst({ where: { restaurantId, status: "PENDING", scheduledAt: { lte: now } }, orderBy: [{ kind: "asc" }, { scheduledAt: "asc" }, { id: "asc" }] });
    if (!row) return null;
    const current = await context(tx, restaurantId, now);
    const { settings, restaurant } = current;
    const kind = row.kind as CampaignKind;
    const period = campaignPeriod(now, settings.sendTime);
    let reason: string | null = null;
    if (row.campaignDay !== period.day || now >= period.end) reason = "EXPIRED";
    else if (!current.enabled || !CAMPAIGN_KINDS.includes(kind) || !campaignEvent(settings, kind).enabled) reason = "DISABLED";
    else if (!current.smsAllowed) reason = "SMS_DISABLED";
    const recipient = await tx.customerAccount.findFirst({ where: { id: row.customerId, restaurantId, isActive: true, marketingConsent: true }, select: { id: true, phone: true, name: true } });
    if (!recipient) reason ??= "CONSENT";
    if (!reason && restaurant && recipient) {
      const [eligible] = await getCampaignAudience({ restaurantId, currency: restaurant.currency, settings, kind, customerId: recipient.id, notificationKey: row.dedupeKey, limit: 1 }, now, tx);
      if (!eligible || campaignDedupeKey(kind, now, settings.birthdayLeadDays, eligible.lastPaidOrderId, eligible.notificationKey) !== row.dedupeKey) reason = "INELIGIBLE";
      else if (await coolingDown(tx, restaurantId, recipient.id, now, settings.customerCooldownDays, row.id)) reason = "COOLDOWN";
    }
    const offer = !reason && restaurant ? await coupon(tx, restaurantId, restaurant.currency, settings, kind, now) : { valid: true, code: "", id: "" };
    if (!offer.valid) reason = "COUPON";
    if (!reason && offer.id && restaurant && recipient && !await canReceiveCustomerGroupCoupon({ restaurantId, customerId: recipient.id, currency: restaurant.currency, couponId: offer.id }, now, tx)) reason = "COUPON";
    if (reason) {
      await tx.customerCampaignDelivery.updateMany({ where: { id: row.id, restaurantId, status: "PENDING" }, data: { status: "SKIPPED", reasonCode: reason, finishedAt: now } });
      result.skipped++; return { skip: true as const };
    }
    if (now < period.due) return null;
    const usage = await quotaUsage(tx, restaurantId, now, false);
    if (usage.daily >= settings.dailyLimit || usage.monthly >= settings.monthlyLimit) { result.quotaBlocked++; return null; }
    try { await assertCustomerSmsQuota(tx, restaurantId, now, row.id); }
    catch (error) { if (error instanceof AppError && error.code === "CUS_429") { result.quotaBlocked++; return null; } throw error; }
    const claimed = await tx.customerCampaignDelivery.updateMany({ where: { id: row.id, restaurantId, status: "PENDING" }, data: { status: "SENDING", claimedAt: now } });
    if (!claimed.count) return null;
    return { skip: false as const, row, kind, recipient: recipient!, restaurant: restaurant!, settings, offer };
  }, { timeout: 20_000 });
}

async function finish(restaurantId: string, id: string, status: string, now: Date, reasonCode?: string) {
  await prisma.customerCampaignDelivery.updateMany({ where: { id, restaurantId, status: "SENDING" }, data: { status, finishedAt: now, reasonCode: reasonCode ?? null } });
}

export async function runCustomerCampaigns(input: { scope: CampaignScope; now?: Date; maxMessages?: number }, deliver: typeof sendSMS = sendSMS): Promise<Result> {
  const startedAt = Date.now();
  const now = input.now ?? new Date();
  const result: Result = { restaurants: 0, queued: 0, sent: 0, skipped: 0, unknown: 0, failed: 0, quotaBlocked: 0 };
  if (input.scope.type === "restaurant" && !input.scope.restaurantId) throw new Error("Restaurant context is required");
  if (input.scope.type === "system") {
    if (input.scope.explicitOverride !== true) throw new Error("Explicit system override is required");
    await prisma.auditLog.create({ data: { action: "tenant.system_override", entityType: "TenantScope", entityId: "platform", metadata: { reason: "Scheduled customer campaigns", scope: "all_restaurants" } } });
  }
  const rows = await prisma.customerCampaignSetting.findMany({ where: input.scope.type === "restaurant" ? { restaurantId: input.scope.restaurantId } : { enabled: true }, orderBy: [{ lastRunAt: { sort: "asc", nulls: "first" } }, { restaurantId: "asc" }], take: input.scope.type === "restaurant" ? 1 : 20, select: { restaurantId: true } });
  const deadline = Date.now() + 25_000;
  let attempts = 0;
  const maxMessages = Math.min(20, Math.max(1, input.maxMessages ?? 5));
  for (const { restaurantId } of rows) {
    if (Date.now() >= deadline || attempts >= maxMessages) break;
    result.restaurants++;
    try {
      // Never blindly retry a send that may have reached the provider.
      await prisma.customerCampaignDelivery.updateMany({ where: { restaurantId, status: "SENDING", claimedAt: { lt: new Date(now.valueOf() - 600_000) } }, data: { status: "UNKNOWN", reasonCode: "UNKNOWN", finishedAt: now } });
      await prisma.customerCampaignDelivery.updateMany({ where: { restaurantId, status: "PENDING", campaignDay: { lt: campaignPeriod(now).day } }, data: { status: "SKIPPED", reasonCode: "EXPIRED", finishedAt: now } });
      await queueRestaurant(restaurantId, now, result);
      for (let checked = 0; checked < 200 && attempts < maxMessages && Date.now() < deadline; checked++) {
        const job = await claimNext(restaurantId, now, result);
        if (!job) break;
        if (job.skip) continue;
        attempts++;
        let calledProvider = false;
        try {
          // Consent, feature access and configuration are re-read at dispatch,
          // not trusted from the earlier audience snapshot.
          const [recipient, current, sms] = await Promise.all([
            prisma.customerAccount.findFirst({ where: { restaurantId, id: job.recipient.id, isActive: true, marketingConsent: true } }),
            context(prisma, restaurantId, now), getSMSGlobalState(restaurantId),
          ]);
          let blocked = !recipient ? "CONSENT" : !current.enabled || !campaignEvent(current.settings, job.kind).enabled ? "DISABLED" : !current.smsAllowed || !sms.fullyEnabled ? "SMS_DISABLED" : null;
          const currentOffer = await coupon(prisma, restaurantId, current.restaurant?.currency ?? job.restaurant.currency, current.settings, job.kind, now);
          if (!currentOffer.valid) blocked = "COUPON";
          if (!blocked && recipient && currentOffer.id && !await canReceiveCustomerGroupCoupon({ restaurantId, customerId: recipient.id, currency: current.restaurant!.currency, couponId: currentOffer.id }, now)) blocked = "COUPON";
          let notification: CampaignRecipient | undefined;
          if (!blocked && recipient) {
            [notification] = await getCampaignAudience({ restaurantId, currency: current.restaurant!.currency, settings: current.settings, kind: job.kind, customerId: recipient.id, notificationKey: job.row.dedupeKey, limit: 1 }, now);
            if (!notification || campaignDedupeKey(job.kind, now, current.settings.birthdayLeadDays, notification.lastPaidOrderId, notification.notificationKey) !== job.row.dedupeKey) blocked = "INELIGIBLE";
          }
          if (blocked || !recipient || !normalizeCustomerPhone(recipient.phone)) {
            await finish(restaurantId, job.row.id, "SKIPPED", now, blocked ?? "INELIGIBLE"); result.skipped++; continue;
          }
          const event = campaignEvent(current.settings, job.kind);
          // Freeze what was actually dispatched, not the queued or future config.
          // A selected coupon not present in the message is not a coupon touch.
          const attributionSnapshot = {
            currencySnapshot: current.restaurant!.currency,
            couponIdSnapshot: event.message.includes("{coupon}") ? currentOffer.id || null : null,
          };
          calledProvider = true;
          const delivered = await deliver({ target: "customer", restaurantId }, { to: recipient.phone, templateId: event.templateId, params: [renderCampaignMessage(event.message, { name: recipient.name, restaurant: current.restaurant!.name, coupon: currentOffer.code, reward: notification?.rewardTitle, expires: notification?.expiresAt ? new Intl.DateTimeFormat("fa-IR-u-ca-persian", { timeZone: "Asia/Tehran", dateStyle: "medium" }).format(notification.expiresAt) : undefined })] });
          if (!delivered.success) throw campaignError();
          // Keep legacy finishedAt unchanged; attribution starts only after the
          // provider confirms, including when the worker has an injected clock.
          const sentAtSnapshot = new Date(now.valueOf() + Math.max(0, Date.now() - startedAt));
          await prisma.$transaction(async (tx) => {
            await tx.smsDeliveryLog.create({ data: { restaurantId, entityId: recipient.id, eventType: "LOYALTY_MESSAGE", targetType: "CUSTOMER", platformProvider: false, phoneNumber: recipient.phone, templateId: event.templateId, traceId: job.row.traceId, providerMessageId: delivered.messageId, status: "SENT" } });
            await tx.customerCampaignDelivery.updateMany({ where: { id: job.row.id, restaurantId, status: "SENDING" }, data: { status: "SENT", finishedAt: now, ...attributionSnapshot, sentAtSnapshot } });
          });
          result.sent++;
        } catch {
          const status = calledProvider ? "UNKNOWN" : "FAILED";
          await finish(restaurantId, job.row.id, status, now, "UNKNOWN");
          await prisma.smsDeliveryLog.upsert({ where: { traceId: job.row.traceId, restaurantId }, update: {}, create: { restaurantId, entityId: job.recipient.id, eventType: "LOYALTY_MESSAGE", targetType: "CUSTOMER", platformProvider: false, phoneNumber: job.recipient.phone, templateId: campaignEvent(job.settings, job.kind).templateId, traceId: job.row.traceId, errorMessage: "CAMPAIGN_SEND_UNCONFIRMED", status: "FAILED" } });
          reportAppError(campaignError(), { module: "restaurant", traceId: job.row.traceId, context: { restaurantId } });
          if (calledProvider) result.unknown++; else result.failed++;
        }
      }
    } catch {
      result.failed++;
      reportAppError(campaignError(), { module: "restaurant", context: { restaurantId } });
    } finally {
      // A broken tenant configuration must not monopolize the global scan.
      await prisma.customerCampaignSetting.updateMany({ where: { restaurantId }, data: { lastRunAt: now } }).catch(() => {
        reportAppError(campaignError(), { module: "restaurant", context: { restaurantId } });
      });
    }
  }
  return result;
}
