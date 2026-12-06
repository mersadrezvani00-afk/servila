import { ChevronDown, Info } from "lucide-react";

import type { FoodInfo } from "@/lib/menu-food-info";
import { menuCopy } from "@/lib/guest-menu-copy";
import type { MenuLanguage } from "@/lib/menu-translations";

export function FoodInfoDisclosure({ info, mutedColor, language = "fa", expanded = false }: { info?: FoodInfo; mutedColor?: string; language?: MenuLanguage; expanded?: boolean }) {
  const copy = (text: string) => menuCopy(language, text);
  if (!info) return <p className="mt-2 text-xs leading-5" style={{ color: mutedColor }}>{copy("اطلاعات غذایی ثبت نشده")}</p>;
  const unavailable = copy("اطلاعات ثبت نشده");
  const declared = (values: string[]) => <bdi lang="fa">{values.join("، ")}</bdi>;
  const content = (
    <dl className="mt-1 space-y-1" style={{ color: mutedColor }}>
      <div><dt className="inline font-semibold">{copy("مواد تشکیل‌دهنده")} · </dt><dd className="inline">{info.ingredients.length ? declared(info.ingredients) : unavailable}</dd></div>
      <div><dt className="font-semibold">{copy("اطلاعات آلرژن به اعلام رستوران")}</dt><dd>
        {info.contains.length ? <p>{copy("وجود اعلام‌شده")} · {declared(info.contains)}</p> : null}
        {info.doesNotContain.length ? <p>{copy("نبود اعلام‌شده")} · {declared(info.doesNotContain)}</p> : null}
        {!info.contains.length && !info.doesNotContain.length ? unavailable : null}
      </dd></div>
      <div><dt className="inline font-semibold">{copy("برچسب غذایی")} · </dt><dd className="inline">{info.labels.length ? declared(info.labels) : unavailable}</dd></div>
    </dl>
  );
  return expanded ? (
    <div className="text-xs leading-6">
      <p className="font-bold">{copy("اطلاعات غذایی")}</p>
      {content}
    </div>
  ) : (
    <details className="group/food-info mt-2 text-xs leading-6">
      <summary
        className="inline-flex min-h-9 max-w-full cursor-pointer list-none items-center gap-1.5 rounded-full border px-2.5 py-1 font-semibold no-underline hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 [&::-webkit-details-marker]:hidden"
        style={{
          backgroundColor: "var(--menu-field, transparent)",
          borderColor: "var(--menu-border, var(--border))",
          color: "var(--menu-price, currentColor)",
        }}
      >
        <Info aria-hidden="true" className="size-3.5 shrink-0" />
        {copy("اطلاعات غذایی")}
        <ChevronDown aria-hidden="true" className="size-3 shrink-0 group-open/food-info:rotate-180" />
      </summary>
      {content}
    </details>
  );
}
