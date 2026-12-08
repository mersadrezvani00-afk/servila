/* eslint-disable @next/next/no-img-element */
import React, { type ReactNode } from "react";

import type { PublicMenuItem } from "@/lib/public-menu";
import type { PublicMenuCardStyle } from "@/lib/theme-options";
import { menuCopy } from "@/lib/guest-menu-copy";
import type { MenuLanguage } from "@/lib/menu-translations";
import { ItemMediaPanel } from "./menu-media";

export type MenuItemCardAppearance = {
  surface: string;
  text: string;
  mutedText: string;
  primary: string;
  accent: string;
  border: string;
  radius: string;
  spacing: number;
};

// Presentation only: cart controls and their existing handlers are supplied by the caller.
export function MenuItemCard({
  item,
  language = "fa",
  anchorId,
  cardStyle = "carded",
  appearance,
  price,
  availability,
  details,
  children,
}: {
  item: Pick<PublicMenuItem, "name" | "description" | "imageUrl" | "isFeatured" | "translated" | "galleryImageUrls" | "media">;
  language?: MenuLanguage;
  anchorId?: string;
  cardStyle?: PublicMenuCardStyle;
  appearance: MenuItemCardAppearance;
  price: ReactNode;
  availability?: ReactNode;
  details?: ReactNode;
  children?: ReactNode;
}) {
  const compact = cardStyle === "simple";
  const vertical = cardStyle === "image-first";
  const padding = Math.round(appearance.spacing * 0.65);

  return (
    <article
      className={`menu-item-card group flex min-w-0 scroll-mt-56 overflow-hidden border ${vertical ? "flex-col" : compact ? "flex-row items-center" : "flex-row items-start"}`}
      data-item-card-style={cardStyle}
      id={anchorId}
      tabIndex={anchorId ? -1 : undefined}
      style={{
        backgroundColor: appearance.surface,
        color: appearance.text,
        borderColor: appearance.border,
        borderRadius: appearance.radius,
        padding: vertical ? undefined : padding,
        gap: vertical ? undefined : padding,
      }}
    >
      {item.imageUrl ? (
        <div
          className={`relative shrink-0 self-center overflow-hidden ${vertical ? "aspect-[16/10] w-full" : compact ? "size-16 sm:size-[4.5rem]" : "size-[4.5rem] sm:size-20"}`}
          style={{
            borderRadius: vertical ? undefined : `min(${appearance.radius}, 0.625rem)`,
          }}
        >
          <img
            alt={item.name}
            className="absolute inset-0 h-full w-full object-cover transition duration-300 motion-safe:group-hover:scale-105"
            decoding="async"
            loading="lazy"
            src={item.imageUrl}
          />
        </div>
      ) : null}
      <div
        className={`flex min-w-0 flex-1 ${compact ? "flex-row flex-wrap items-center gap-x-4 gap-y-2" : "flex-col"}`}
        style={{ padding: vertical ? padding : undefined }}
      >
        <div className={`min-w-0 flex-1 ${compact ? "basis-40" : ""}`}>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="min-w-0 break-words text-sm leading-6 font-extrabold sm:text-[0.9375rem]" dir="auto" lang={item.translated?.name ? language : "fa"}>{item.name}</h3>
            {item.isFeatured ? (
              <span
                className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                style={{
                  backgroundColor: `color-mix(in srgb, ${appearance.accent} 11%, transparent)`,
                  color: `color-mix(in srgb, ${appearance.accent} 42%, ${appearance.text})`,
                }}
              >
                {menuCopy(language, "پیشنهاد ویژه")}
              </span>
            ) : null}
          </div>
          {item.description ? (
            <p
              dir="auto"
              lang={item.translated?.description ? language : "fa"}
              className={`break-words text-xs leading-5 ${compact ? "line-clamp-1" : "line-clamp-2"}`}
              style={{ color: appearance.mutedText }}
            >
              {item.description}
            </p>
          ) : null}
          {details}
          {availability}
          <ItemMediaPanel name={item.name} primary={item.imageUrl} gallery={item.galleryImageUrls} media={item.media} language={language} />
        </div>
        <div
          className={`flex max-w-full flex-wrap items-center gap-x-3 gap-y-1 ${compact ? "ms-auto justify-end" : "justify-between pt-1.5"}`}
          style={vertical ? { borderTop: `1px solid ${appearance.border}`, marginTop: padding } : undefined}
        >
          <span className="text-sm font-black" style={{ color: `color-mix(in srgb, ${appearance.primary} 42%, ${appearance.text})` }}>{price}</span>
          {children}
        </div>
      </div>
    </article>
  );
}
