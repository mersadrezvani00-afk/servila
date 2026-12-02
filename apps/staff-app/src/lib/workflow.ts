import type { CartLine, RequestItem } from "../types";
import { number } from "./format";

export function elapsedTime(value: string, now = Date.now()) {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return "زمان نامشخص";
  const minutes = Math.floor(Math.max(0, now - timestamp) / 60_000);
  if (minutes < 1) return "همین حالا";
  if (minutes < 60) return number(minutes) + " دقیقه پیش";
  if (minutes < 1440) return number(Math.floor(minutes / 60)) + " ساعت پیش";
  return number(Math.floor(minutes / 1440)) + " روز پیش";
}

export function itemQuantity(cart: CartLine[], itemId: string) {
  return cart.filter(line => line.id === itemId).reduce((sum, line) => sum + line.quantity, 0);
}

// A row counter must not silently remove a different modifier combination.
export function simpleLineKey(cart: CartLine[], itemId: string) {
  const lines = cart.filter(line => line.id === itemId);
  return lines.length === 1 && lines[0].selections.length === 0 ? lines[0].key : null;
}

export type RequestFilter = "all" | "new" | "progress";
export function requestView(requests: RequestItem[], filter: RequestFilter) {
  const active = requests.filter(request => request.status !== "DONE");
  const pending = (request: RequestItem) => request.status === "NEW" || request.status === "SEEN";
  // Seen requests still await the same "start following up" action as new ones.
  const counts = { all: active.length, new: active.filter(pending).length, progress: active.filter(request => request.status === "IN_PROGRESS").length };
  const visible = active.filter(request => filter === "all" || (filter === "new" ? pending(request) : request.status === "IN_PROGRESS"));
  visible.sort((a, b) => Number(a.status === "IN_PROGRESS") - Number(b.status === "IN_PROGRESS") ||
    Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id));
  return { counts, visible };
}
