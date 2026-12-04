"use client";

import { Building2, Eye, Pencil, Trash2 } from "lucide-react";

import { deleteRestaurant } from "@/app/admin/actions";
import { openRestaurantWorkspace } from "@/app/admin/restaurants/workspace-actions";
import { ActionMenu, ActionMenuLink, ActionMenuSection, ActionMenuSubmit } from "@/components/admin/action-menu";
import { ConfirmSubmitButton } from "@/components/admin/confirm-submit-button";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { formatDisplayLabel, formatLocalizedNumber } from "@/lib/localization";

export type RestaurantDirectoryItem = {
  id: string;
  name: string;
  slug: string;
  status: "ACTIVE" | "SUSPENDED" | "ARCHIVED";
  createdAt: string;
  ownerSummary: string;
  ownerEmails: string[];
  planName: string;
  planStatus: string;
  categoriesCount: number;
  menuItemsCount: number;
  tablesCount: number;
  usersCount: number;
  ordersCount: number;
  revenueInCents: number;
  warnings: string[];
};

export function RestaurantDirectoryTable({
  restaurants,
  total,
  page,
  pageCount,
}: {
  restaurants: RestaurantDirectoryItem[];
  total: number;
  page: number;
  pageCount: number;
}) {
  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-foreground">{formatLocalizedNumber(total)} رستوران</p>
          <p className="mt-1 text-xs text-muted-foreground">
            صفحه {formatLocalizedNumber(page)} از {formatLocalizedNumber(pageCount)}
          </p>
        </div>
      </div>

      {restaurants.length ? (
        <div className="grid gap-3">
          {restaurants.map((restaurant) => (
            <article
              className="group flex items-center gap-4 rounded-xl border border-border bg-card p-4 shadow-sm transition-all duration-200 hover:border-primary/20 hover:shadow-md"
              key={restaurant.id}
            >
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-muted text-primary transition-colors group-hover:bg-primary/10">
                <Building2 className="size-4" />
              </span>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="truncate text-sm font-semibold text-foreground">{restaurant.name}</h3>
                  <Badge
                    className={
                      restaurant.status === "ACTIVE"
                        ? "border-primary/20 bg-primary/10 text-primary"
                        : "border-border bg-muted text-muted-foreground"
                    }
                    variant="outline"
                  >
                    {formatDisplayLabel(restaurant.status)}
                  </Badge>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span>{restaurant.planName}</span>
                  <span className="size-1 rounded-full bg-muted-foreground/40" />
                  <span dir="ltr">/{restaurant.slug}</span>
                </div>
              </div>

              <ActionMenu label={`عملیات ${restaurant.name}`}>
                <ActionMenuSection>
                  <ActionMenuLink href={`/admin/restaurants/${restaurant.id}`}>
                    <Eye className="ml-2 inline size-4" />
                    مشاهده جزئیات
                  </ActionMenuLink>
                  <ActionMenuLink href={`/admin/restaurants/${restaurant.id}#profile`}>
                    <Pencil className="ml-2 inline size-4" />
                    ویرایش
                  </ActionMenuLink>
                  {restaurant.status === "ACTIVE" ? (
                    <ActionMenuSubmit action={openRestaurantWorkspace.bind(null, restaurant.id, { page: "overview" })}>
                      <Building2 aria-hidden="true" className="ml-2 size-4" />
                      ورود به فضای کاری
                    </ActionMenuSubmit>
                  ) : null}
                </ActionMenuSection>
                <div className="my-2 h-px bg-border" />
                <ActionForm action={deleteRestaurant}>
                  <input name="id" type="hidden" value={restaurant.id} />
                  <input name="returnTo" type="hidden" value="/admin/restaurants" />
                  <ConfirmSubmitButton
                    className="w-full justify-start text-destructive hover:bg-destructive-muted hover:text-destructive"
                    confirmMessage={`رستوران ${restaurant.name} حذف شود؟ این عملیات قابل بازگشت نیست.`}
                    confirmTitle="حذف رستوران"
                    size="sm"
                    variant="ghost"
                  >
                    <Trash2 className="size-4" />
                    حذف
                  </ConfirmSubmitButton>
                </ActionForm>
              </ActionMenu>
            </article>
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-border bg-muted/40 px-6 py-14 text-center">
          <span className="mx-auto grid size-12 place-items-center rounded-xl bg-primary/10 text-primary">
            <Building2 className="size-5" />
          </span>
          <h3 className="mt-4 font-semibold text-foreground">رستورانی پیدا نشد</h3>
          <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-muted-foreground">
            فیلترها را تغییر دهید یا از پنل کنار صفحه یک رستوران جدید ایجاد کنید.
          </p>
        </div>
      )}
    </div>
  );
}
