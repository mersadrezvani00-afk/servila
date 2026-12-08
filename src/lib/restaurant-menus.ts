import { z } from "zod";
import { localClock, withinHours } from "./restaurant-operation-options";

export const namedMenuSlug = z.string().min(1).max(48).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "شناسهٔ لینک را با حروف انگلیسی، عدد یا خط تیره وارد کنید.");
export const namedMenuWeekdays = ["یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنجشنبه", "جمعه", "شنبه"] as const;

export function namedMenuPath(restaurantSlug: string, menuSlug: string) {
  return `/m/${encodeURIComponent(restaurantSlug)}/menus/${encodeURIComponent(menuSlug)}`;
}

const time = z.string().refine(value => !value || /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value), "ساعت را بررسی کنید.").transform(value => value || null);
const menuSchema = z.object({
  name: z.string().trim().min(1, "نام منو را وارد کنید.").max(80),
  slug: z.string().trim().toLowerCase().pipe(namedMenuSlug),
  categoryIds: z.array(z.string().cuid()).min(1, "دست‌کم یک دسته انتخاب کنید.").max(500),
  days: z.array(z.coerce.number().int().min(0).max(6)).max(7),
  opensAt: time,
  closesAt: time,
  isPublished: z.boolean(),
}).superRefine((value, ctx) => {
  if (Boolean(value.opensAt) !== Boolean(value.closesAt) || (value.opensAt && value.opensAt === value.closesAt)) {
    ctx.addIssue({ code: "custom", message: "ساعت شروع و پایان متفاوت را با هم وارد کنید." });
  }
});

export function readNamedMenu(form: FormData, existingSlug?: string) {
  const read = (key: string) => String(form.get(key) ?? "");
  const result = menuSchema.safeParse({ name: read("name"), slug: existingSlug ?? read("slug"),
    categoryIds: [...new Set(form.getAll("category"))], days: [...new Set(form.getAll("day"))],
    opensAt: read("opensAt"), closesAt: read("closesAt"), isPublished: read("isPublished") === "on" });
  return result.success ? { data: result.data } : { error: result.error.issues[0]?.message ?? "اطلاعات منو را بررسی کنید." };
}

export function namedMenuAvailable(menu: { days: number[]; opensAt: string | null; closesAt: string | null }, timeZone: string, now = new Date()) {
  const days = menu.days.length ? menu.days : namedMenuWeekdays.map((_, day) => day);
  if (menu.opensAt && menu.closesAt) return withinHours([{ days, start: menu.opensAt, end: menu.closesAt }], now, timeZone);
  return !menu.days.length || days.includes(localClock(now, timeZone).day);
}
