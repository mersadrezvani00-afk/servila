import { z } from "zod";
import { isHttpsLink, isRestaurantImage } from "./public-content-input";

export const publicPageGallerySize = 4;
export const publicPageLinks = {
  websiteUrl: "وب‌سایت",
  instagramUrl: "اینستاگرام",
  telegramUrl: "تلگرام",
  mapUrl: "لینک نقشه",
} as const;

export function publicRestaurantPagePath(slug: string) {
  return `/m/${encodeURIComponent(slug)}/about`;
}

const optionalLink = z.string().trim().max(500).refine(value => !value || isHttpsLink(value), "پیوند باید با https:// شروع شود.").transform(value => value || null);

const pageSchema = z.object({
  isPublished: z.boolean(),
  introduction: z.string().trim().max(1600, "متن معرفی حداکثر ۱۶۰۰ نویسه است."),
  services: z.array(z.string().max(80, "نام هر خدمت حداکثر ۸۰ نویسه است.")).max(8, "حداکثر هشت خدمت وارد کنید."),
  gallery: z.array(z.string()).max(publicPageGallerySize),
  websiteUrl: optionalLink,
  instagramUrl: optionalLink,
  telegramUrl: optionalLink,
  mapUrl: optionalLink,
});

export function readPublicRestaurantPage(form: FormData, restaurantId: string) {
  const read = (key: string) => form.get(key)?.toString() ?? "";
  const gallery = Array.from({ length: publicPageGallerySize }, (_, index) => read(`gallery-${index}`)).filter(Boolean);
  if (gallery.some(url => !isRestaurantImage(url, restaurantId))) {
    return { error: "عکس گالری باید توسط همین رستوران بارگذاری شده باشد." } as const;
  }
  const result = pageSchema.safeParse({
    introduction: read("introduction"),
    services: [...new Set(read("services").split(/\r?\n/).map(line => line.trim()).filter(Boolean))],
    gallery: [...new Set(gallery)],
    isPublished: read("isPublished") === "on",
    websiteUrl: read("websiteUrl"),
    instagramUrl: read("instagramUrl"),
    telegramUrl: read("telegramUrl"),
    mapUrl: read("mapUrl"),
  });
  return result.success ? { data: result.data } : { error: result.error.issues[0]?.message ?? "اطلاعات صفحه را بررسی کنید." };
}
