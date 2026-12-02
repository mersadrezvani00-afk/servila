import type { CustomerLoyaltySettings } from "./customer-account-options";

export type AccrualRule = { mode: "SPEND" | "VISIT"; unit: number; minSpend: number };
export type RecordedAccrual = { points: number; unitInCents: number | null; accrualMode: string | null; minSpendInCents: number | null };

export function currentAccrualRule(settings: CustomerLoyaltySettings): AccrualRule {
  return { mode: settings.accrualMode, unit: settings.accrualMode === "VISIT" ? 1 : settings.pointsUnit, minSpend: settings.minVisitSpend };
}

// A null snapshot denotes a legacy spend-based entry, not today's configuration.
export function recordedAccrualRule(entry: RecordedAccrual, settings: CustomerLoyaltySettings): AccrualRule {
  return { mode: entry.accrualMode === "VISIT" ? "VISIT" : "SPEND", unit: entry.unitInCents ?? settings.pointsUnit, minSpend: entry.minSpendInCents ?? 0 };
}

export function earnedForPayment(paid: bigint, rule: AccrualRule) {
  if (paid <= BigInt(0)) return 0;
  if (!Number.isSafeInteger(rule.unit) || rule.unit < 1 || !Number.isSafeInteger(rule.minSpend) || rule.minSpend < 0) throw new Error("Invalid loyalty accrual rule");
  const points = rule.mode === "VISIT" ? (paid >= BigInt(rule.minSpend) ? BigInt(1) : BigInt(0)) : paid / BigInt(rule.unit);
  if (points > BigInt(2_147_483_647)) throw new Error("Loyalty points exceed storage limit");
  return Number(points);
}

export function accrualAdjustment(paid: bigint, entries: RecordedAccrual[], settings: CustomerLoyaltySettings) {
  const rule = entries.length ? recordedAccrualRule(entries[0], settings) : currentAccrualRule(settings);
  const recorded = entries.reduce((sum, entry) => sum + entry.points, 0);
  const entitled = entries.length || settings.enabled ? earnedForPayment(paid, rule) : 0;
  return { rule, points: entitled - recorded, entitled, recorded };
}
