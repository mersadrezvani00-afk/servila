"use client";
/* eslint-disable @next/next/no-img-element */

import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from "react";
import { Check, Loader2, RefreshCw, X } from "lucide-react";
import { FoodInfoDisclosure } from "@/components/menu/food-info-disclosure";
import type { FoodInfo } from "@/lib/menu-food-info";
import { menuCopy } from "@/lib/guest-menu-copy";
import { menuLanguages, type MenuLanguage, type MenuTranslationTexts } from "@/lib/menu-translations";
import { makeModifierCartLine, readModifierGroups, resolveModifiers, type ModifierCartLine, type ModifierSelection } from "@/lib/menu-modifiers";

type Item = Parameters<typeof makeModifierCartLine>[0] & { foodInfo?: FoodInfo; translated?: MenuTranslationTexts };
type Appearance = { surface: string; text: string; mutedText: string; border: string; primary: string; primaryText: string; radius: string; fontFamily?: string };
const defaultAppearance: Appearance = {
  surface: "var(--card)", text: "var(--card-foreground)", mutedText: "var(--muted-foreground)",
  border: "var(--border)", primary: "var(--primary)", primaryText: "var(--primary-foreground)", radius: "var(--radius)",
};
const noStockRestrictions: string[] = [];

// The same native modal, rules, selection IDs and pricing are used in menu and POS.
// Native dialog supplies focus containment, Escape and top-layer placement.
export function ItemModifierDialog({ item, initialSelections = [], stockUnavailableOptionIds = noStockRestrictions, unavailableMessage, onRefresh, refreshing = false, showFoodInfo = false, menuImageUrl, language = "fa", formatMoney, onClose, onConfirm, confirmLabel, appearance = defaultAppearance }: {
  item: Item;
  initialSelections?: ModifierSelection[];
  stockUnavailableOptionIds?: string[];
  unavailableMessage?: string;
  onRefresh?: () => void;
  refreshing?: boolean;
  showFoodInfo?: boolean;
  menuImageUrl?: string | null;
  language?: MenuLanguage;
  formatMoney: (amount: number) => string;
  onClose: () => void;
  onConfirm?: (line: ModifierCartLine) => void;
  confirmLabel?: string;
  appearance?: Appearance;
}) {
  const id = useId();
  const copy = (text: string) => menuCopy(language, text);
  const { direction, locale } = menuLanguages[language];
  const dialog = useRef<HTMLDialogElement>(null);
  const [selections, setSelections] = useState(initialSelections);
  const groups = useMemo(() => readModifierGroups(item.modifierGroups), [item.modifierGroups]);
  const stockUnavailable = useMemo(() => new Set(stockUnavailableOptionIds), [stockUnavailableOptionIds]);
  const availableSelectionKeys = useMemo(() => new Set(groups.flatMap(group => group.options
    .filter(option => option.isAvailable && !stockUnavailable.has(option.id))
    .map(option => `${group.id}:${option.id}`))), [groups, stockUnavailable]);
  const validSelections = selections.filter(entry => availableSelectionKeys.has(`${entry.groupId}:${entry.optionId}`));
  useEffect(() => {
    setSelections(current => {
      const valid = current.filter(entry => availableSelectionKeys.has(`${entry.groupId}:${entry.optionId}`));
      return valid.length === current.length ? current : valid;
    });
  }, [availableSelectionKeys]);
  let error = "";
  try { resolveModifiers(item.priceInCents, groups, validSelections); }
  catch (cause) { error = language === "fa" && cause instanceof Error ? cause.message : copy("انتخاب‌ها را کامل کنید."); }
  const extras = groups.flatMap((group) => group.options.filter((option) => validSelections.some((entry) => entry.groupId === group.id && entry.optionId === option.id))).reduce((sum, option) => sum + option.priceInCents, 0);
  useEffect(() => {
    const element = dialog.current;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    element?.showModal();
    document.body.style.overflow = "hidden";
    return () => { element?.close(); document.body.style.overflow = previousOverflow; if (previousFocus?.isConnected) previousFocus.focus(); };
  }, []);
  function choose(groupId: string, optionId: string, single: boolean) {
    setSelections((current) => {
      if (single) return [...current.filter((entry) => entry.groupId !== groupId), ...(optionId ? [{ groupId, optionId }] : [])];
      const exists = current.some((entry) => entry.groupId === groupId && entry.optionId === optionId);
      return exists ? current.filter((entry) => entry.groupId !== groupId || entry.optionId !== optionId) : [...current, { groupId, optionId }];
    });
  }
  const style = { backgroundColor: appearance.surface, color: appearance.text, borderColor: appearance.border, borderRadius: appearance.radius, fontFamily: appearance.fontFamily };
  return (
    <dialog ref={dialog} aria-labelledby={`${id}-title`} aria-describedby={`${id}-hint`} className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-hidden border p-0 shadow-2xl backdrop:bg-black/50" dir={direction} lang={language} style={style} onKeyDown={(event) => { if (event.key === "Escape") event.stopPropagation(); }} onCancel={(event) => { event.preventDefault(); onClose(); }} onClick={(event) => { if (event.target === event.currentTarget) { const rect = event.currentTarget.getBoundingClientRect(); if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose(); } }}>
      <div className="flex max-h-[90dvh] flex-col">
        <header className="flex shrink-0 items-start justify-between gap-3 border-b p-5" style={{ borderColor: appearance.border }}>
          <div className="min-w-0"><h2 className="break-words text-lg font-bold" id={`${id}-title`} dir="auto" lang={item.translated?.name ? language : "fa"}>{item.name}</h2><p className="mt-1 text-sm" id={`${id}-hint`} style={{ color: appearance.mutedText }}>{unavailableMessage ?? copy(onConfirm ? "سایز و افزودنی دلخواه را انتخاب کنید." : "گزینه‌های این آیتم را ببینید.")}</p></div>
          <div className="flex shrink-0 gap-2">
            {onRefresh ? <button aria-label={copy("تازه کردن موجودی گزینه‌ها")} title={copy("تازه کردن موجودی گزینه‌ها")} className="grid size-11 place-items-center rounded-lg border disabled:opacity-50 focus-visible:outline-2" disabled={refreshing} style={{ borderColor: appearance.border }} onClick={onRefresh} type="button">{refreshing ? <Loader2 aria-hidden="true" className="size-4 animate-spin" /> : <RefreshCw aria-hidden="true" className="size-4" />}</button> : null}
            <button autoFocus aria-label={copy("بستن انتخاب‌گر")} className="grid size-11 place-items-center rounded-lg border focus-visible:outline-2" style={{ borderColor: appearance.border }} onClick={onClose} type="button"><X aria-hidden="true" className="size-5" /></button>
          </div>
        </header>
        <div className="min-h-0 space-y-5 overflow-y-auto overscroll-contain p-5">
          {menuImageUrl ? (
            <img alt="" className="aspect-[2/1] w-full object-cover" decoding="async" src={menuImageUrl} style={{ borderRadius: appearance.radius }} />
          ) : null}
          <p className="flex justify-between gap-2 text-sm"><span style={{ color: appearance.mutedText }}>{copy("مبلغ پایه")}</span><b>{formatMoney(item.priceInCents)}</b></p>
          {showFoodInfo ? (
            <section aria-label={copy("اطلاعات غذای پایه")} className="border px-3 py-2" style={{ borderColor: appearance.border, borderRadius: appearance.radius }}>
              <FoodInfoDisclosure info={item.foodInfo} language={language} mutedColor={appearance.mutedText} expanded />
            </section>
          ) : null}
          {groups.map((group) => {
            const count = validSelections.filter((entry) => entry.groupId === group.id).length;
            const translated = language !== "fa" ? item.translated?.groups?.[group.id] : undefined;
            const groupName = translated?.name ?? group.name;
            return <fieldset className="min-w-0 space-y-2" key={group.id}>
              <legend className="mb-2 flex w-full flex-wrap items-center justify-between gap-2 font-semibold"><bdi lang={translated?.name ? language : "fa"}>{groupName}</bdi><span className="text-xs" style={{ color: appearance.primary }}>{copy(group.minSelections ? "اجباری" : "اختیاری")} · {group.maxSelections === 1 ? copy("یک انتخاب") : `${copy("حداکثر انتخاب")} ${group.maxSelections.toLocaleString(locale)}`}</span></legend>
              {group.minSelections > 1 ? <p className="text-xs" style={{ color: appearance.mutedText }}>{copy("حداقل انتخاب")} {group.minSelections.toLocaleString(locale)}</p> : null}
              {group.minSelections === 0 && group.maxSelections === 1 ? <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border p-3" style={{ borderColor: appearance.border }}><input type="radio" name={`${id}-${group.id}`} checked={count === 0} onChange={() => choose(group.id, "", true)} style={{ accentColor: appearance.primary }} className="size-5" /><span>{copy("بدون")} <bdi lang={translated?.name ? language : "fa"}>{groupName}</bdi></span></label> : null}
              {group.options.map((option) => {
                const optionName = translated?.options?.[option.id];
                const checked = validSelections.some((entry) => entry.groupId === group.id && entry.optionId === option.id);
                const unavailable = stockUnavailable.has(option.id) ? copy("موجودی کافی نیست") : !option.isAvailable ? copy("ناموجود در منو") : null;
                const disabled = !!unavailable || (!checked && group.maxSelections > 1 && count >= group.maxSelections);
                const optionStyle: CSSProperties = { borderColor: checked ? appearance.primary : appearance.border, backgroundColor: checked ? `color-mix(in srgb, ${appearance.primary} 8%, ${appearance.surface})` : appearance.surface, opacity: disabled ? 0.55 : 1 };
                return <div key={option.id}>
                  <label className={`flex min-h-12 items-center gap-3 rounded-xl border p-3 ${disabled ? "cursor-not-allowed" : "cursor-pointer"}`} style={optionStyle}>
                  <input className="size-5 shrink-0" type={group.maxSelections === 1 ? "radio" : "checkbox"} name={`${id}-${group.id}`} checked={checked} disabled={disabled} onChange={() => choose(group.id, option.id, group.maxSelections === 1)} style={{ accentColor: appearance.primary }} />
                  <span className="min-w-0 flex-1 break-words text-sm font-medium"><bdi lang={optionName ? language : "fa"}>{optionName ?? option.name}</bdi>{unavailable ? <small className="mt-0.5 block text-xs">{unavailable}</small> : null}</span>
                  <span className="shrink-0 text-xs font-semibold">{option.priceInCents > 0 ? `+ ${formatMoney(option.priceInCents)}` : copy("بدون هزینه اضافه")}</span>
                  </label>
                  {showFoodInfo ? <div className="px-3"><FoodInfoDisclosure info={option.foodInfo} language={language} mutedColor={appearance.mutedText} /></div> : null}
                </div>;
              })}
            </fieldset>;
          })}
        </div>
        <footer className="shrink-0 space-y-3 border-t p-5" style={{ borderColor: appearance.border }}>
          <p className="flex flex-wrap justify-between gap-2 font-bold" aria-live="polite"><span>{copy("قیمت هر آیتم")}</span><span>{formatMoney(item.priceInCents + extras)}</span></p>
          {error && onConfirm ? <p className="text-sm leading-6" role="status" style={{ color: appearance.mutedText }}>{error}</p> : null}
          <button className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-4 font-bold transition-opacity disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2" disabled={Boolean(onConfirm && error)} style={{ backgroundColor: appearance.primary, color: appearance.primaryText }} onClick={() => { if (!onConfirm) { onClose(); return; } if (!error) onConfirm(makeModifierCartLine(item, validSelections)); }} type="button"><Check aria-hidden="true" className="size-5" />{onConfirm ? confirmLabel ?? copy("افزودن به سفارش") : copy("بستن")}</button>
        </footer>
      </div>
    </dialog>
  );
}
