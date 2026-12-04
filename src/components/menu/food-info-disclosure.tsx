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
    <details className="mt-2 text-xs leading-6">
      <summary className="cursor-pointer font-semibold underline underline-offset-4">{copy("اطلاعات غذایی")}</summary>
      {content}
    </details>
  );
}
