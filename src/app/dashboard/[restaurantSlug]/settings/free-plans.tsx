import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { activateFreePlan, PlanChoiceError, selectedForPlan } from "@/lib/free-plan";
import { prisma } from "@/lib/prisma";
import { planEntitlementWhere } from "@/lib/subscriptions";
import { requireRestaurantOwner } from "@/lib/tenant";

async function choosePlan(slug: string, planId: string, form: FormData) {
  "use server";
  const { restaurant, user } = await requireRestaurantOwner(slug);
  if (!form.has("confirmed")) return { success: false, message: "تغییر پلن را تأیید کنید." };
  try {
    await activateFreePlan({
      restaurantId: restaurant.id,
      actorUserId: user.id,
      planId,
      itemIds: form.getAll("items").map(String),
      tableIds: form.getAll("tables").map(String),
    });
    return { success: true, message: "پلن رایگان فعال شد. اطلاعات منو و میزها محفوظ است." };
  } catch (error) {
    if (error instanceof PlanChoiceError) return { success: false, message: error.message };
    throw error;
  }
}

export async function FreePlans({ slug, restaurantId }: { slug: string; restaurantId: string }) {
  const plans = await prisma.subscriptionPlan.findMany({
    where: { isActive: true, publiclyListed: true, priceInCents: 0 },
  });
  if (!plans.length) return null;
  const [items, tables, active] = await Promise.all([
    prisma.menuItem.findMany({
      where: { restaurantId },
      select: { id: true, name: true },
      orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
    }),
    prisma.table.findMany({ where: { restaurantId }, select: { id: true, name: true }, orderBy: { code: "asc" } }),
    prisma.subscription.findFirst({
      where: { restaurantId, ...planEntitlementWhere() },
      orderBy: { createdAt: "desc" },
      include: { plan: true },
    }),
  ]);
  if (active?.status === "ACTIVE" && active.plan.priceInCents > 0)
    return <p>امکان انتخاب پلن رایگان پس از پایان اشتراک پرداخت‌شده فراهم است.</p>;
  return (
    <div className="space-y-3" id="free-plans">
      {plans.map((plan) => (
        <details key={plan.id} className="rounded-xl border p-4">
          <summary className="cursor-pointer font-semibold">
            {plan.name} · {active?.planId === plan.id ? "تنظیم نمایش" : "فعال‌سازی رایگان بدون درگاه"}
          </summary>
          <ActionForm action={choosePlan.bind(null, slug, plan.id)} className="mt-4 space-y-4">
            <p>
              با تأیید، دورهٔ آزمایشی فعلی پایان می‌یابد. آیتم‌ها و میزهای خارج از انتخاب شما حذف نمی‌شوند و با ارتقا
              دوباره در دسترس هستند.
            </p>
            {(
              [
                ["items", items, plan.maxMenuItems, "آیتم"],
                ["tables", tables, plan.maxTables, "میز"],
              ] as const
            ).map(([key, rows, max, label]) => {
              if (max === null || rows.length <= max) return null;
              const chosen = new Set(
                selectedForPlan(rows, active?.planId === plan.id ? active.selection : null, key, max).map(
                  (row) => row.id,
                ),
              );
              return (
                <fieldset key={key}>
                  <legend>
                    حداکثر {max} {label} برای نمایش انتخاب کنید
                  </legend>
                  <div className="grid max-h-64 overflow-auto sm:grid-cols-2">
                    {rows.map((row) => (
                      <label className="flex min-h-11 items-center gap-2" key={row.id}>
                        <input type="checkbox" defaultChecked={chosen.has(row.id)} name={key} value={row.id} />
                        {row.name}
                      </label>
                    ))}
                  </div>
                </fieldset>
              );
            })}
            <label className="flex items-center gap-2">
              <input type="checkbox" required name="confirmed" />
              تغییر به این پلن و محدودیت‌های آن را تأیید می‌کنم.
            </label>
            <Button type="submit">ذخیره و فعال‌سازی رایگان</Button>
          </ActionForm>
        </details>
      ))}
    </div>
  );
}
