import { randomUUID } from "node:crypto";
import type { SmsEventType, SmsTargetType } from "@prisma/client";
import { after } from "next/server";

import { createAppError, reportAppError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { resolveRestaurantSmsAccess } from "@/lib/sms/access";
import { sendSMS } from "@/lib/sms/sms-router";
import {
  SmsProviderError,
  type SmsProvider,
} from "@/lib/sms/provider";

export type NotificationEvent =
  | {
      entityId: string;
      restaurantId: string;
      type: "ORDER_CREATED" | "ORDER_READY";
    }
  | {
      entityId: string;
      restaurantId: string;
      type: "PAYMENT_SUCCESS";
    }
  | {
      entityId: string;
      restaurantId: string;
      type: "WAITER_CALL";
    };

type ResolvedSms = {
  entityId: string;
  eventType: SmsEventType;
  params: string[];
  phoneNumber: string;
  restaurantId: string;
  targetType: SmsTargetType;
  templateId: string;
};

function safeFailureMessage(error: unknown) {
  if (error instanceof SmsProviderError) return error.code;
  return "SMS_DELIVERY_FAILED";
}

async function resolveOrderSms(
  event: Extract<
    NotificationEvent,
    { type: "ORDER_CREATED" | "ORDER_READY" | "PAYMENT_SUCCESS" }
  >,
): Promise<ResolvedSms | null> {
  const order = await prisma.order.findFirst({
    where: {
      id: event.entityId,
      restaurantId: event.restaurantId,
    },
    select: {
      customerPhone: true,
      orderNumber: true,
      totalInCents: true,
      restaurant: {
        select: {
          name: true,
          smsSetting: true,
        },
      },
    },
  });
  const setting = order?.restaurant.smsSetting;
  if (!order || !setting || !order.customerPhone) return null;

  const config = {
    ORDER_CREATED: {
      enabled: setting.orderCreatedEnabled,
      params: [String(order.orderNumber), order.restaurant.name],
      templateId: setting.orderCreatedTemplateId,
    },
    ORDER_READY: {
      enabled: setting.orderReadyEnabled,
      params: [String(order.orderNumber), order.restaurant.name],
      templateId: setting.orderReadyTemplateId,
    },
    PAYMENT_SUCCESS: {
      enabled: setting.paymentSuccessEnabled,
      params: [
        String(order.orderNumber),
        String(order.totalInCents),
        order.restaurant.name,
      ],
      templateId: setting.paymentSuccessTemplateId,
    },
  }[event.type];
  if (!config.enabled || !config.templateId) return null;

  return {
    entityId: event.entityId,
    eventType: event.type,
    params: config.params,
    phoneNumber: order.customerPhone,
    restaurantId: event.restaurantId,
    targetType: "CUSTOMER",
    templateId: config.templateId,
  };
}

async function resolveWaiterSms(
  event: Extract<NotificationEvent, { type: "WAITER_CALL" }>,
): Promise<ResolvedSms | null> {
  const request = await prisma.waiterRequest.findFirst({
    where: {
      id: event.entityId,
      restaurantId: event.restaurantId,
    },
    select: {
      restaurant: {
        select: {
          name: true,
          phone: true,
          smsSetting: true,
        },
      },
      table: {
        select: { name: true },
      },
    },
  });
  const setting = request?.restaurant.smsSetting;
  if (
    !request ||
    !setting ||
    !setting.waiterCallEnabled ||
    !setting.waiterCallTemplateId ||
    !request.restaurant.phone
  ) {
    return null;
  }

  return {
    entityId: event.entityId,
    eventType: "WAITER_CALL",
    params: [request.table.name, request.restaurant.name],
    phoneNumber: request.restaurant.phone,
    restaurantId: event.restaurantId,
    targetType: "RESTAURANT_OWNER",
    templateId: setting.waiterCallTemplateId,
  };
}

async function resolveSms(event: NotificationEvent) {
  return event.type === "WAITER_CALL"
    ? resolveWaiterSms(event)
    : resolveOrderSms(event);
}

export class NotificationService {
  constructor(private readonly provider?: SmsProvider) {}

  async emit(event: NotificationEvent) {
    const traceId = randomUUID();
    try {
      const sms = await resolveSms(event);
      if (!sms) return;
      const access = await resolveRestaurantSmsAccess(sms.restaurantId);
      if (!access.effectiveEnabled) return;

      try {
        const input = {
          params: sms.params,
          templateId: sms.templateId,
          to: sms.phoneNumber,
        };
        const result = this.provider
          ? await this.provider.send(input)
          : await sendSMS(
              {
                restaurantId: sms.restaurantId,
                target:
                  sms.eventType === "WAITER_CALL"
                    ? "restaurant_staff"
                    : "customer",
              },
              input,
            );
        await prisma.smsDeliveryLog.create({
          data: {
            entityId: sms.entityId,
            eventType: sms.eventType,
            phoneNumber: sms.phoneNumber,
            providerMessageId: result.messageId,
            platformProvider: false,
            restaurantId: sms.restaurantId,
            status: "SENT",
            targetType: sms.targetType,
            templateId: sms.templateId,
            traceId,
          },
        });
      } catch (error) {
        await prisma.smsDeliveryLog.create({
          data: {
            entityId: sms.entityId,
            errorMessage: safeFailureMessage(error),
            eventType: sms.eventType,
            phoneNumber: sms.phoneNumber,
            restaurantId: sms.restaurantId,
            status: "FAILED",
            platformProvider: false,
            targetType: sms.targetType,
            templateId: sms.templateId,
            traceId,
          },
        });
        reportAppError(
          createAppError(
            {
              code: "SMS_001",
              message: "SMS delivery failed.",
              module: "system",
              retryable: true,
              severity: "LOW",
              status: 502,
            },
            {
              cause: error,
              context: { restaurantId: sms.restaurantId },
              details: {
                eventType: sms.eventType,
                templateId: sms.templateId,
              },
            },
          ),
          { traceId },
        );
      }
    } catch (error) {
      reportAppError(
        createAppError(
          {
            code: "SMS_002",
            message: "SMS notification dispatch failed.",
            module: "system",
            retryable: true,
            severity: "LOW",
            status: 500,
          },
          {
            cause: error,
            context: { restaurantId: event.restaurantId },
            details: { eventType: event.type },
          },
        ),
        { traceId },
      );
    }
  }
}

type AdminSmsInput = {
  eventType: Extract<
    SmsEventType,
    | "ADMIN_MESSAGE"
    | "BILLING_ALERT"
    | "NEWS"
    | "RESTAURANT_CREATED"
    | "SUBSCRIPTION_PURCHASED"
    | "SUBSCRIPTION_RENEWED"
    | "SYSTEM_NOTIFICATION"
  >;
  params: string[];
  phoneNumber: string;
  restaurantId?: string;
  targetType: Extract<SmsTargetType, "RESTAURANT_OWNER" | "SYSTEM">;
  templateId: string;
};

export class AdminSmsService {
  constructor(private readonly provider?: SmsProvider) {}

  async send(input: AdminSmsInput) {
    const traceId = randomUUID();
    try {
      const smsInput = {
        params: input.params,
        templateId: input.templateId,
        to: input.phoneNumber,
      };
      const result = this.provider
        ? await this.provider.send(smsInput)
        : await sendSMS(
            {
              target:
                input.targetType === "SYSTEM"
                  ? "system"
                  : "restaurant_owner",
            },
            smsInput,
          );
      await prisma.smsDeliveryLog.create({
        data: {
          eventType: input.eventType,
          phoneNumber: input.phoneNumber,
          providerMessageId: result.messageId,
          restaurantId: input.restaurantId,
          status: "SENT",
          targetType: input.targetType,
          templateId: input.templateId,
          traceId,
        },
      });
      return { success: true as const, traceId };
    } catch (error) {
      await prisma.smsDeliveryLog.create({
        data: {
          errorMessage: safeFailureMessage(error),
          eventType: input.eventType,
          phoneNumber: input.phoneNumber,
          restaurantId: input.restaurantId,
          status: "FAILED",
          targetType: input.targetType,
          templateId: input.templateId,
          traceId,
        },
      });
      reportAppError(
        createAppError(
          {
            code: "SMS_004",
            message: "Admin SMS delivery failed.",
            module: "system",
            retryable: true,
            severity: "LOW",
            status: 502,
          },
          {
            cause: error,
            context: { restaurantId: input.restaurantId },
            details: {
              eventType: input.eventType,
              targetType: input.targetType,
            },
          },
        ),
        { traceId },
      );
      return {
        errorCode: safeFailureMessage(error),
        success: false as const,
        traceId,
      };
    }
  }

  async sendToRestaurantOwner(input: {
    eventType?:
      | "ADMIN_MESSAGE"
      | "BILLING_ALERT"
      | "NEWS"
      | "RESTAURANT_CREATED"
      | "SUBSCRIPTION_PURCHASED"
      | "SUBSCRIPTION_RENEWED";
    params: string[];
    restaurantId: string;
    templateId: string;
  }) {
    const restaurant = await prisma.restaurant.findUnique({
      where: { id: input.restaurantId },
      select: { phone: true },
    });
    if (!restaurant?.phone) {
      return {
        errorCode: "SMS_RESTAURANT_PHONE_MISSING",
        success: false as const,
        traceId: randomUUID(),
      };
    }
    return this.send({
      eventType: input.eventType ?? "ADMIN_MESSAGE",
      params: input.params,
      phoneNumber: restaurant.phone,
      restaurantId: input.restaurantId,
      targetType: "RESTAURANT_OWNER",
      templateId: input.templateId,
    });
  }
}

const notificationService = new NotificationService();

export function scheduleNotification(event: NotificationEvent) {
  try {
    after(() => notificationService.emit(event));
  } catch (error) {
    reportAppError(
      createAppError(
        {
          code: "SMS_003",
          message: "SMS background scheduling failed.",
          module: "system",
          retryable: true,
          severity: "LOW",
          status: 500,
        },
        {
          cause: error,
          context: { restaurantId: event.restaurantId },
          details: { eventType: event.type },
        },
      ),
    );
  }
}
