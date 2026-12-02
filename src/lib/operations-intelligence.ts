import type { ErrorIntelligenceGroup, SanitizedErrorLog } from "./errors/error-logger";

export function intelligenceGroups(logs: SanitizedErrorLog[]): ErrorIntelligenceGroup[] {
  const groups = new Map<string, ErrorIntelligenceGroup>();
  for (const log of [...logs].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const old = groups.get(log.errorGroupId);
    const restaurants = new Set(old?.affectedRestaurantIds ?? []);
    if (log.restaurantId) restaurants.add(log.restaurantId);
    groups.set(log.errorGroupId, { affectedRestaurantIds: [...restaurants], code: log.code, count: (old?.count ?? 0) + 1,
      errorGroupId: log.errorGroupId, errorSignature: log.errorSignature, firstSeenAt: old?.firstSeenAt ?? log.createdAt,
      history: [log.createdAt, ...(old?.history ?? [])].slice(0, 50), lastOccurrence: log.createdAt, message: log.message,
      module: log.module, provider: log.provider, rootCauseTag: log.rootCauseTag, severity: log.severity,
      traceIds: [...new Set([log.traceId, ...(old?.traceIds ?? [])])].slice(0, 50) });
  }
  return [...groups.values()];
}
