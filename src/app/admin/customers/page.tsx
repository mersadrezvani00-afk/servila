import Link from "next/link";
import { Prisma } from "@prisma/client";
import { requireAdminCrossTenantAccess } from "@/lib/tenant";
import { prisma } from "@/lib/prisma";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatLocalizedDate } from "@/lib/localization";
import { openRestaurantWorkspace } from "../restaurants/workspace-actions";

export const dynamic = "force-dynamic";
export default async function AdminCustomersPage({ searchParams }: { searchParams: Promise<{ search?: string; restaurantId?: string; page?: string }> }) {
  await requireAdminCrossTenantAccess("View verified customer directory across restaurants");
  const query = await searchParams;
  const search = (query.search || "").trim().slice(0, 80);
  const restaurantId = (query.restaurantId || "").slice(0, 80);
  const where: Prisma.CustomerAccountWhereInput = { ...(restaurantId ? { restaurantId } : {}), ...(search ? { OR: [{ phone: { contains: search } }, { name: { contains: search, mode: "insensitive" } }] } : {}) };
  const total = await prisma.customerAccount.count({ where });
  const pages = Math.max(1, Math.ceil(total / 30));
  const page = Math.min(pages, Math.max(1, Math.floor(Number(query.page) || 1)));
  const [customers, restaurants] = await Promise.all([
    prisma.customerAccount.findMany({ where, take: 30, skip: (page - 1) * 30, orderBy: { createdAt: "desc" }, select: { id: true, name: true, phone: true, createdAt: true, lastLoginAt: true, isActive: true, marketingConsent: true, restaurant: { select: { id: true, name: true } } } }),
    prisma.restaurant.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  const href = (nextPage: number) => `/admin/customers?${new URLSearchParams({ search, restaurantId, page: String(nextPage) })}`;
  return <div className="space-y-6" dir="rtl"><header><h1 className="text-2xl font-semibold">مشتریان رستوران‌ها</h1><p className="mt-2 text-sm text-muted-foreground">حساب‌های تأییدشدهٔ مشتریان در سراسر پلتفرم؛ عضویت هر رستوران مستقل است.</p></header><Card><CardHeader><CardTitle>{total} عضویت مشتری</CardTitle><CardDescription>شمارهٔ یکسان در چند رستوران، چند عضویت جدا محسوب می‌شود.</CardDescription></CardHeader><CardContent className="space-y-4"><form method="get" className="flex flex-wrap items-end gap-3"><div className="flex-1 space-y-2"><Label htmlFor="admin-customer-search">نام یا موبایل</Label><Input id="admin-customer-search" name="search" defaultValue={search} /></div><div className="space-y-2"><Label htmlFor="admin-customer-restaurant">رستوران</Label><select id="admin-customer-restaurant" name="restaurantId" className="min-h-11 max-w-full rounded-xl border bg-background px-3" defaultValue={restaurantId}><option value="">همهٔ رستوران‌ها</option>{restaurants.map((restaurant) => <option value={restaurant.id} key={restaurant.id}>{restaurant.name}</option>)}</select></div><Button type="submit">جست‌وجو</Button></form>{!customers.length ? <div className="rounded-xl border border-dashed p-8 text-center">مشتری‌ای پیدا نشد.</div> : <div className="overflow-x-auto"><table className="w-full whitespace-nowrap text-right text-sm"><thead className="border-b text-muted-foreground"><tr>{["مشتری", "موبایل", "رستوران", "عضویت", "وضعیت", "پرونده"].map((title) => <th className="p-3" key={title}>{title}</th>)}</tr></thead><tbody>{customers.map((customer) => <tr className="border-b" key={customer.id}><td className="p-3">{customer.name || "بدون نام"}</td><td className="p-3"><bdi>{customer.phone}</bdi></td><td className="p-3">{customer.restaurant.name}</td><td className="p-3">{formatLocalizedDate(customer.createdAt)}</td><td className="p-3">{customer.isActive ? "فعال" : "غیرفعال"}</td><td className="p-3"><form action={openRestaurantWorkspace.bind(null, customer.restaurant.id, { page: "customers", memberId: customer.id })}><Button type="submit" variant="outline" size="sm">مشاهدهٔ پرونده</Button></form></td></tr>)}</tbody></table></div>}<div className="flex items-center justify-between"><p className="text-xs text-muted-foreground">صفحه {page} از {pages}</p><div className="flex gap-2">{page > 1 ? <Button asChild variant="outline"><Link href={href(page - 1)}>قبلی</Link></Button> : null}{page < pages ? <Button asChild variant="outline"><Link href={href(page + 1)}>بعدی</Link></Button> : null}</div></div></CardContent></Card></div>;
}
