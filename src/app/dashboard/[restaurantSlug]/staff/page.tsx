import Link from "next/link";
import { FeatureGate } from "@/components/dashboard/feature-gate";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ActionForm } from "@/components/ui/action-form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { prisma } from "@/lib/prisma";
import { requireRestaurantOwner, requireAdminCrossTenantAccess } from "@/lib/tenant";
import { waiterPermissions } from "@/lib/waiter-permissions";
import { staffPermissions } from "@/lib/staff-permission-options";
import { StaffPermissionFields } from "./staff-permission-fields";
import { formatLocalizedDateTime } from "@/lib/localization";
import { saveStaffAccess } from "./actions";
export const dynamic = "force-dynamic";
export default async function StaffPage({ params }: { params: Promise<{ restaurantSlug: string }> }) {
  const { restaurantSlug } = await params, access = await requireRestaurantOwner(restaurantSlug);
  if (access.isSuperAdmin) await requireAdminCrossTenantAccess("View staff permissions and audit", access.restaurant.id);
  return <FeatureGate feature="staff" restaurantId={access.restaurant.id} restaurantSlug={restaurantSlug}><Content slug={restaurantSlug} id={access.restaurant.id} /></FeatureGate>;
}
async function Content({ slug, id }: { slug: string; id: string }) {
  const [members, history] = await Promise.all([
    prisma.restaurantUser.findMany({ where: { restaurantId: id }, select: { id: true, role: true, isActive: true, permissions: true, updatedAt: true, user: { select: { name: true, email: true } } }, orderBy: { createdAt: "asc" } }),
    prisma.auditLog.findMany({ where: { restaurantId: id, action: { in: ["staff.created", "staff.permissions_updated", "pos.cashier_switched", "pos.bill_edited", "pos.table_moved", "pos.bill_voided", "pos.receipt_refunded", "pos.receipt_recorded", "pos.bill_split", "order.status_changed"] } }, orderBy: { createdAt: "desc" }, take: 50, include: { actor: { select: { name: true } } } }),
  ]);
  return <div className="space-y-6" dir="rtl"><h1 className="text-2xl font-bold">کارکنان و مجوزها</h1><Link className="text-sm text-primary underline" href="/app">نصب و راهنمای سرویلا همراه</Link><p className="text-sm leading-7 text-muted-foreground">مجوزها روی سرور کنترل می‌شوند و با هر درخواست دوباره خوانده می‌شوند. مالک دسترسی کامل دارد و از این صفحه قابل محدودسازی نیست. کاربر آشپزخانه حتی با انتخاب گزینه‌های مالی به صندوق مالی دسترسی پیدا نمی‌کند؛ برای مسئول صندوق حساب کارمند بسازید.</p>
    <Card><CardHeader><CardTitle>افزودن کارمند جدید</CardTitle></CardHeader><CardContent><ActionForm action={saveStaffAccess} className="space-y-4"><Scope slug={slug} /><div className="grid gap-3 sm:grid-cols-2"><Field label="نام" name="name" required minLength={2} maxLength={80} /><Field label="ایمیل جدید" name="email" type="email" required autoComplete="off" /><Field label="رمز اولیه (حداقل ۱۲ کاراکتر)" name="password" type="password" minLength={12} maxLength={128} required autoComplete="new-password" /></div><StaffPermissionFields initialRole="STAFF" initial={waiterPermissions()} newAccount /><Active checked /><Button type="submit" className="min-h-11">ایجاد حساب کارکنان</Button></ActionForm></CardContent></Card>
    {members.map(member => <Card key={`${member.id}:${member.updatedAt.toISOString()}`}><CardHeader><CardTitle>{member.user.name || member.user.email} {member.role === "RESTAURANT_OWNER" ? "— مالک" : ""}</CardTitle><p className="text-sm text-muted-foreground" dir="ltr">{member.user.email}</p></CardHeader><CardContent>{member.role === "RESTAURANT_OWNER" ? <p className="text-sm text-muted-foreground">دسترسی کامل مالک؛ بدون تغییر از این صفحه.</p> : <ActionForm action={saveStaffAccess} className="space-y-4"><Scope slug={slug} /><input type="hidden" name="membershipId" value={member.id} /><input type="hidden" name="version" value={member.updatedAt.toISOString()} /><StaffPermissionFields initialRole={member.role} initial={staffPermissions(member.role, member.permissions)} /><Active checked={member.isActive} /><Button type="submit" className="min-h-11">ذخیرهٔ مجوزها</Button></ActionForm>}</CardContent></Card>)}
    <Card><CardHeader><CardTitle>آخرین ۵۰ عملیات حساس</CardTitle></CardHeader><CardContent><div className="overflow-x-auto"><table className="w-full min-w-[500px] text-right text-sm"><thead><tr className="border-b"><th className="p-3">عملیات</th><th>کاربر</th><th>زمان شمسی</th></tr></thead><tbody>{history.map(row => <tr className="border-b" key={row.id}><td className="p-3"><bdi>{row.action}</bdi></td><td>{row.actor?.name || "کاربر سیستم"}</td><td>{formatLocalizedDateTime(row.createdAt)}</td></tr>)}</tbody></table>{!history.length ? <p className="p-4 text-sm text-muted-foreground">هنوز عملیاتی ثبت نشده است.</p> : null}</div></CardContent></Card>
  </div>;
}
function Scope({ slug }: { slug: string }) { return <input type="hidden" name="restaurantSlug" value={slug} />; }
function Active({ checked }: { checked: boolean }) { return <Label className="flex min-h-11 items-center gap-2"><input className="size-5" type="checkbox" name="isActive" defaultChecked={checked} /> دسترسی حساب در این رستوران فعال باشد</Label>; }
function Field({ label, ...props }: React.ComponentProps<typeof Input> & { label: string }) { return <Label className="block">{label}<Input className="mt-2 min-h-11" {...props} /></Label>; }
