/* eslint-disable @next/next/no-img-element */
import React, { type ReactNode } from "react";

import type { PublicMenuItem } from "@/lib/public-menu";
import type { PublicMenuCardStyle } from "@/lib/theme-options";
import { menuCopy } from "@/lib/guest-menu-copy";
import type { MenuLanguage } from "@/lib/menu-translations";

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
  item: Pick<PublicMenuItem, "name" | "description" | "imageUrl" | "isFeatured" | "translated">;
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

  return (
    <article
      className={`menu-item-card group flex min-w-0 scroll-mt-52 overflow-hidden border transition duration-200 motion-safe:hover:-translate-y-0.5 ${vertical ? "flex-col" : "flex-row"} ${compact ? "items-center" : ""}`}
      data-item-card-style={cardStyle}
      id={anchorId}
      tabIndex={anchorId ? -1 : undefined}
      style={{
        backgroundColor: appearance.surface,
        color: appearance.text,
        borderColor: appearance.border,
        borderRadius: appearance.radius,
        padding: compact ? appearance.spacing : undefined,
        gap: compact ? appearance.spacing : undefined,
        boxShadow: compact ? "none" : `0 8px 24px color-mix(in srgb, ${appearance.text} 5%, transparent)`,
      }}
    >
      {item.imageUrl ? (
        <div
          className={`relative shrink-0 overflow-hidden ${compact ? "size-16 sm:size-20" : vertical ? "aspect-[16/10] w-full" : "w-[30%] max-w-36 self-stretch"}`}
          style={{
            borderRadius: compact ? appearance.radius : undefined,
            minHeight: !compact && !vertical ? 160 : undefined,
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
        className={`flex min-w-0 flex-1 ${compact ? "flex-row flex-wrap items-center gap-x-5 gap-y-3" : "flex-col"}`}
        style={{ padding: compact ? undefined : appearance.spacing }}
      >
        <div className={`min-w-0 flex-1 ${compact ? "basis-40" : ""}`}>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="break-words font-bold" dir="auto" lang={item.translated?.name ? language : "fa"}>{item.name}</h3>
            {item.isFeatured ? (
              <span
                className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                style={{
                  backgroundColor: `color-mix(in srgb, ${appearance.accent} 11%, transparent)`,
                  color: appearance.accent,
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
              className={`mt-2 break-words text-xs leading-6 ${compact ? "line-clamp-1" : "line-clamp-2"}`}
              style={{ color: appearance.mutedText }}
            >
              {item.description}
            </p>
          ) : null}
          {details}
          {availability}
        </div>
        <div
          className={`flex max-w-full flex-wrap items-center gap-x-4 gap-y-3 ${compact ? "ms-auto justify-end" : "mt-auto justify-between pt-4"}`}
          style={vertical ? { borderTop: `1px solid ${appearance.border}`, marginTop: appearance.spacing } : undefined}
        >
          <span className="font-black" style={vertical ? { color: appearance.primary } : undefined}>{price}</span>
          {children}
        </div>
      </div>
    </article>
  );
}
