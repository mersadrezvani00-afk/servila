"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { accountingBookInput, accountRole, accountRoles, manualAccountingJournal, monthKey, postAccountingMonth, reconcileAccountingBank, saveAccountingBook } from "@/lib/branch-accounting";
import { AppError } from "@/lib/errors";
import { parseISODate } from "@/lib/persian-date";
import { parseShiftMoney } from "@/lib/pos-shifts";
import { prisma } from "@/lib/prisma";
import { requireRestaurantOwner } from "@/lib/tenant";

export async function editAccountingBook(slug: string, form: FormData) {
  const { restaurant, user } = await requireRestaurantOwner(slug);
  const result = accountingBookInput.safeParse({
    name: form.get("name"), restaurantIds: form.getAll("branch"),
    accounts: Object.fromEntries(Object.keys(accountRoles).map(role => [role, { code: form.get(`code-${role}`), label: form.get(`label-${role}`) }])),
  });
  if (!result.success) return { success: false, message: "شعبه‌ها و کد یکتای همهٔ حساب‌ها را بررسی کنید." };
  try { await saveAccountingBook(user.id, restaurant.id, result.data); }
  catch (error) {
    if (error instanceof AppError) return { success: false, message: error.message };
    throw error;
  }
  revalidatePath(`/dashboard/${restaurant.slug}/accounting`);
  return { success: true, message: "ساختار دفتر ذخیره شد." };
}

export async function updateAccountingMonth(slug: string, form: FormData) {
  const { restaurant, user } = await requireRestaurantOwner(slug);
  const result = z.object({ month: monthKey, op: z.enum(["import", "close"]) }).safeParse({ month: form.get("month"), op: form.get("operation") });
  if (!result.success || (result.data.op === "close" && !form.has("confirmed"))) return { success: false, message: "بازه و تصمیم بستن دوره را بررسی کنید." };
  try {
    const { count, closed } = await postAccountingMonth(user.id, result.data.month, result.data.op === "close");
    revalidatePath(`/dashboard/${restaurant.slug}/accounting`);
    return { success: true, message: `${count.toLocaleString("fa-IR")} سند تازه ثبت شد.${closed ? " دوره بسته شد." : ""}` };
  } catch (error) {
    if (error instanceof AppError) return { success: false, message: error.message };
    throw error;
  }
}

export async function saveAccountingJournal(slug: string, form: FormData) {
  const { restaurant, user } = await requireRestaurantOwner(slug);
  const book = await prisma.accountingBook.findUnique({ where: { ownerId: user.id }, select: { currency: true } });
  const correctionOf = String(form.get("correctionOf") ?? "") || undefined;
  const validated = z.object({ restaurantId: z.cuid(), requestId: z.uuid(), dateKey: z.string().refine(value => Boolean(parseISODate(value)) && monthKey.safeParse(value.slice(0, 7)).success),
    debit: accountRole, credit: accountRole, memo: z.string().trim().min(4).max(240), correctionOf: z.cuid().optional(),
  }).safeParse({ restaurantId: form.get("restaurantId"), requestId: form.get("requestId"), dateKey: form.get("dateKey"), debit: form.get("debit") ?? "CASH", credit: form.get("credit") ?? "BANK", memo: form.get("memo"), correctionOf });
  const amount = book && !correctionOf ? parseShiftMoney(form.get("amount"), book.currency) : 1;
  if (!book || !validated.success || !amount) return { success: false, message: "شعبه، تاریخ، مبلغ و شرح سند را بررسی کنید." };
  try {
    await manualAccountingJournal(user.id, { ...validated.data, amount });
    revalidatePath(`/dashboard/${restaurant.slug}/accounting`);
    return { success: true, message: "سند جدید در دفتر ثبت شد." };
  } catch (error) {
    if (error instanceof AppError) return { success: false, message: error.message };
    throw error;
  }
}

export async function matchBankStatement(slug: string, form: FormData) {
  const { restaurant, user } = await requireRestaurantOwner(slug);
  const book = await prisma.accountingBook.findUnique({ where: { ownerId: user.id }, select: { currency: true } });
  const validated = z.object({ id: z.uuid(), restaurantId: z.cuid(), month: monthKey, reference: z.string().trim().min(2).max(100) })
    .safeParse({ id: form.get("requestId"), restaurantId: form.get("restaurantId"), month: form.get("month"), reference: form.get("reference") });
  const statementNet = book ? parseShiftMoney(form.get("net"), book.currency, true) : null;
  if (!validated.success || statementNet === null) return { success: false, message: "شعبه، بازه، شناسه و خالص گردش صورت‌حساب را بررسی کنید." };
  try {
    await reconcileAccountingBank(user.id, { ...validated.data, statementNet });
    revalidatePath(`/dashboard/${restaurant.slug}/accounting`);
    return { success: true, message: "نتیجهٔ مغایرت بانکی ثبت شد." };
  } catch (error) {
    if (error instanceof AppError) return { success: false, message: error.message };
    throw error;
  }
}
