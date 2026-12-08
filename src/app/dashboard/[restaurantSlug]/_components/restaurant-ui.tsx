import type { ReactNode } from "react";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { Save, Trash2, Utensils } from "lucide-react";

import { ActionModal } from "@/components/ui/action-modal";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { CurrencySelect } from "@/components/ui/currency-select";
import { ImageUploadField } from "@/components/ui/image-upload-field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ModifierGroupsEditor } from "@/components/menu/modifier-groups-editor";
import { FoodInfoEditor } from "@/components/menu/food-info-editor";
import { EmptyState as SharedEmptyState } from "@/components/ui/empty-state";
import type { PublicFontOption } from "@/lib/font-registry";
import type { ActionResult } from "@/lib/action-result";
import { formatLocalizedNumber, formatMoneyFromMinorUnits } from "@/lib/localization";
import { servilaMenuColors } from "@/lib/theme-options";
import { deleteMenuItem, saveMenuItem } from "../actions";
import { ThemeDesignerFields } from "./theme-designer-fields";

export type ServerAction = (formData: FormData) => Promise<ActionResult>;

export type CategoryOption = {
  id: string;
  name: string;
  slug: string;
};

export type CategoryRecord = CategoryOption & {
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  _count: { menuItems: number };
};

export type MenuItemRecord = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  imageUrl: string | null;
  priceInCents: number;
  sortOrder: number;
  isAvailable: boolean;
  isFeatured: boolean;
  categoryId: string;
  modifierGroups?: unknown;
  foodInfo?: unknown;
  preparationMinutes?: number | null;
};

export type RestaurantProfileRecord = {
  slug: string;
  name: string;
  phone: string | null;
  timezone: string;
  currency: string;
  locale: string;
  description: string | null;
  address: string | null;
  logoUrl: string | null;
  coverUrl: string | null;
};

export type RestaurantThemeRecord = {
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  backgroundColor: string;
  textColor: string;
  fontFamily: string;
  borderRadius: string;
  customCss: string | null;
} | null;

export function SectionHeading({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-5 border-b pb-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-1.5 max-w-3xl text-sm leading-6 text-muted-foreground">{description}</p>
      </div>
      {action}
    </div>
  );
}

export function Stat({ icon: Icon, label, value }: { icon: LucideIcon; label: string; value: number | string }) {
  return (
    <Card>
      <CardContent className="flex items-center gap-4 p-5">
        <span className="grid size-10 place-items-center rounded-lg bg-primary/10 text-primary">
          <Icon className="size-4" />
        </span>
        <div>
          <p className="text-2xl font-semibold">{typeof value === "number" ? formatLocalizedNumber(value) : value}</p>
          <p className="text-sm text-muted-foreground">{label}</p>
        </div>
      </CardContent>
    </Card>
  );
}

export function OverviewCard({ title, value, description }: { title: string; value: string | number; description: string }) {
  return (
    <Card>
      <CardContent className="p-5">
        <p className="text-2xl font-semibold">{typeof value === "number" ? formatLocalizedNumber(value) : value}</p>
        <h3 className="mt-2 font-medium">{title}</h3>
        <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      </CardContent>
    </Card>
  );
}

export function EmptyState({ title, description }: { title: string; description: string }) {
  return <SharedEmptyState description={description} title={title} />;
}

export function RestaurantProfileForm({
  restaurant,
  onSubmitAction,
  returnTo,
}: {
  restaurant: RestaurantProfileRecord;
  onSubmitAction: ServerAction;
  returnTo?: string;
}) {
  return (
    <ActionForm action={onSubmitAction} className="space-y-6">
      <input type="hidden" name="restaurantSlug" value={restaurant.slug} />
      <input type="hidden" name="returnTo" value={returnTo ?? `/dashboard/${restaurant.slug}/settings`} />
      <FormSection title="اطلاعات اصلی">
        <Field label="نام" name="name" defaultValue={restaurant.name} />
        <Field label="اسلاگ" name="slug" defaultValue={restaurant.slug} />
        <Field label="تلفن" name="phone" defaultValue={restaurant.phone ?? ""} />
        <CurrencySelect defaultValue={restaurant.currency} id="restaurant-currency" />
      </FormSection>
      <FormSection title="منطقه و توضیحات">
        <Field label="منطقه زمانی" name="timezone" defaultValue={restaurant.timezone} />
        <Field label="زبان/منطقه" name="locale" defaultValue={restaurant.locale} />
        <TextareaField label="توضیحات" name="description" defaultValue={restaurant.description ?? ""} />
        <TextareaField label="آدرس" name="address" defaultValue={restaurant.address ?? ""} />
      </FormSection>
      <FormSection title="تصاویر برند">
        <ImageUploadField label="لوگو" name="logoUrl" defaultValue={restaurant.logoUrl} restaurantSlug={restaurant.slug} />
        <ImageUploadField label="تصویر کاور" name="coverUrl" defaultValue={restaurant.coverUrl} restaurantSlug={restaurant.slug} />
      </FormSection>
      <Button type="submit">
        <Save className="size-4" /> ذخیره پروفایل
      </Button>
    </ActionForm>
  );
}

export function ThemeForm({
  restaurantSlug,
  theme,
  fonts,
  onSubmitAction,
  returnTo,
}: {
  restaurantSlug: string;
  theme: RestaurantThemeRecord;
  fonts: PublicFontOption[];
  onSubmitAction: ServerAction;
  returnTo?: string;
}) {
  return (
    <ActionForm action={onSubmitAction} className="space-y-6">
      <input type="hidden" name="restaurantSlug" value={restaurantSlug} />
      <input type="hidden" name="returnTo" value={returnTo ?? `/dashboard/${restaurantSlug}/settings`} />
      <ThemeDesignerFields fonts={fonts} theme={theme} />
      <fieldset aria-hidden="true" className="hidden" disabled>
      <FormSection title="رنگ‌ها">
        <Field label="رنگ اصلی" name="primaryColor" type="color" defaultValue={theme?.primaryColor ?? servilaMenuColors.primaryColor} />
        <Field label="رنگ ثانویه" name="secondaryColor" type="color" defaultValue={theme?.secondaryColor ?? servilaMenuColors.secondaryColor} />
        <Field label="رنگ تأکیدی" name="accentColor" type="color" defaultValue={theme?.accentColor ?? servilaMenuColors.accentColor} />
        <Field label="رنگ پس‌زمینه" name="backgroundColor" type="color" defaultValue={theme?.backgroundColor ?? servilaMenuColors.backgroundColor} />
        <Field label="رنگ متن" name="textColor" type="color" defaultValue={theme?.textColor ?? servilaMenuColors.textColor} />
      </FormSection>
      <FormSection title="ظاهر">
        <Field label="فونت" name="fontFamily" defaultValue={theme?.fontFamily ?? "Inter"} />
        <Field label="گردی گوشه‌ها" name="borderRadius" defaultValue={theme?.borderRadius ?? "0.75rem"} />
        <TextareaField label="CSS سفارشی" name="customCss" defaultValue={theme?.customCss ?? ""} />
      </FormSection>
      </fieldset>
      <Button type="submit">
        <Save className="size-4" /> ذخیره قالب
      </Button>
    </ActionForm>
  );
}

export function CategoryForm({
  restaurantSlug,
  category,
  onSubmitAction,
  onDeleteAction,
}: {
  restaurantSlug: string;
  category?: Omit<CategoryRecord, "_count">;
  onSubmitAction: ServerAction;
  onDeleteAction?: ServerAction;
}) {
  return (
    <div className="space-y-5">
      <ActionForm action={onSubmitAction} className="space-y-5">
        <input type="hidden" name="restaurantSlug" value={restaurantSlug} />
        <input type="hidden" name="categoryId" value={category?.id ?? ""} />
        <FormSection title="اطلاعات دسته">
          <Field label="نام" name="name" defaultValue={category?.name} />
          <Field label="اسلاگ" name="slug" defaultValue={category?.slug} />
          <Field label="ترتیب نمایش" name="sortOrder" type="number" defaultValue={category ? String(category.sortOrder) : "0"} />
          <CheckboxField label="فعال" name="isActive" defaultChecked={category?.isActive ?? true} />
          <TextareaField label="توضیحات" name="description" defaultValue={category?.description ?? ""} />
        </FormSection>
        <Button type="submit">
          <Save className="size-4" /> {category ? "ذخیره دسته" : "ایجاد دسته"}
        </Button>
      </ActionForm>

      {category && onDeleteAction ? (
        <ActionForm action={onDeleteAction} className="border-t pt-4">
          <input type="hidden" name="restaurantSlug" value={restaurantSlug} />
          <input type="hidden" name="categoryId" value={category.id} />
          <Button type="submit" variant="ghost">
            <Trash2 className="size-4" /> حذف دسته
          </Button>
        </ActionForm>
      ) : null}
    </div>
  );
}

export function MenuItemRow({
  categories,
  item,
  restaurantSlug,
  locale,
  currency,
}: {
  categories: CategoryOption[];
  item: MenuItemRecord;
  restaurantSlug: string;
  locale: string;
  currency: string;
}) {
  return (
    <div className="flex flex-col gap-4 p-5 md:flex-row md:items-center md:justify-between">
      <div className="flex min-w-0 items-center gap-4">
        <div className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-xl border bg-muted/30">
          {item.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img alt={item.name} className="h-full w-full object-cover" src={item.imageUrl} />
          ) : (
            <Utensils className="size-5 text-muted-foreground" />
          )}
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-medium">{item.name}</p>
            {item.isFeatured ? <Badge variant="secondary">ویژه</Badge> : null}
            <Badge variant={item.isAvailable ? "default" : "outline"}>{item.isAvailable ? "موجود" : "ناموجود"}</Badge>
          </div>
          <p className="mt-1 truncate text-sm text-muted-foreground">
            {formatMoneyFromMinorUnits(item.priceInCents, { currency, locale })} · /{item.slug}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <ActionModal title={`ویرایش ${item.name}`} description="اطلاعات آیتم در چند بخش کوتاه گروه‌بندی شده است." size="xl" trigger="مدیریت آیتم">
          <MenuItemForm
            categories={categories}
            item={item}
            restaurantSlug={restaurantSlug}
            onDeleteAction={deleteMenuItem}
            onSubmitAction={saveMenuItem}
          />
        </ActionModal>
        <Button asChild variant="outline"><Link href={`/dashboard/${restaurantSlug}/menu/media?item=${encodeURIComponent(item.id)}`} aria-label={`عکس و ویدیوی ${item.name}`}>عکس و ویدیو</Link></Button>
      </div>
    </div>
  );
}

export function MenuItemForm({
  categories,
  restaurantSlug,
  item,
  onSubmitAction,
  onDeleteAction,
}: {
  categories: CategoryOption[];
  restaurantSlug: string;
  item?: MenuItemRecord;
  onSubmitAction: ServerAction;
  onDeleteAction?: ServerAction;
}) {
  return (
    <div className="space-y-5">
      <ActionForm action={onSubmitAction} className="space-y-6">
        <input type="hidden" name="restaurantSlug" value={restaurantSlug} />
        <input type="hidden" name="menuItemId" value={item?.id ?? ""} />
        <FormSection title="۱. اطلاعات اصلی">
          <Field label="نام" name="name" defaultValue={item?.name} />
          <Field label="اسلاگ" name="slug" defaultValue={item?.slug} />
          <div className="space-y-2">
            <Label htmlFor={`item-category-${item?.id ?? "new"}`}>دسته</Label>
            <select
              className="h-9 w-full rounded-md border bg-background px-3 text-sm"
              defaultValue={item?.categoryId ?? categories[0]?.id ?? ""}
              id={`item-category-${item?.id ?? "new"}`}
              name="categoryId"
            >
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.slug === "uncategorized"
                    ? "بدون دسته‌بندی"
                    : category.name}
                </option>
              ))}
            </select>
          </div>
          <TextareaField label="توضیحات" name="description" defaultValue={item?.description ?? ""} />
        </FormSection>

        <FormSection title="۲. قیمت و وضعیت">
          <Field label="مبلغ" name="priceInCents" type="number" defaultValue={item ? String(item.priceInCents) : "0"} />
          <Field label="زمان تقریبی آماده‌سازی (دقیقه)" name="preparationMinutes" type="number" defaultValue={item?.preparationMinutes?.toString() ?? ""} />
          <Field label="ترتیب نمایش" name="sortOrder" type="number" defaultValue={item ? String(item.sortOrder) : "0"} />
          <CheckboxField label="موجود" name="isAvailable" defaultChecked={item?.isAvailable ?? true} />
          <CheckboxField label="ویژه" name="isFeatured" defaultChecked={item?.isFeatured ?? false} />
        </FormSection>

        <FormSection title="۳. تصویر">
          <ImageUploadField
            label="تصویر آیتم"
            name="imageUrl"
            defaultValue={item?.imageUrl}
            previewAlt={item?.name ?? "تصویر آیتم منو"}
            restaurantSlug={restaurantSlug}
          />
        </FormSection>

        <ModifierGroupsEditor value={item?.modifierGroups} />

        <FormSection title="اطلاعات غذایی آیتم">
          <div className="md:col-span-2"><FoodInfoEditor name="foodInfo" value={item?.foodInfo} /></div>
        </FormSection>

        <Button type="submit">
          <Save className="size-4" /> {item ? "ذخیره آیتم" : "ایجاد آیتم"}
        </Button>
      </ActionForm>

      {item && onDeleteAction ? (
        <ActionForm action={onDeleteAction} className="border-t pt-4">
          <input type="hidden" name="restaurantSlug" value={restaurantSlug} />
          <input type="hidden" name="menuItemId" value={item.id} />
          <Button type="submit" variant="ghost">
            <Trash2 className="size-4" /> حذف آیتم
          </Button>
        </ActionForm>
      ) : null}
    </div>
  );
}

export function PreviewImage({ label, src }: { label: string; src: string | null }) {
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">{label}</p>
      <div className="overflow-hidden rounded-lg border bg-muted/20">
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img alt={label} className="aspect-video w-full object-cover" src={src} />
        ) : (
          <div className="grid aspect-video place-items-center text-sm text-muted-foreground">
            تصویر {label} تنظیم نشده است
          </div>
        )}
      </div>
    </div>
  );
}

export function countImages(restaurant: {
  logoUrl: string | null;
  coverUrl: string | null;
  categories: Array<{ menuItems: Array<{ imageUrl: string | null }> }>;
}) {
  return [
    restaurant.logoUrl,
    restaurant.coverUrl,
    ...restaurant.categories.flatMap((category) => category.menuItems.map((item) => item.imageUrl)),
  ].filter(Boolean).length;
}

function FormSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-4 rounded-2xl border bg-muted/10 p-4">
      <h3 className="text-sm font-semibold text-muted-foreground">{title}</h3>
      <div className="grid gap-4 md:grid-cols-2">{children}</div>
    </div>
  );
}

function Field({
  label,
  name,
  defaultValue,
  type = "text",
}: {
  label: string;
  name: string;
  defaultValue?: string;
  type?: "text" | "number" | "color";
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={name}>{label}</Label>
      <Input defaultValue={defaultValue} id={name} name={name} type={type} />
    </div>
  );
}

function TextareaField({ label, name, defaultValue }: { label: string; name: string; defaultValue?: string }) {
  return (
    <div className="space-y-2 md:col-span-2">
      <Label htmlFor={name}>{label}</Label>
      <textarea
        className="min-h-24 w-full rounded-md border bg-background px-3 py-2 text-sm"
        defaultValue={defaultValue}
        id={name}
        name={name}
      />
    </div>
  );
}

function CheckboxField({
  label,
  name,
  defaultChecked,
}: {
  label: string;
  name: string;
  defaultChecked: boolean;
}) {
  return (
    <label className="flex items-center gap-2 self-end text-sm">
      <input defaultChecked={defaultChecked} name={name} type="checkbox" />
      {label}
    </label>
  );
}
