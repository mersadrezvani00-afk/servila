"use client";

import { Shield, Trash2, UserRound } from "lucide-react";

import {
  removeRestaurantAccess,
  saveRestaurantAccess,
  saveUser,
  setUserActive,
} from "@/app/admin/actions";
import { ConfirmSubmitButton } from "@/components/admin/confirm-submit-button";
import { ActionDrawer } from "@/components/ui/action-drawer";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDisplayLabel } from "@/lib/localization";

type RestaurantOption = {
  id: string;
  name: string;
  slug: string;
};

type UserItem = {
  email: string;
  id: string;
  isActive: boolean;
  name: string | null;
  restaurantUsers: Array<{
    id: string;
    isActive: boolean;
    role: "RESTAURANT_OWNER" | "STAFF" | "KITCHEN_STAFF";
    restaurant: RestaurantOption & {
      status: "ACTIVE" | "SUSPENDED" | "ARCHIVED";
    };
  }>;
  role: "USER" | "SUPER_ADMIN";
};

export function UserManagementDrawer({
  restaurants,
  user,
}: {
  restaurants: RestaurantOption[];
  user: UserItem;
}) {
  return (
    <ActionDrawer
      description={user.email}
      status={<Badge variant={user.isActive ? "default" : "outline"}>{user.isActive ? "فعال" : "غیرفعال"}</Badge>}
      title={user.name ?? "کاربر بدون نام"}
      trigger={<Shield className="size-4" />}
      triggerSize="icon"
      triggerVariant="outline"
    >
      <div className="space-y-8">
        <DrawerSection description="اطلاعات هویتی و ورود کاربر" icon={UserRound} title="Basic Info">
          <ActionForm action={saveUser} className="grid gap-4">
            <input name="id" type="hidden" value={user.id} />
            <input name="returnTo" type="hidden" value="/admin/users" />
            <Field defaultValue={user.name ?? ""} label="نام" name="name" />
            <Field defaultValue={user.email} label="ایمیل" name="email" type="email" />
            <Field label="رمز عبور جدید" name="password" type="password" />
            <div className="space-y-2">
              <Label htmlFor={`role-${user.id}`}>Role & Permissions</Label>
              <select
                className="h-10 w-full rounded-xl border border-border bg-muted/40 px-3 text-sm"
                defaultValue={user.role}
                id={`role-${user.id}`}
                name="role"
              >
                <option value="USER">کاربر</option>
                <option value="SUPER_ADMIN">مدیر کل</option>
              </select>
            </div>
            <Button className="bg-primary text-primary-foreground hover:opacity-90" type="submit">ذخیره اطلاعات</Button>
          </ActionForm>
        </DrawerSection>

        <DrawerSection description="فعال یا غیرفعال‌کردن حساب" icon={Shield} title="Role & Permissions">
          <ActionForm action={setUserActive} className="rounded-xl border border-border bg-muted/40 p-4">
            <input name="id" type="hidden" value={user.id} />
            <input name="returnTo" type="hidden" value="/admin/users" />
            <label className="flex items-center justify-between gap-4 text-sm">
              <span>
                <span className="block font-medium">حساب فعال</span>
                <span className="mt-1 block text-xs text-muted-foreground">اجازه ورود و استفاده از دسترسی‌ها</span>
              </span>
              <input className="size-4 accent-primary" defaultChecked={user.isActive} name="isActive" type="checkbox" />
            </label>
            <Button className="mt-4 w-full" type="submit" variant="outline">به‌روزرسانی وضعیت</Button>
          </ActionForm>
        </DrawerSection>

        <DrawerSection description="عضویت‌ها و نقش‌های رستورانی" icon={Shield} title="Restaurant Access">
          <div className="grid gap-3">
            {user.restaurantUsers.map((membership) => (
              <div className="rounded-xl border border-border bg-card p-4" key={membership.id}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold">{membership.restaurant.name}</p>
                    <p className="mt-1 text-xs text-muted-foreground" dir="ltr">/{membership.restaurant.slug}</p>
                  </div>
                  <Badge variant="outline">{formatDisplayLabel(membership.role)}</Badge>
                </div>
                <ActionForm action={saveRestaurantAccess} className="mt-4 grid gap-3">
                  <input name="id" type="hidden" value={membership.id} />
                  <input name="userId" type="hidden" value={user.id} />
                  <input name="restaurantId" type="hidden" value={membership.restaurant.id} />
                  <input name="returnTo" type="hidden" value="/admin/users" />
                  <select className="h-10 rounded-xl border border-border bg-muted/40 px-3 text-sm" defaultValue={membership.role} name="role">
                    <option value="RESTAURANT_OWNER">مالک رستوران</option>
                    <option value="STAFF">کارمند</option>
                    <option value="KITCHEN_STAFF">کارمند آشپزخانه</option>
                  </select>
                  <label className="flex items-center gap-2 text-sm text-muted-foreground">
                    <input className="accent-primary" defaultChecked={membership.isActive} name="isActive" type="checkbox" />
                    دسترسی فعال
                  </label>
                  <div className="flex gap-2">
                    <Button className="flex-1" size="sm" type="submit" variant="outline">ذخیره دسترسی</Button>
                  </div>
                </ActionForm>
                <ActionForm action={removeRestaurantAccess} className="mt-2">
                  <input name="id" type="hidden" value={membership.id} />
                  <input name="returnTo" type="hidden" value="/admin/users" />
                  <ConfirmSubmitButton
                    className="w-full justify-start text-destructive hover:bg-destructive-muted"
                    confirmMessage={`دسترسی ${membership.restaurant.name} از ${user.email} حذف شود؟`}
                    size="sm"
                    variant="ghost"
                  >
                    <Trash2 className="size-4" />
                    حذف دسترسی
                  </ConfirmSubmitButton>
                </ActionForm>
              </div>
            ))}
            {user.restaurantUsers.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border bg-muted/40 p-6 text-center text-sm text-muted-foreground">
                دسترسی رستورانی وجود ندارد.
              </div>
            ) : null}
          </div>

          <ActionForm action={saveRestaurantAccess} className="mt-4 grid gap-3 rounded-xl border border-dashed border-border bg-muted/40 p-4">
            <input name="userId" type="hidden" value={user.id} />
            <input name="returnTo" type="hidden" value="/admin/users" />
            <p className="text-sm font-semibold">افزودن دسترسی</p>
            <select className="h-10 rounded-xl border border-border bg-card px-3 text-sm" name="restaurantId">
              {restaurants.map((restaurant) => (
                <option key={restaurant.id} value={restaurant.id}>{restaurant.name} /{restaurant.slug}</option>
              ))}
            </select>
            <select className="h-10 rounded-xl border border-border bg-card px-3 text-sm" defaultValue="STAFF" name="role">
              <option value="RESTAURANT_OWNER">مالک رستوران</option>
              <option value="STAFF">کارمند</option>
              <option value="KITCHEN_STAFF">کارمند آشپزخانه</option>
            </select>
            <input name="isActive" type="hidden" value="on" />
            <Button className="bg-foreground text-background hover:opacity-90" type="submit">افزودن دسترسی</Button>
          </ActionForm>
        </DrawerSection>
      </div>
    </ActionDrawer>
  );
}

function DrawerSection({
  children,
  description,
  icon: Icon,
  title,
}: {
  children: React.ReactNode;
  description: string;
  icon: typeof Shield;
  title: string;
}) {
  return (
    <section>
      <div className="mb-4 flex items-center gap-3">
        <span className="grid size-9 place-items-center rounded-xl bg-primary/10 text-primary"><Icon className="size-4" /></span>
        <div>
          <h3 className="text-sm font-semibold text-foreground">{title}</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
        </div>
      </div>
      {children}
    </section>
  );
}

function Field({
  defaultValue,
  label,
  name,
  type = "text",
}: {
  defaultValue?: string;
  label: string;
  name: string;
  type?: string;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={name}>{label}</Label>
      <Input className="h-10 rounded-xl border-border bg-muted/40 shadow-none" defaultValue={defaultValue} id={name} name={name} type={type} />
    </div>
  );
}
