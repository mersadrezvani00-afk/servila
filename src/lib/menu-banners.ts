import { z } from "zod";

import { parseISODate } from "./persian-date";
import { isHttpsLink, isRestaurantImage } from "./public-content-input";

export const maxMenuBanners = 6;

const optionalDate = z.string().refine(value => !value || Boolean(parseISODate(value)), "تاریخ را بررسی کنید.").transform(value => value || null);
const bannerSchema = z.object({
  title: z.string().trim().min(1, "عنوان بنر را وارد کنید.").max(80),
  imageUrl: z.string().max(200).transform(value => value || null),
  categoryId: z.string().max(64).transform(value => value || null),
  destinationUrl: z.string().trim().max(500).refine(value => !value || isHttpsLink(value), "پیوند مقصد باید با https:// شروع شود.").transform(value => value || null),
  startDate: optionalDate,
  endDate: optionalDate,
  sortOrder: z.coerce.number().int().min(0).max(999),
  isActive: z.boolean(),
}).superRefine((value, ctx) => {
  if (value.categoryId && value.destinationUrl) ctx.addIssue({ code: "custom", message: "یک دسته یا یک پیوند مقصد انتخاب کنید." });
  if (value.startDate && value.endDate && value.endDate < value.startDate) ctx.addIssue({ code: "custom", message: "تاریخ پایان باید در روز شروع یا بعد از آن باشد." });
});

export function readMenuBanner(form: FormData, restaurantId: string) {
  const read = (key: string) => form.get(key)?.toString() ?? "";
  const imageUrl = read("imageUrl");
  if (imageUrl && !isRestaurantImage(imageUrl, restaurantId)) return { error: "عکس بنر باید توسط همین رستوران بارگذاری شده باشد." } as const;
  const result = bannerSchema.safeParse({
    title: read("title"), imageUrl, categoryId: read("categoryId"), destinationUrl: read("destinationUrl"),
    startDate: read("startDate"), endDate: read("endDate"), sortOrder: read("sortOrder"), isActive: read("isActive") === "on",
  });
  return result.success ? { data: result.data } : { error: result.error.issues[0]?.message ?? "اطلاعات بنر را بررسی کنید." };
}
