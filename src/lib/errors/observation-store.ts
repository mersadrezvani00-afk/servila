import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import type { OperationalSignal, SanitizedErrorLog } from "./error-logger";

type Entry = { id: string; kind: "ERROR" | "SIGNAL"; createdAt: Date; module: string; provider: string | null; code: string | null; traceId: string | null; restaurantId: string | null; payload: Prisma.InputJsonValue };
type BufferState = { pending: Map<string, Entry>; draining?: Promise<void>; lastWarning: number };
const root = globalThis as typeof globalThis & { __mizinoObservationBuffer?: BufferState };
const buffer: BufferState = root.__mizinoObservationBuffer ??= { pending: new Map(), lastWarning: 0 };
const enabled = () => process.env.OBSERVABILITY_STORAGE !== "memory" && Boolean(process.env.DATABASE_URL);
const text = (value: string | undefined, max = 160) => value?.slice(0, max);

// Persist an allowlist only. Provider responses, causes, credentials and stack
// traces are deliberately not accepted, even if a caller supplies extra keys.
export function observationEntry(kind: "ERROR" | "SIGNAL", input: SanitizedErrorLog | OperationalSignal): Entry {
  const base = { createdAt: input.createdAt, module: input.module, provider: text(input.provider), restaurantId: text(input.restaurantId), traceId: text(input.traceId) };
  const payload = kind === "SIGNAL" ? { ...base, success: (input as OperationalSignal).success === true } : (() => {
    const error = input as SanitizedErrorLog;
    return { ...base, code: text(error.code), message: text(error.message, 2000), severity: error.severity,
      traceId: text(error.traceId), restaurantId: text(error.restaurantId), userId: text(error.userId),
      errorGroupId: text(error.errorGroupId), errorSignature: text(error.errorSignature, 2000),
      rootCauseTag: error.rootCauseTag, occurrenceCount: 1,
      affectedRestaurantIds: error.restaurantId ? [text(error.restaurantId)] : [] };
  })();
  return { id: randomUUID(), kind, createdAt: new Date(input.createdAt), module: input.module,
    provider: text(input.provider) ?? null, code: kind === "ERROR" ? text((input as SanitizedErrorLog).code) ?? null : null,
    traceId: text(input.traceId) ?? null,
    restaurantId: text(input.restaurantId) ?? null,
    payload: JSON.parse(JSON.stringify(payload)) as Prisma.InputJsonValue };
}

function drain(): Promise<void> {
  if (!enabled()) return Promise.resolve();
  if (buffer.draining) return buffer.draining;
  buffer.draining = (async () => {
    try {
      const { prisma } = await import("../prisma");
      while (buffer.pending.size) {
        const batch = [...buffer.pending.values()].slice(0, 200);
        await prisma.operationalObservation.createMany({ data: batch, skipDuplicates: true });
        for (const row of batch) buffer.pending.delete(row.id);
      }
    } catch {
      // No recursion into the error logger and no raw DB error/DSN in stdout.
      if (Date.now() - buffer.lastWarning > 60_000) {
        buffer.lastWarning = Date.now();
        console.warn("[observability] Persistent storage unavailable; bounded local fallback retained.");
      }
    } finally { buffer.draining = undefined; }
  })();
  return buffer.draining;
}

export function persistObservation(kind: "ERROR" | "SIGNAL", value: SanitizedErrorLog | OperationalSignal) {
  if (!enabled()) return;
  const entry = observationEntry(kind, value);
  if (!Number.isFinite(entry.createdAt.valueOf())) return;
  if (buffer.pending.size >= 2000) buffer.pending.delete(buffer.pending.keys().next().value!);
  buffer.pending.set(entry.id, entry);
  void drain();
}

// API request boundaries await a bounded drain; DB failure never breaks payment
// or order responses. A subsequent request/admin read retries the same event IDs.
export async function flushObservations(timeoutMs = 1500) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { await Promise.race([drain(), new Promise<void>(resolve => { timer = setTimeout(resolve, Math.max(1, timeoutMs)); })]); }
  finally { if (timer) clearTimeout(timer); }
}

export async function loadObservations(now = new Date()) {
  if (!enabled()) return null;
  await flushObservations();
  const { prisma } = await import("../prisma");
  const since = new Date(now.valueOf() - 30 * 86_400_000);
  const [errors, signals] = await prisma.$transaction([
    prisma.operationalObservation.findMany({ where: { kind: "ERROR", createdAt: { gte: since, lte: now } }, orderBy: [{ createdAt: "desc" }, { sequence: "desc" }], take: 10001, select: { payload: true, sequence: true } }),
    prisma.operationalObservation.findMany({ where: { kind: "SIGNAL", createdAt: { gte: new Date(now.valueOf() - 15 * 60_000), lte: now } }, orderBy: [{ createdAt: "desc" }, { sequence: "desc" }], take: 100001, select: { payload: true, sequence: true } }),
  ]);
  return { logs: errors.slice(0, 10000).map(row => ({ ...(row.payload as unknown as SanitizedErrorLog), sequence: row.sequence.toString() })),
    signals: signals.slice(0, 100000).map(row => ({ ...(row.payload as unknown as OperationalSignal), sequence: row.sequence.toString() })),
    truncated: errors.length > 10000 || signals.length > 100000 };
}
