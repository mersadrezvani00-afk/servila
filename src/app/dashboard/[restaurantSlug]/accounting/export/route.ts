import { requireRestaurantOwner } from "@/lib/tenant";
import { prisma } from "@/lib/prisma";
import { ownedAccountingBranches, monthKey, accountingRange, type AccountRole } from "@/lib/branch-accounting";
import { csvRow } from "@/lib/journal-csv";

export async function GET(request: Request, { params }: { params: Promise<{ restaurantSlug: string }> }) {
  const { user, restaurant } = await requireRestaurantOwner((await params).restaurantSlug);
  const query = new URL(request.url).searchParams;
  const month = monthKey.safeParse(query.get("month"));
  if (!month.success) return new Response(null, { status: 400 });
  const book = await prisma.accountingBook.findUnique({ where: { ownerId: user.id } });
  if (!book) return new Response(null, { status: 404 });
  const branches = (await ownedAccountingBranches(user.id)).filter((b) => b.accountingBranch?.bookId === book.id);
  if (!branches.some((b) => b.id === restaurant.id)) return new Response(null, { status: 403 });
  const branch = query.get("branch");
  const scope = branches.filter((b) => !branch || b.id === branch);
  if (!scope.length) return new Response(null, { status: 403 });
  const { first, last } = accountingRange(month.data, book.timezone);
  const accounts = book.accounts as Partial<Record<AccountRole, { code: string }>>;
  const tax = query.get("scope") === "tax";
  const rows = await prisma.accountingJournal.findMany({
    where: {
      ...(tax ? { OR: [{ credit: { in: ["TAX", "SALES"] } }, { debit: { in: ["TAX", "SALES", "RETURNS"] } }] } : {}),
      bookId: book.id,
      restaurantId: { in: scope.map((b) => b.id) },
      dateKey: { gte: first, lte: last },
    },
    orderBy: [{ dateKey: "asc" }, { id: "asc" }],
    take: 50001,
  });
  if (rows.length > 50000) return new Response("خروجی را به یک شعبه محدود کنید.", { status: 413 });
  if (tax) {
    const sales = [
      csvRow([
        "تاریخ میلادی",
        "شناسه شعبه",
        "شعبه",
        "شناسه سند",
        "مرجع سفارش یا سند",
        "بدهکار",
        "بستانکار",
        "مبلغ واحد خرد",
        "ارز",
      ]),
    ];
    for (const r of rows)
      sales.push(
        csvRow([
          r.dateKey,
          r.restaurantId ?? "",
          scope.find((b) => b.id === r.restaurantId)?.name ?? "",
          r.sourceKey,
          r.sourceId ?? "",
          r.debit,
          r.credit,
          r.amount.toString(),
          book.currency,
        ]),
      );
    return new Response("\uFEFF" + sales.join("\r\n"), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Cache-Control": "private, no-store",
        "Content-Disposition": 'attachment; filename="sales-tax-review-' + month.data + '.csv"',
      },
    });
  }
  const lines = [
    csvRow(["شناسه", "تاریخ میلادی", "شعبه", "کد بدهکار", "کد بستانکار", "مبلغ واحد خرد", "ارز", "مرجع", "شرح"]),
  ];
  for (const r of rows)
    lines.push(
      csvRow([
        r.id,
        r.dateKey,
        scope.find((b) => b.id === r.restaurantId)!.name,
        accounts[r.debit as AccountRole]?.code ?? r.debit,
        accounts[r.credit as AccountRole]?.code ?? r.credit,
        r.amount.toString(),
        book.currency,
        r.sourceKey,
        r.memo,
      ]),
    );
  return new Response("\uFEFF" + lines.join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Cache-Control": "private, no-store",
      "Content-Disposition": 'attachment; filename="journal-' + month.data + '.csv"',
    },
  });
}
