"use client";

import { FolderPlus, Pencil, Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";

import { ConfirmSubmitButton } from "@/components/admin/confirm-submit-button";
import { ActionForm } from "@/components/ui/action-form";
import { ActionModal } from "@/components/ui/action-modal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatLocalizedNumber } from "@/lib/localization";
import type { ActionResult } from "@/lib/action-result";

type CategoryRecord = {
  _count: { menuItems: number };
  description: string | null;
  id: string;
  isActive: boolean;
  name: string;
  slug: string;
  sortOrder: number;
};

type CategoryAction = (formData: FormData) => Promise<ActionResult>;

function safeSlug(value: string) {
  const latin = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06ff]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(latin)) return latin;
  const hash = Array.from(value || "category").reduce(
    (result, character) =>
      ((result * 31 + (character.codePointAt(0) ?? 0)) >>> 0),
    2166136261,
  );
  return `category-${hash.toString(36)}`;
}

export function CategoryManagement({
  categories,
  deleteAction,
  locale,
  restaurantSlug,
  saveAction,
}: {
  categories: CategoryRecord[];
  deleteAction: CategoryAction;
  locale: string;
  restaurantSlug: string;
  saveAction: CategoryAction;
}) {
  const nextOrder = useMemo(
    () =>
      categories.length > 0
        ? Math.max(...categories.map(({ sortOrder }) => sortOrder)) + 1
        : 0,
    [categories],
  );
  const createTrigger = (
    <>
      <Plus className="size-4" />
      ایجاد دسته‌بندی
    </>
  );

  return (
    <div className="space-y-6">
      <div className="flex justify-end">
        <ActionModal
          description="نام دسته‌بندی و ترتیب نمایش آن را مشخص کنید."
          title="ایجاد دسته‌بندی"
          trigger={createTrigger}
          triggerVariant="default"
        >
          <CategoryEditor
            defaultOrder={nextOrder}
            restaurantSlug={restaurantSlug}
            saveAction={saveAction}
          />
        </ActionModal>
      </div>

      {categories.length === 0 ? (
        <EmptyState
          action={
            <ActionModal
              description="نام دسته‌بندی و ترتیب نمایش آن را مشخص کنید."
              title="ایجاد دسته‌بندی"
              trigger={createTrigger}
              triggerVariant="default"
            >
              <CategoryEditor
                defaultOrder={0}
                restaurantSlug={restaurantSlug}
                saveAction={saveAction}
              />
            </ActionModal>
          }
          description="هیچ دسته‌بندی‌ای وجود ندارد. اولین دسته را ایجاد کنید."
          icon={FolderPlus}
          title="دسته‌بندی منو خالی است"
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {categories.map((category) => (
            <Card key={category.id}>
              <CardContent className="space-y-5 p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="truncate font-semibold">{category.name}</h2>
                    <p className="mt-1 text-xs text-muted-foreground">
                      ترتیب نمایش:{" "}
                      {formatLocalizedNumber(category.sortOrder, { locale })}
                    </p>
                  </div>
                  <Badge variant={category.isActive ? "default" : "outline"}>
                    {category.isActive ? "فعال" : "مخفی"}
                  </Badge>
                </div>

                <div className="rounded-xl bg-muted/40 px-4 py-3 text-sm">
                  <span className="text-muted-foreground">تعداد آیتم‌ها:</span>{" "}
                  <span className="font-medium">
                    {formatLocalizedNumber(category._count.menuItems, {
                      locale,
                    })}
                  </span>
                </div>

                <div className="flex flex-wrap gap-2">
                  <ActionModal
                    description="نام، ترتیب نمایش و وضعیت دسته‌بندی را ویرایش کنید."
                    title={`ویرایش ${category.name}`}
                    trigger={
                      <>
                        <Pencil className="size-4" />
                        ویرایش
                      </>
                    }
                    triggerSize="sm"
                  >
                    <CategoryEditor
                      category={category}
                      defaultOrder={category.sortOrder}
                      restaurantSlug={restaurantSlug}
                      saveAction={saveAction}
                    />
                  </ActionModal>

                  <ActionForm action={deleteAction}>
                    <input
                      name="restaurantSlug"
                      type="hidden"
                      value={restaurantSlug}
                    />
                    <input
                      name="categoryId"
                      type="hidden"
                      value={category.id}
                    />
                    <ConfirmSubmitButton
                      confirmMessage={
                        category._count.menuItems > 0
                          ? `این دسته‌بندی ${formatLocalizedNumber(category._count.menuItems, { locale })} آیتم دارد. با حذف دسته‌بندی، آیتم‌های داخل آن نیز حذف می‌شوند.`
                          : "این دسته‌بندی حذف شود؟"
                      }
                      confirmTitle="حذف دسته‌بندی"
                      size="sm"
                      variant="destructive"
                    >
                      <Trash2 className="size-4" />
                      حذف
                    </ConfirmSubmitButton>
                  </ActionForm>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

function CategoryEditor({
  category,
  defaultOrder,
  restaurantSlug,
  saveAction,
}: {
  category?: CategoryRecord;
  defaultOrder: number;
  restaurantSlug: string;
  saveAction: CategoryAction;
}) {
  const [name, setName] = useState(category?.name ?? "");
  const slug = category?.slug ?? safeSlug(name || "category");

  return (
    <ActionForm action={saveAction} className="space-y-5">
      <input name="restaurantSlug" type="hidden" value={restaurantSlug} />
      <input name="categoryId" type="hidden" value={category?.id ?? ""} />
      <input name="slug" type="hidden" value={slug} />
      <input
        name="isActive"
        type="hidden"
        value={category ? (category.isActive ? "on" : "") : "on"}
      />

      <div className="space-y-2">
        <Label htmlFor={`category-name-${category?.id ?? "new"}`}>
          نام دسته‌بندی
        </Label>
        <Input
          autoFocus
          id={`category-name-${category?.id ?? "new"}`}
          maxLength={120}
          name="name"
          onChange={(event) => setName(event.target.value)}
          required
          value={name}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor={`category-order-${category?.id ?? "new"}`}>
          ترتیب نمایش
        </Label>
        <Input
          defaultValue={defaultOrder}
          id={`category-order-${category?.id ?? "new"}`}
          min={0}
          name="sortOrder"
          type="number"
        />
      </div>
      <input
        name="description"
        type="hidden"
        value={category?.description ?? ""}
      />
      <Button type="submit">
        {category ? "ذخیره تغییرات" : "ایجاد دسته‌بندی"}
      </Button>
    </ActionForm>
  );
}
