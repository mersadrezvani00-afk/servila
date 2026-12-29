import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";
import { createClient } from "redis";

import { prisma } from "@/lib/prisma";

type RedisClient = ReturnType<typeof createClient>;

export const REALTIME_EVENT_TYPES = [
  "device.changed",
  "order.created",
  "order.updated",
  "order.status_changed",
  "waiter.request.created",
  "waiter.request.updated",
] as const;

export type RealtimeEventType = (typeof REALTIME_EVENT_TYPES)[number];

export type RealtimeEvent<TPayload = unknown> = {
  eventId: string;
  type: RealtimeEventType;
  restaurantId: string;
  entityId: string;
  payload: TPayload;
  timestamp: string;
};

type ScopedRealtimeEntity = "order" | "waiterRequest";

type RealtimeHandler = (event: RealtimeEvent) => void;

type RealtimeState = {
  localBus: EventEmitter;
  publisher?: RedisClient;
  subscriber?: RedisClient;
  publisherPromise?: Promise<RedisClient | null>;
  subscriberPromise?: Promise<RedisClient | null>;
  handlers: Map<string, Set<RealtimeHandler>>;
  subscribedChannels: Set<string>;
};

const globalForRealtime = globalThis as typeof globalThis & {
  realtimeState?: RealtimeState;
};

const state =
  globalForRealtime.realtimeState ??
  {
    localBus: new EventEmitter(),
    handlers: new Map<string, Set<RealtimeHandler>>(),
    subscribedChannels: new Set<string>(),
  };

state.localBus.setMaxListeners(0);
globalForRealtime.realtimeState = state;

function channelForRestaurant(restaurantId: string) {
  return `restaurant:${restaurantId}:events`;
}

function isRestaurantEvent(
  value: unknown,
  restaurantId: string,
): value is RealtimeEvent {
  if (!value || typeof value !== "object") return false;

  const event = value as Partial<RealtimeEvent>;
  const envelopeIsValid =
    typeof event.eventId === "string" &&
    typeof event.entityId === "string" &&
    typeof event.timestamp === "string" &&
    event.restaurantId === restaurantId &&
    typeof event.type === "string" &&
    REALTIME_EVENT_TYPES.includes(event.type as RealtimeEventType);

  if (!envelopeIsValid || !event.payload || typeof event.payload !== "object") {
    return false;
  }

  if (event.type === "device.changed") return event.entityId === restaurantId;
  const payload = event.payload as Record<string, unknown>;
  if (event.type?.startsWith("order.")) {
    return payload.orderId === event.entityId;
  }

  const request = payload.request;
  if (!request || typeof request !== "object") return false;
  const waiterRequest = request as Record<string, unknown>;
  return (
    waiterRequest.id === event.entityId &&
    waiterRequest.restaurantId === restaurantId
  );
}

async function connectRedis(kind: "publisher" | "subscriber") {
  const redisUrl = process.env.REDIS_URL?.trim();
  if (!redisUrl) return null;

  const client = createClient({ url: redisUrl });
  client.on("error", (error) => {
    console.error(`[realtime:${kind}] Redis error`, error);
  });

  try {
    await client.connect();
    if (kind === "publisher") state.publisher = client;
    else state.subscriber = client;
    return client;
  } catch (error) {
    console.error(`[realtime:${kind}] Redis unavailable; using local fallback`, error);
    await client.disconnect().catch(() => undefined);
    return null;
  }
}

async function getPublisher() {
  if (state.publisher?.isOpen) return state.publisher;
  state.publisherPromise ??= connectRedis("publisher");
  const client = await state.publisherPromise;
  state.publisherPromise = undefined;
  return client;
}

export async function recentCaller(restaurantId:string, phone?:string){
  const redis=await getPublisher()
  if(!redis){if(phone)throw new Error("Caller service unavailable");return null}
  const key="servila:recent-caller:"+restaurantId
  if(phone)await redis.set(key,phone,{EX:120})
  return redis.get(key)
}

async function getSubscriber() {
  if (state.subscriber?.isOpen) return state.subscriber;
  state.subscriberPromise ??= connectRedis("subscriber");
  const client = await state.subscriberPromise;
  state.subscriberPromise = undefined;
  return client;
}

function createRealtimeEvent<TPayload>(input: {
  type: RealtimeEventType;
  restaurantId: string;
  entityId: string;
  payload: TPayload;
  timestamp?: Date | string;
}): RealtimeEvent<TPayload> {
  return {
    eventId: randomUUID(),
    type: input.type,
    restaurantId: input.restaurantId,
    entityId: input.entityId,
    payload: input.payload,
    timestamp:
      input.timestamp instanceof Date
        ? input.timestamp.toISOString()
        : input.timestamp ?? new Date().toISOString(),
  };
}

async function publishRealtimeEvent(event: RealtimeEvent) {
  const channel = channelForRestaurant(event.restaurantId);
  const publisher = await getPublisher();

  if (publisher?.isOpen) {
    try {
      await publisher.publish(channel, JSON.stringify(event));
      return;
    } catch (error) {
      console.error("[realtime:publisher] Publish failed; using local fallback", error);
    }
  }

  state.localBus.emit(channel, event);
}

// A committed device change is only a hint. Clients read the actual state through the cashier permission gate.
export function notifyDeviceChange(restaurantId: string) {
  const event = createRealtimeEvent({ type: "device.changed", restaurantId, entityId: restaurantId, payload: {} });
  void publishRealtimeEvent(event).catch(() => {
    // A transport outage must never make a completed operation appear to fail.
  });
}

async function entityBelongsToRestaurant(
  entity: ScopedRealtimeEntity,
  entityId: string,
  restaurantId: string,
) {
  if (entity === "order") {
    const order = await prisma.order.findFirst({
      where: {
        id: entityId,
        restaurantId,
        OR: [
          { tableId: null },
          { table: { restaurantId } },
        ],
      },
      select: { id: true },
    });
    return Boolean(order);
  }

  const waiterRequest = await prisma.waiterRequest.findFirst({
    where: {
      id: entityId,
      restaurantId,
      table: { restaurantId },
    },
    select: { id: true },
  });
  return Boolean(waiterRequest);
}

export async function publishScopedRealtimeEvent<TPayload>(input: {
  entity: ScopedRealtimeEntity;
  type: RealtimeEventType;
  restaurantId: string;
  entityId: string;
  payload: TPayload;
  timestamp?: Date | string;
}) {
  const typeMatchesEntity =
    (input.entity === "order" && input.type.startsWith("order.")) ||
    (input.entity === "waiterRequest" && input.type.startsWith("waiter.request."));

  if (!typeMatchesEntity) {
    throw new Error("Realtime event type does not match its entity.");
  }

  const isScoped = await entityBelongsToRestaurant(
    input.entity,
    input.entityId,
    input.restaurantId,
  );

  if (!isScoped) {
    throw new Error("Realtime event entity does not belong to the restaurant.");
  }

  await publishRealtimeEvent(createRealtimeEvent(input));
}

export async function subscribeToRestaurantEvents(
  restaurantId: string,
  handler: RealtimeHandler,
) {
  const channel = channelForRestaurant(restaurantId);
  const subscriber = await getSubscriber();
  const scopedHandler: RealtimeHandler = (event) => {
    if (event.restaurantId === restaurantId) handler(event);
  };
  state.localBus.on(channel, scopedHandler);

  if (!subscriber?.isOpen) {
    return () => {
      state.localBus.off(channel, scopedHandler);
    };
  }

  const handlers = state.handlers.get(channel) ?? new Set<RealtimeHandler>();
  handlers.add(handler);
  state.handlers.set(channel, handlers);

  if (!state.subscribedChannels.has(channel)) {
    await subscriber.subscribe(channel, (message) => {
      try {
        const event: unknown = JSON.parse(message);
        if (!isRestaurantEvent(event, restaurantId)) {
          console.error("[realtime:subscriber] Rejected cross-tenant or invalid event");
          return;
        }
        for (const channelHandler of state.handlers.get(channel) ?? []) {
          channelHandler(event);
        }
      } catch (error) {
        console.error("[realtime:subscriber] Invalid event payload", error);
      }
    });
    state.subscribedChannels.add(channel);
  }

  return async () => {
    state.localBus.off(channel, scopedHandler);
    const currentHandlers = state.handlers.get(channel);
    currentHandlers?.delete(handler);
    if (currentHandlers && currentHandlers.size > 0) return;

    state.handlers.delete(channel);
    state.subscribedChannels.delete(channel);
    if (subscriber.isOpen) await subscriber.unsubscribe(channel);
  };
}

export function realtimeTransport() {
  return process.env.REDIS_URL?.trim() ? "redis" : "local";
}
