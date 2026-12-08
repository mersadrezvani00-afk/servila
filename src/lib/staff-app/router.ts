import "server-only";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { advanceOwnCourierTrip, courierPointInput, listCourierTrips, recordCourierPosition } from "@/lib/courier-tracking";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { prisma } from "@/lib/prisma";
import { StaffApiError } from "./errors";
import { loginStaffApp, requireStaffIdentity, revokeStaffToken, staffSessionView, switchStaffRestaurant } from "./auth";
import { appCatalog, appOrders, appRequests, appStaff, appSummary, appTables } from "./data";
import { changeAppOrderStatus, changeAppRequest, collectAppPayment, createAppCategory, placeAppOrder, saveAppMenuItem, saveAppStaff, saveAppTable, syncOfflineCashOrder } from "./mutations";
import { appEvents } from "./events";

const localOrigins = ["http://localhost:5174", "http://127.0.0.1:5174", "http://localhost:4173", "http://127.0.0.1:4173"];
export function appCorsHeaders(request: Request) {
  const origin = request.headers.get("origin");
  const allowed = new Set(["https://localhost", "http://localhost", "capacitor://localhost", ...localOrigins,
    ...(process.env.STAFF_APP_ALLOWED_ORIGINS || "").split(",").map(value => value.trim()).filter(Boolean)]);
  if (origin && origin !== new URL(request.url).origin && !allowed.has(origin)) throw new StaffApiError(403, "این آدرس اپ در تنظیمات سرور مجاز نشده است.", "ORIGIN_NOT_ALLOWED");
  const headers = new Headers({
    "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", Vary: "Origin",
    "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "600",
  });
  if (origin) headers.set("Access-Control-Allow-Origin", origin);
  return headers;
}

async function jsonBody(request: Request) {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) throw new StaffApiError(415, "درخواست باید JSON باشد.", "JSON_REQUIRED");
  const text = await request.text();
  if (Buffer.byteLength(text, "utf8") > 128_000) throw new StaffApiError(413, "حجم درخواست بیش از حد مجاز است.");
  try { return JSON.parse(text); } catch { throw new StaffApiError(400, "ساختار درخواست معتبر نیست."); }
}

async function route(request: Request, segments: string[]) {
  const path = segments.join("/"), method = request.method;
  if (method === "OPTIONS") return new Response(null, { status: 204 });
  if ((!path || path === "health") && method === "GET") return Response.json({ name: "Servila Staff API", apiVersion: 1 });
  if (path === "auth/login" && method === "POST") return Response.json(await loginStaffApp(request, await jsonBody(request)));
  const identity = await requireStaffIdentity(request);
  if (path === "auth/logout" && method === "POST") { await revokeStaffToken(identity.claims); return new Response(null, { status: 204 }); }
  if (path === "me" && method === "GET") return Response.json(await staffSessionView(identity));
  if (path === "auth/restaurant" && method === "POST") {
    const { slug } = z.object({ slug: z.string().min(1).max(80) }).strict().parse(await jsonBody(request));
    return Response.json(await switchStaffRestaurant(identity, slug));
  }
  if (path === "catalog" && method === "GET") return Response.json(await appCatalog(identity));
  if (path === "tables" && method === "GET") return Response.json({ tables: await appTables(identity) });
  if (path === "orders" && method === "GET") return Response.json(await appOrders(identity, new URL(request.url)));
  if (path === "orders" && method === "POST") return Response.json(await placeAppOrder(identity, await jsonBody(request)), { status: 201 });
  if (path === "orders/offline-cash" && method === "POST") return Response.json(await syncOfflineCashOrder(identity, await jsonBody(request)), { status: 201 });
  if (segments[0] === "courier") {
    const { restaurant, user } = identity.access;
    await assertRestaurantPlanFeature(prisma, restaurant.id, "orders");
    if (path === "courier" && method === "GET") return Response.json({ trips: await listCourierTrips(restaurant.id, user.id) });
    if (method === "POST" && segments.length === 3) {
      const orderId = z.cuid().parse(segments[1]);
      if (segments[2] === "position") return Response.json({ saved: await recordCourierPosition(restaurant.id, orderId, user.id, courierPointInput.parse(await jsonBody(request))) });
      if (segments[2] === "status") {
        const { next } = z.object({ next: z.enum(["OUT_FOR_DELIVERY", "DELIVERED"]) }).strict().parse(await jsonBody(request));
        return Response.json({ saved: await advanceOwnCourierTrip(restaurant.id, orderId, user.id, next) });
      }
    }
  }
  if (path === "summary" && method === "GET") return Response.json(await appSummary(identity));
  if (path === "requests" && method === "GET") return Response.json({ requests: await appRequests(identity) });
  if (path === "staff" && method === "GET") return Response.json({ staff: await appStaff(identity) });
  if (path === "events" && method === "GET") {
    await assertRestaurantPlanFeature(prisma, identity.access.restaurant.id, "orders");
    return appEvents(request, identity);
  }
  if (segments[0] === "orders" && segments.length === 3 && method === "POST" && segments[2] === "payments") {
    return Response.json(await collectAppPayment(identity, segments[1], await jsonBody(request)));
  }
  if (segments[0] === "orders" && segments.length === 3 && method === "PATCH" && segments[2] === "status") {
    return Response.json(await changeAppOrderStatus(identity, segments[1], await jsonBody(request)));
  }
  if (segments[0] === "requests" && segments.length === 2 && method === "PATCH") return Response.json(await changeAppRequest(identity, segments[1], await jsonBody(request)));
  if (path === "menu" && method === "POST") return Response.json(await saveAppMenuItem(identity, null, await jsonBody(request)), { status: 201 });
  if (segments[0] === "menu" && segments.length === 2 && method === "PATCH") return Response.json(await saveAppMenuItem(identity, segments[1], await jsonBody(request)));
  if (path === "categories" && method === "POST") return Response.json(await createAppCategory(identity, await jsonBody(request)), { status: 201 });
  if (path === "staff" && method === "POST") return Response.json(await saveAppStaff(identity, null, await jsonBody(request)), { status: 201 });
  if (segments[0] === "staff" && segments.length === 2 && method === "PATCH") return Response.json(await saveAppStaff(identity, segments[1], await jsonBody(request)));
  if (path === "tables" && method === "POST") return Response.json(await saveAppTable(identity, null, await jsonBody(request)), { status: 201 });
  if (segments[0] === "tables" && segments.length === 2 && method === "PATCH") return Response.json(await saveAppTable(identity, segments[1], await jsonBody(request)));
  throw new StaffApiError(404, "مسیر API پیدا نشد.", "NOT_FOUND");
}

export async function handleStaffApi(request: Request, segments: string[]) {
  let cors = new Headers({ "Cache-Control": "no-store", Vary: "Origin" });
  try {
    cors = appCorsHeaders(request);
    const response = await route(request, segments);
    cors.forEach((value, key) => response.headers.set(key, value));
    return response;
  } catch (error) {
    let status = 500, code = "INTERNAL_ERROR", message = "انجام درخواست ممکن نشد؛ دوباره تلاش کنید.";
    if (error instanceof StaffApiError) { status = error.status; code = error.code; message = error.message; }
    else if (error instanceof z.ZodError) { status = 400; code = "INVALID_INPUT"; message = "اطلاعات واردشده کامل یا معتبر نیست."; }
    else if (error instanceof AppError) { status = error.status; code = error.code; message = error.message; }
    else if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code)) { status = 409; code = "CONFLICT"; message = "اطلاعات تکراری است یا هم‌زمان تغییر کرده؛ فهرست را تازه کنید."; }
    else console.error("[staff-app-api]", error instanceof Error ? error.message : "unknown error");
    return Response.json({ error: { code, message } }, { status, headers: cors });
  }
}
