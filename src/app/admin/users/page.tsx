import Link from "next/link";
import { Search, UserPlus } from "lucide-react";

import { FlashBanner } from "@/components/admin/flash-banner";
import { UserManagementDrawer } from "@/components/admin/user-management-drawer";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDisplayLabel, formatLocalizedDate, formatLocalizedNumber } from "@/lib/localization";
import { prisma } from "@/lib/prisma";
import { requireAdminCrossTenantAccess } from "@/lib/tenant";
import { saveUser } from "../actions";

type SearchParams = Promise<{
  access?: string;
  active?: string;
  flashMessage?: string;
  flashType?: "success" | "error" | "info";
  page?: string;
  q?: string;
  restaurantId?: string;
  role?: string;
}>;

const pageSize = 10;

export default async function AdminUsersPage({ searchParams }: { searchParams: SearchParams }) {
  await requireAdminCrossTenantAccess("Manage users across restaurant tenants");
  const params = await searchParams;
  const query = params.q?.trim() ?? "";
  const role = params.role ?? "all";
  const active = params.active ?? "all";
  const access = params.access ?? "all";
  const restaurantId = params.restaurantId ?? "all";
  const page = Math.max(Number.parseInt(params.page ?? "1", 10) || 1, 1);

  const [users, restaurants] = await Promise.all([
    prisma.user.findMany({
      where: {
        ...(role !== "all" ? { role: role as "USER" | "SUPER_ADMIN" } : {}),
        ...(active !== "all" ? { isActive: active === "active" } : {}),
        ...(query
          ? {
              OR: [
                { name: { contains: query, mode: "insensitive" } },
                { email: { contains: query, mode: "insensitive" } },
              ],
            }
          : {}),
        ...(restaurantId !== "all" ? { restaurantUsers: { some: { restaurantId } } } : {}),
        ...(access === "with_access"
          ? { restaurantUsers: { some: {} } }
          : access === "without_access"
            ? { restaurantUsers: { none: {} } }
            : {}),
      },
      orderBy: { createdAt: "desc" },
      include: {
        restaurantUsers: {
          orderBy: { createdAt: "desc" },
          include: {
            restaurant: { select: { id: true, name: true, slug: true, status: true } },
          },
        },
      },
    }),
    prisma.restaurant.findMany({
      orderBy: { name: "asc" },
      select: { id: true, name: true, slug: true, status: true },
    }),
  ]);

  const total = users.length;
  const pageCount = Math.max(Math.ceil(total / pageSize), 1);
  const currentPage = Math.min(page, pageCount);
  const paginatedUsers = users.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  return (
    <div className="w-full space-y-8">
      <FlashBanner message={params.flashMessage} type={params.flashType} />

      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">Users</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground">مدیریت کاربران</h1>
        <p className="mt-2 max-w-2xl text-sm leading-7 text-muted-foreground">
          اطلاعات پایه، نقش‌ها و دسترسی رستوران‌ها را با یک الگوی Drawer یکپارچه مدیریت کنید.
        </p>
      </header>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Stat label="کل کاربران" value={total} />
        <Stat label="کاربران فعال" value={users.filter((user) => user.isActive).length} />
        <Stat label="مدیران کل" value={users.filter((user) => user.role === "SUPER_ADMIN").length} />
        <Stat label="بدون دسترسی" value={users.filter((user) => user.restaurantUsers.length === 0).length} />
      </div>

      <section className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 rounded-xl border border-border bg-card shadow-sm">
          <form className="grid gap-3 border-b border-border p-5 md:grid-cols-2 xl:grid-cols-5 xl:items-end">
            <div className="space-y-2 xl:col-span-2">
              <Label htmlFor="q">جست‌وجو</Label>
              <div className="relative">
                <Search className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground/70" />
                <Input className="h-10 rounded-xl bg-muted/40 pr-9 shadow-none" defaultValue={query} id="q" name="q" placeholder="نام یا ایمیل" />
              </div>
            </div>
            <SelectField label="نقش" labels={["همه", "کاربر", "مدیر کل"]} name="role" options={["all", "USER", "SUPER_ADMIN"]} value={role} />
            <SelectField label="وضعیت" labels={["همه", "فعال", "غیرفعال"]} name="active" options={["all", "active", "inactive"]} value={active} />
            <SelectField label="دسترسی" labels={["همه", "دارای دسترسی", "بدون دسترسی"]} name="access" options={["all", "with_access", "without_access"]} value={access} />
            <Button className="rounded-xl bg-foreground text-background hover:opacity-90" type="submit">اعمال فیلتر</Button>
          </form>

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-border">
              <thead className="bg-muted/40 text-xs text-muted-foreground">
                <tr>
                  <th className="px-5 py-3 text-right">کاربر</th>
                  <th className="px-5 py-3 text-right">نقش</th>
                  <th className="px-5 py-3 text-right">وضعیت</th>
                  <th className="px-5 py-3 text-right">دسترسی</th>
                  <th className="px-5 py-3 text-right">تاریخ</th>
                  <th className="px-5 py-3 text-left">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {paginatedUsers.map((user) => (
                  <tr className="transition-colors hover:bg-muted/40" key={user.id}>
                    <td className="px-5 py-4">
                      <p className="text-sm font-medium">{user.name ?? "کاربر بدون نام"}</p>
                      <p className="mt-1 text-xs text-muted-foreground" dir="ltr">{user.email}</p>
                    </td>
                    <td className="px-5 py-4"><Badge variant="outline">{formatDisplayLabel(user.role)}</Badge></td>
                    <td className="px-5 py-4"><Badge variant={user.isActive ? "default" : "outline"}>{user.isActive ? "فعال" : "غیرفعال"}</Badge></td>
                    <td className="px-5 py-4 text-sm text-muted-foreground">{formatLocalizedNumber(user.restaurantUsers.length)} رستوران</td>
                    <td className="px-5 py-4 text-sm text-muted-foreground">{formatLocalizedDate(user.createdAt)}</td>
                    <td className="px-5 py-4 text-left">
                      <UserManagementDrawer restaurants={restaurants} user={user} />
                    </td>
                  </tr>
                ))}
                {paginatedUsers.length === 0 ? (
                  <tr><td className="px-5 py-12 text-center text-sm text-muted-foreground" colSpan={6}>کاربری پیدا نشد.</td></tr>
                ) : null}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between border-t border-border p-5">
            <PaginationLink currentPage={currentPage} direction="prev" disabled={currentPage <= 1} searchParams={params} />
            <span className="text-xs text-muted-foreground">صفحه {formatLocalizedNumber(currentPage)} از {formatLocalizedNumber(pageCount)}</span>
            <PaginationLink currentPage={currentPage} direction="next" disabled={currentPage >= pageCount} searchParams={params} />
          </div>
        </div>

        <aside className="rounded-xl border border-border bg-card p-5 shadow-sm xl:sticky xl:top-24">
          <span className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary"><UserPlus className="size-4" /></span>
          <h2 className="mt-4 text-lg font-semibold">ایجاد کاربر</h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">حساب جدید و نقش اولیه آن را تعریف کنید.</p>
          <ActionForm action={saveUser} className="mt-6 grid gap-4">
            <input name="returnTo" type="hidden" value="/admin/users" />
            <Field label="نام" name="name" />
            <Field label="ایمیل" name="email" type="email" />
            <Field label="رمز عبور" name="password" type="password" />
            <div className="space-y-2">
              <Label htmlFor="role-create">نقش سراسری</Label>
              <select className="h-10 w-full rounded-xl border border-border bg-muted/40 px-3 text-sm" defaultValue="USER" id="role-create" name="role">
                <option value="USER">کاربر</option>
                <option value="SUPER_ADMIN">مدیر کل</option>
              </select>
            </div>
            <Button className="h-10 bg-primary text-primary-foreground hover:opacity-90" type="submit">
              <UserPlus className="size-4" />
              ایجاد کاربر
            </Button>
          </ActionForm>
        </aside>
      </section>
    </div>
  );
}

function Field({ label, name, type = "text" }: { label: string; name: string; type?: string }) {
  return (
    <div className="space-y-2">
      <Label htmlFor={name}>{label}</Label>
      <Input className="h-10 rounded-xl border-border bg-muted/40 shadow-none" id={name} name={name} type={type} />
    </div>
  );
}

function SelectField({
  label,
  labels,
  name,
  options,
  value,
}: {
  label: string;
  labels: string[];
  name: string;
  options: string[];
  value: string;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={name}>{label}</Label>
      <select className="h-10 w-full rounded-xl border border-border bg-muted/40 px-3 text-sm" defaultValue={value} id={name} name={name}>
        {options.map((option, index) => <option key={option} value={option}>{labels[index] ?? option}</option>)}
      </select>
    </div>
  );
}

function PaginationLink({
  currentPage,
  direction,
  disabled,
  searchParams,
}: {
  currentPage: number;
  direction: "prev" | "next";
  disabled: boolean;
  searchParams: Record<string, string | undefined>;
}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams)) if (value) params.set(key, value);
  params.set("page", String(direction === "prev" ? currentPage - 1 : currentPage + 1));
  return (
    <Button asChild variant="outline">
      <Link href={disabled ? "/admin/users" : `/admin/users?${params.toString()}`}>{direction === "prev" ? "قبلی" : "بعدی"}</Link>
    </Button>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <Card>
      <CardContent className="p-5">
        <p className="text-2xl font-semibold">{formatLocalizedNumber(value)}</p>
        <p className="mt-1 text-sm text-muted-foreground">{label}</p>
      </CardContent>
    </Card>
  );
}
