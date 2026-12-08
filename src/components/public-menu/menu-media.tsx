"use client";
/* eslint-disable @next/next/no-img-element */

import { useEffect, useId, useState } from "react";

import { menuCopy } from "@/lib/guest-menu-copy";
import type { ItemMedia } from "@/lib/menu-media";
import type { MenuLanguage } from "@/lib/menu-translations";

const actionClass = "inline-flex min-h-11 items-center rounded-md px-2 text-start text-sm font-semibold underline underline-offset-4 focus-visible:outline";

export function MenuVideo({ src, poster, label, language }: { src: string; poster?: string | null; label: string; language: MenuLanguage }) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const id = useId();
  return (
    <div className="space-y-1">
      <button type="button" aria-expanded={open} aria-controls={id} className={actionClass} onClick={() => { setOpen(value => !value); setFailed(false); }}>
        {open ? menuCopy(language, "بستن ویدیو") : label}
      </button>
      <div id={id} hidden={!open}>
        {open && (failed ? (
          <div>
            {poster ? <img src={poster} alt="" loading="lazy" className="aspect-video w-full rounded-lg object-cover" /> : null}
            <p role="status" className="px-2 py-2 text-sm">{menuCopy(language, "پخش ویدیو در دسترس نیست.")}</p>
          </div>
        ) : <video className="aspect-video w-full rounded-lg bg-black" aria-label={label} src={src} poster={poster ?? undefined} preload="none" controls playsInline onError={() => setFailed(true)} />)}
      </div>
    </div>
  );
}

export function ItemMediaPanel({ name, primary, gallery = [], media, language }: {
  name: string;
  primary: string | null;
  gallery?: string[];
  media?: ItemMedia;
  language: MenuLanguage;
}) {
  const [expanded, setExpanded] = useState(false);
  const [index, setIndex] = useState(0);
  const [ar, setAr] = useState<{ type: "ios" | "android"; href: string }>();
  const id = useId();
  const photos = [...new Set([primary, ...gallery].filter((url): url is string => !!url))];
  const visiblePhoto = photos[index] ?? photos[0];

  useEffect(() => {
    if (!expanded) return;
    if (media?.IOS_MODEL && document.createElement("a").relList.supports?.("ar")) {
      setAr({ type: "ios", href: media.IOS_MODEL });
    } else if (media?.ANDROID_MODEL && window.location.protocol === "https:" && /Android.*Chrome\//i.test(navigator.userAgent)) {
      const model = encodeURIComponent(new URL(media.ANDROID_MODEL, window.location.href).href);
      const fallback = encodeURIComponent(window.location.href);
      setAr({ type: "android", href: `intent://arvr.google.com/scene-viewer/1.0?file=${model}&mode=ar_preferred#Intent;scheme=https;package=com.google.android.googlequicksearchbox;action=android.intent.action.VIEW;S.browser_fallback_url=${fallback};end;` });
    } else {
      setAr(undefined);
    }
  }, [expanded, media?.IOS_MODEL, media?.ANDROID_MODEL]);

  if (!gallery.length && !media?.VIDEO && !media?.IOS_MODEL && !media?.ANDROID_MODEL) return null;
  const arLabel = menuCopy(language, "نمایش در فضای شما");
  return (
    <div className="mt-1">
      <button type="button" aria-expanded={expanded} aria-controls={id} className={actionClass} onClick={() => setExpanded(value => !value)}>{menuCopy(language, "عکس و ویدیو")}</button>
      <div id={id} hidden={!expanded} className="space-y-2 pb-2">
        {expanded ? (
          <>
            {visiblePhoto ? <img src={visiblePhoto} alt={name} loading="lazy" className="aspect-video w-full rounded-lg object-contain" /> : null}
            {photos.length > 1 ? <div role="group" aria-label={menuCopy(language, "گالری عکس")} className="flex flex-wrap gap-2">
              {photos.map((photo, position) => (
                <button type="button" key={photo} aria-label={`${menuCopy(language, "عکس")} ${position + 1}`} aria-pressed={visiblePhoto === photo} onClick={() => setIndex(position)} className="size-11 overflow-hidden rounded-md border opacity-70 aria-pressed:opacity-100 focus-visible:outline">
                  <img src={photo} alt="" loading="lazy" className="size-full object-cover" />
                </button>
              ))}
            </div> : null}
            {media?.VIDEO ? <MenuVideo key={media.VIDEO} src={media.VIDEO} poster={primary} label={menuCopy(language, "مشاهدهٔ ویدیو")} language={language} /> : null}
            {ar?.type === "android" ? <a className={actionClass} href={ar.href}>{arLabel}</a> : null}
            {ar?.type === "ios" ? <div className="flex items-center gap-2">
              <span>{arLabel}</span>
              <a rel="ar" href={ar.href} className="block size-11 overflow-hidden rounded-md border focus-visible:outline"><img src={primary ?? photos[0] ?? "/app-icons/icon-192.png"} alt={arLabel} className="size-full object-cover" /></a>
            </div> : null}
          </>
        ) : null}
      </div>
    </div>
  );
}
