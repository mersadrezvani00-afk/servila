import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRestaurantOwner } from "@/lib/tenant";
import { ownedAccountingBranches } from "@/lib/branch-accounting";
import { branchMenuDiff } from "@/lib/branch-menu";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { syncMenu } from "./actions";
import { AppError } from "@/lib/errors";
export default async function BranchMenu({
  params,
  searchParams,
}: {
  params: Promise<{ restaurantSlug: string }>;
  searchParams: Promise<{ target?: string }>;
}) {
  const { restaurantSlug: slug } = await params;
  const { restaurant, user, isSuperAdmin } = await requireRestaurantOwner(slug);
  if (isSuperAdmin) notFound();
  const branches = await ownedAccountingBranches(user.id);
  const base = branches.find((b) => b.id === restaurant.id);
  if (!base) notFound();
  const candidates = branches.filter((b) => b.id !== base.id && b.currency === base.currency);
  const { target } = await searchParams;
  const preview =
    target && candidates.some((b) => b.id === target)
      ? await branchMenuDiff(user.id, base.id, target).catch((e) => {
          if (e instanceof AppError) return null;
          throw e;
        })
      : null;
  return (
    <div dir="rtl" className="space-y-5">
      <Link href={"/dashboard/" + slug + "/menu"} className="text-sm underline">
        بازگشت به منو
      </Link>
      <h1 className="text-2xl font-bold">انتقال تغییرات منوی {base.name}</h1>
      <p className="text-sm leading-7">
        نام و قیمت پایهٔ اقلامی که در هر دو شعبه نشانی یکسان دارند قابل انتقال‌اند. برای حفظ قیمت یا نام محلی، آن گزینه
        را انتخاب نکنید. دسته، موجودی، اندازه و افزودنی‌ها در مقصد حفظ می‌شوند.
      </p>
      <div className="flex flex-wrap gap-2">
        {candidates.map((b) => (
          <Button asChild key={b.id} variant={target === b.id ? "default" : "outline"}>
            <Link href={"?target=" + b.id}>{b.name}</Link>
          </Button>
        ))}
        {!candidates.length && <p>شعبهٔ فعال دیگری با همین واحد پول پیدا نشد.</p>}
      </div>
      {target && !preview && <p>دسترسی مدیریت منو را در هر دو شعبه بررسی کنید.</p>}
      {preview &&
        (preview.rows.length ? (
          <ActionForm key={target} action={syncMenu} className="space-y-4 rounded-xl border p-4">
            <input type="hidden" name="restaurantSlug" value={slug} />
            <input type="hidden" name="target" value={target} />
            <h2 className="font-bold">
              پیش‌نمایش مقصد · {preview.to.name} · {base.currency}
            </h2>
            <div className="flex gap-4">
              <label>
                <input type="checkbox" name="names" /> نام
              </label>
              <label>
                <input type="checkbox" name="prices" /> قیمت پایه
              </label>
            </div>
            {preview.rows.map(({ item, local, version }) => (
              <label key={version} className="flex flex-wrap gap-3 border-t py-3">
                <input type="checkbox" name="versions" value={version} />
                <bdi>{item.slug}</bdi> · فعلی {local.name} ({local.priceInCents.toLocaleString("fa-IR")}) · مبدأ{" "}
                {item.name} ({item.priceInCents.toLocaleString("fa-IR")})
              </label>
            ))}
            <Button>اعمال انتخاب‌ها در {preview.to.name} (تا ۲۰۰ قلم)</Button>
          </ActionForm>
        ) : (
          <p>تفاوتی در اقلام مشترک پیدا نشد.</p>
        ))}
    </div>
  );
}
