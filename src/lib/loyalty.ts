import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { toLatinDigits } from "@/lib/mobile-phone";

const PAGE_SIZE = 20;

export function normalizeCustomerPhone(value: string): string | null {
  const digits = toLatinDigits(value).replace(/\D/g, "");
  if (/^09\d{9}$/.test(digits)) return digits;
  if (/^989\d{9}$/.test(digits)) return `0${digits.slice(2)}`;
  if (/^00989\d{9}$/.test(digits)) return `0${digits.slice(4)}`;
  return null;
}

export function loyaltyPointsUnit(currency: string): number {
  switch (currency.toUpperCase()) {
    case "IRR": return 100_000;
    case "USD": return 1_000; // $10 in cents
    default: return 10_000; // 10,000 toman
  }
}

type TierSettings = { regularOrders: number; loyalOrders: number; vipOrders: number };
export function loyaltyTier(paidOrderCount: number, settings: TierSettings = { regularOrders: 2, loyalOrders: 5, vipOrders: 10 }): "NEW" | "REGULAR" | "LOYAL" | "VIP" {
  if (paidOrderCount >= settings.vipOrders) return "VIP";
  if (paidOrderCount >= settings.loyalOrders) return "LOYAL";
  if (paidOrderCount >= settings.regularOrders) return "REGULAR";
  return "NEW";
}

type CustomerRow = {
  phone: string;
  name: string;
  orderCount: number;
  paidOrderCount: number;
  totalPaid: bigint;
  firstOrderAt: Date;
  lastOrderAt: Date;
};

type SummaryRow = {
  totalCustomers: number;
  filteredCustomers: number;
  repeatCustomers: number;
  vipCustomers: number;
};

type OrderRow = {
  id: string;
  orderNumber: number;
  createdAt: Date;
  totalInCents: number;
  status: string;
  paidInCents: bigint;
};

function customerQuery(restaurantId: string, currency: string) {
  return Prisma.sql`
    WITH phone_orders AS (
      SELECT o.id, o."orderNumber", o."customerName", o."totalInCents", o."createdAt", o.status,
        CASE
          WHEN normalized.digits ~ '^09[0-9]{9}$' THEN normalized.digits
          WHEN normalized.digits ~ '^989[0-9]{9}$' THEN '0' || SUBSTRING(normalized.digits FROM 3)
          WHEN normalized.digits ~ '^00989[0-9]{9}$' THEN '0' || SUBSTRING(normalized.digits FROM 5)
          ELSE NULL
        END AS phone
      FROM "orders" o
      CROSS JOIN LATERAL (
        SELECT REGEXP_REPLACE(
          TRANSLATE(o."customerPhone", '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', '01234567890123456789'),
          '[^0-9]', '', 'g'
        ) AS digits
      ) normalized
      WHERE o."restaurantId" = ${restaurantId}
        AND o."customerPhone" IS NOT NULL
        AND o.status::text NOT IN ('DRAFT', 'CANCELLED', 'REJECTED')
    ), order_spend AS (
      SELECT o.*,
        GREATEST(0, LEAST(o."totalInCents"::bigint, COALESCE(payments.paid, 0)))::bigint AS paid
      FROM phone_orders o
      LEFT JOIN LATERAL (
        SELECT SUM(p."amountInCents")::bigint AS paid
        FROM "Payment" p
        WHERE p."restaurantId" = ${restaurantId}
          AND p."orderId" = o.id
          AND p.currency = ${currency}
          AND p.status::text = 'SUCCEEDED'
      ) payments ON true
      WHERE o.phone IS NOT NULL
    ), customer_rollup AS (
      SELECT o.phone,
        COALESCE((ARRAY_AGG(BTRIM(o."customerName") ORDER BY o."createdAt" DESC)
          FILTER (WHERE o."customerName" IS NOT NULL AND BTRIM(o."customerName") <> ''))[1], '') AS name,
        COUNT(*)::int AS "orderCount",
        COUNT(*) FILTER (WHERE o.paid > 0)::int AS "paidOrderCount",
        SUM(o.paid)::bigint AS "totalPaid",
        MIN(o."createdAt") AS "firstOrderAt",
        MAX(o."createdAt") AS "lastOrderAt"
      FROM order_spend o
      GROUP BY o.phone
    )
  `;
}

function toCustomer(row: CustomerRow, currency: string, tierSettings?: TierSettings) {
  const totalPaid = Number(row.totalPaid);
  return {
    phone: row.phone,
    name: row.name || "مشتری بدون نام",
    orderCount: row.orderCount,
    paidOrderCount: row.paidOrderCount,
    totalPaid,
    points: Math.floor(totalPaid / loyaltyPointsUnit(currency)),
    tier: loyaltyTier(row.paidOrderCount, tierSettings),
    firstOrderAt: row.firstOrderAt,
    lastOrderAt: row.lastOrderAt,
  };
}

export type LoyaltyCustomer = ReturnType<typeof toCustomer>;

export async function getLoyaltyCustomers(input: {
  restaurantId: string;
  currency: string;
  search: string;
  page: number;
  selectedPhone?: string | null;
  tierSettings?: TierSettings;
}, db: Prisma.TransactionClient | typeof prisma = prisma) {
  const search = input.search.trim().slice(0, 80);
  const searchDigits = search.replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 1632));
  const selectedPhone = input.selectedPhone ? normalizeCustomerPhone(input.selectedPhone) : null;
  const base = customerQuery(input.restaurantId, input.currency);
  const filter = Prisma.sql`(${search} = '' OR phone LIKE ${`%${searchDigits}%`} OR name ILIKE ${`%${search}%`})`;

  const [summary] = await db.$queryRaw<SummaryRow[]>(Prisma.sql`
    ${base}
    SELECT COUNT(*)::int AS "totalCustomers",
      COUNT(*) FILTER (WHERE ${filter})::int AS "filteredCustomers",
      COUNT(*) FILTER (WHERE "paidOrderCount" >= 2)::int AS "repeatCustomers",
      COUNT(*) FILTER (WHERE "paidOrderCount" >= ${input.tierSettings?.vipOrders ?? 10})::int AS "vipCustomers"
    FROM customer_rollup
  `);
  const page = Math.min(
    Math.max(1, Math.floor(input.page) || 1),
    Math.max(1, Math.ceil((summary?.filteredCustomers ?? 0) / PAGE_SIZE)),
  );
  const [rows, selectedRows, recentOrders] = await Promise.all([
    db.$queryRaw<CustomerRow[]>(Prisma.sql`
      ${base}
      SELECT * FROM customer_rollup WHERE ${filter}
      ORDER BY "lastOrderAt" DESC, phone ASC
      LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}
    `),
    selectedPhone ? db.$queryRaw<CustomerRow[]>(Prisma.sql`
      ${base}
      SELECT * FROM customer_rollup WHERE phone = ${selectedPhone} LIMIT 1
    `) : Promise.resolve([]),
    selectedPhone ? db.$queryRaw<OrderRow[]>(Prisma.sql`
      ${base}
      SELECT id, "orderNumber", "createdAt", "totalInCents", status::text AS status,
        paid AS "paidInCents"
      FROM order_spend WHERE phone = ${selectedPhone}
      ORDER BY "createdAt" DESC LIMIT 10
    `) : Promise.resolve([]),
  ]);

  return {
    customers: rows.map((row) => toCustomer(row, input.currency, input.tierSettings)),
    selectedCustomer: selectedRows[0] ? toCustomer(selectedRows[0], input.currency, input.tierSettings) : null,
    recentOrders,
    summary: summary ?? { totalCustomers: 0, filteredCustomers: 0, repeatCustomers: 0, vipCustomers: 0 },
    page,
    pageSize: PAGE_SIZE,
    totalPages: Math.max(1, Math.ceil((summary?.filteredCustomers ?? 0) / PAGE_SIZE)),
  };
}
