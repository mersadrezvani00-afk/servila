"use client";

import { CalendarDays, ChevronLeft, ChevronRight, X } from "lucide-react";
import React, { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { formatLocalizedDate } from "@/lib/localization";
import { cn } from "@/lib/utils";
import { formatPersianInputDate, isoToPersian, parseISODate, parsePersianInputDate, persianCalendarDays, persianDigits, persianMonthLength, persianToISO, PERSIAN_MONTHS, PERSIAN_WEEKDAYS, shiftISODate, shiftPersianMonth, tehranTodayISO } from "@/lib/persian-date";

type PersianDatePickerProps = {
  id?: string;
  name: string;
  defaultValue?: string;
  value?: string;
  onValueChange?: (value: string) => void;
  min?: string;
  max?: string;
  maxToday?: boolean;
  required?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  className?: string;
  placeholder?: string;
  "aria-label"?: string;
  "aria-describedby"?: string;
  theme?: "dashboard" | "menu";
  form?: string;
};

export function PersianDatePicker({ id, name, defaultValue = "", value, onValueChange, min, max, maxToday = false, required, disabled, readOnly, className, placeholder = "انتخاب تاریخ شمسی", theme = "dashboard", form, "aria-label": ariaLabel = "تاریخ شمسی", "aria-describedby": describedBy }: PersianDatePickerProps) {
  const generatedId = useId();
  const inputId = id ?? `${generatedId}-input`;
  const dialogId = `${generatedId}-calendar`;
  const input = useRef<HTMLInputElement>(null);
  const hidden = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [internal, setInternal] = useState(defaultValue);
  const selected = value ?? internal;
  const [draft, setDraft] = useState(formatPersianInputDate(selected));
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [today, setToday] = useState("");
  const [view, setView] = useState({ year: 1400, month: 1 });
  const [focused, setFocused] = useState("");
  const [position, setPosition] = useState<CSSProperties>({});
  const maximum = maxToday ? (max && max < today ? max : today || max) : max;
  const validRange = (iso: string) => Boolean(parseISODate(iso)) && (!min || iso >= min) && (!maximum || iso <= maximum);

  useEffect(() => {
    setInternal(defaultValue);
    setDraft(formatPersianInputDate(value ?? defaultValue));
    setError("");
  }, [defaultValue, value]);

  useEffect(() => {
    if (!maxToday) return;
    setToday(tehranTodayISO());
  }, [maxToday]);

  useEffect(() => {
    const formElement = hidden.current?.form;
    if (!formElement || value !== undefined) return;
    let timer: ReturnType<typeof setTimeout>;
    const reset = () => { timer = setTimeout(() => { setInternal(defaultValue); setDraft(formatPersianInputDate(defaultValue)); setError(""); }, 0); };
    formElement.addEventListener("reset", reset);
    return () => { formElement.removeEventListener("reset", reset); clearTimeout(timer); };
  }, [defaultValue, value]);

  useEffect(() => {
    input.current?.setCustomValidity(error);
  }, [error]);

  useEffect(() => {
    if (!open) return;
    const element = dialog.current!;
    if (!element.open) element.showModal();
    const updatePosition = () => {
      const rect = input.current!.getBoundingClientRect();
      const width = Math.min(360, window.innerWidth - 16);
      const height = element.getBoundingClientRect().height;
      const mobile = window.innerWidth < 640;
      const left = mobile ? (window.innerWidth - width) / 2 : Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8));
      const top = mobile ? Math.max(8, (window.innerHeight - height) / 2) : Math.max(8, Math.min(rect.bottom + 8, window.innerHeight - height - 8));
      setPosition({ left, top, margin: 0 });
    };
    updatePosition();
    window.addEventListener("resize", updatePosition);
    return () => { window.removeEventListener("resize", updatePosition); if (element.open) element.close(); };
  }, [open]);

  useEffect(() => {
    if (!open || !focused) return;
    const frame = requestAnimationFrame(() => dialog.current?.querySelector<HTMLButtonElement>(`[data-date="${focused}"]`)?.focus());
    return () => cancelAnimationFrame(frame);
  }, [focused, open]);

  const close = () => { dialog.current?.close(); setOpen(false); input.current?.focus(); };
  const commit = (iso: string) => {
    if (disabled || readOnly) return;
    if (value === undefined) setInternal(iso);
    setDraft(formatPersianInputDate(iso));
    setError("");
    onValueChange?.(iso);
    close();
  };
  const show = () => {
    if (disabled || readOnly) return;
    const current = tehranTodayISO();
    const bounded = (min && current < min ? min : max && current > max ? max : current);
    const initial = parseISODate(selected) ? selected : bounded;
    const date = isoToPersian(initial)!;
    setToday(current);
    setView({ year: date.year, month: date.month });
    setFocused(initial);
    setOpen(true);
  };
  const moveFocus = (iso: string) => {
    if (!validRange(iso)) return;
    const date = isoToPersian(iso)!;
    setView({ year: date.year, month: date.month });
    setFocused(iso);
  };
  const changeMonth = (year: number, month: number) => {
    const active = isoToPersian(focused);
    let iso = persianToISO(year, month, Math.min(active?.day ?? 1, persianMonthLength(year, month)))!;
    if (min && iso < min) iso = min;
    if (maximum && iso > maximum) iso = maximum;
    moveFocus(iso);
  };
  const navigate = (amount: number) => {
    const next = shiftPersianMonth({ ...view, day: 1 }, amount);
    changeMonth(next.year, next.month);
  };
  const dayKeyDown = (event: KeyboardEvent<HTMLButtonElement>, iso: string) => {
    let next = "";
    const weekday = (parseISODate(iso)!.getUTCDay() + 1) % 7;
    if (event.key === "ArrowRight") next = shiftISODate(iso, -1);
    if (event.key === "ArrowLeft") next = shiftISODate(iso, 1);
    if (event.key === "ArrowUp") next = shiftISODate(iso, -7);
    if (event.key === "ArrowDown") next = shiftISODate(iso, 7);
    if (event.key === "Home") next = shiftISODate(iso, -weekday);
    if (event.key === "End") next = shiftISODate(iso, 6 - weekday);
    if (event.key === "PageUp" || event.key === "PageDown") {
      const date = shiftPersianMonth(isoToPersian(iso)!, (event.key === "PageUp" ? -1 : 1) * (event.shiftKey ? 12 : 1));
      next = persianToISO(date.year, date.month, date.day)!;
    }
    if (next) { event.preventDefault(); moveFocus(next); }
  };
  const days = persianCalendarDays(view.year, view.month);
  const minimumYear = Math.min(isoToPersian(min ?? "")?.year ?? 1200, view.year);
  const maximumYear = Math.max(isoToPersian(maximum ?? "")?.year ?? 1500, view.year);
  const years = Array.from({ length: maximumYear - minimumYear + 1 }, (_, index) => minimumYear + index);

  return <div className="persian-date-picker min-w-0" data-theme={theme} dir="rtl">
    <input ref={hidden} form={form} name={name} type="hidden" value={parseISODate(selected) ? selected : ""} disabled={disabled} />
    <div className={cn("persian-date-field", readOnly && "persian-date-readonly", className)}>
      <input ref={input} id={inputId} form={form} type="text" value={draft} placeholder={placeholder} inputMode="numeric" autoComplete="off" dir="ltr" required={required} disabled={disabled} readOnly={readOnly}
        role="combobox" aria-label={ariaLabel} aria-describedby={[describedBy, error ? `${generatedId}-error` : ""].filter(Boolean).join(" ") || undefined} aria-invalid={Boolean(error)} aria-haspopup="dialog" aria-expanded={open} aria-controls={dialogId}
        onClick={show} onInvalid={(event) => {
          event.preventDefault();
          setError(error || (draft ? "تاریخ شمسی معتبر وارد کنید." : "لطفاً تاریخ را انتخاب کنید."));
          input.current?.focus();
        }}
        onKeyDown={(event) => { if (event.key === "ArrowDown" || event.key === "Enter") { event.preventDefault(); show(); } }}
        onChange={(event) => {
          const text = event.target.value;
          setDraft(text);
          const iso = parsePersianInputDate(text);
          const message = iso === null ? "تاریخ شمسی را به صورت سال/ماه/روز وارد کنید." : iso && !validRange(iso) ? "تاریخ انتخاب‌شده خارج از بازهٔ مجاز است." : "";
          setError(message);
          const canonical = message ? "" : iso!;
          if (value === undefined) setInternal(canonical);
          if (!message) onValueChange?.(canonical);
        }} onBlur={() => { if (!error) setDraft(formatPersianInputDate(selected)); }} />
      <button className="persian-date-icon" type="button" aria-label={`باز کردن تقویم ${ariaLabel}`} aria-haspopup="dialog" aria-expanded={open} aria-controls={dialogId} onClick={show} disabled={disabled || readOnly}><CalendarDays className="size-5" aria-hidden="true" /></button>
    </div>
    {error ? <p className="persian-date-error mt-2 text-xs" id={`${generatedId}-error`} role="alert">{error}</p> : null}
    {open ? <dialog ref={dialog} id={dialogId} className="persian-date-dialog" style={position} aria-labelledby={`${generatedId}-title`} aria-describedby={`${generatedId}-help`} dir="rtl"
      onCancel={(event) => { event.preventDefault(); close(); }}
      onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); event.preventDefault(); close(); } }}
      onClick={(event) => { if (event.target === event.currentTarget) { const rect = event.currentTarget.getBoundingClientRect(); if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) close(); } }}>
      <div className="persian-date-heading"><div><p className="text-xs opacity-70">تقویم شمسی</p><h2 className="mt-1 font-semibold" id={`${generatedId}-title`}>{ariaLabel}</h2></div><button type="button" className="persian-date-icon" aria-label="بستن تقویم" onClick={close}><X className="size-4" /></button></div>
      <div className="persian-date-navigation">
        <button type="button" className="persian-date-icon" aria-label="ماه قبل" onClick={() => navigate(-1)} disabled={Boolean(min && persianToISO(view.year, view.month, 1)! <= min)}><ChevronRight className="size-5" /></button>
        <select aria-label="ماه شمسی" value={view.month} onChange={(event) => changeMonth(view.year, Number(event.target.value))}>{PERSIAN_MONTHS.map((month, index) => {
          const first = persianToISO(view.year, index + 1, 1)!;
          const last = persianToISO(view.year, index + 1, persianMonthLength(view.year, index + 1))!;
          return <option key={month} value={index + 1} disabled={Boolean((min && last < min) || (maximum && first > maximum))}>{month}</option>;
        })}</select>
        <select aria-label="سال شمسی" value={view.year} onChange={(event) => changeMonth(Number(event.target.value), view.month)}>{years.map((year) => <option key={year} value={year}>{persianDigits(year)}</option>)}</select>
        <button type="button" className="persian-date-icon" aria-label="ماه بعد" onClick={() => navigate(1)} disabled={Boolean(maximum && persianToISO(view.year, view.month, persianMonthLength(view.year, view.month))! >= maximum)}><ChevronLeft className="size-5" /></button>
      </div>
      <p className="sr-only" aria-live="polite">{PERSIAN_MONTHS[view.month - 1]} {persianDigits(view.year)}</p>
      <p className="sr-only" id={`${generatedId}-help`}>با کلیدهای جهت بین روزها حرکت کنید. Page Up و Page Down برای تغییر ماه؛ Enter برای انتخاب و Escape برای بستن تقویم.</p>
      <table className="persian-date-grid" role="grid" aria-label={`${PERSIAN_MONTHS[view.month - 1]} ${persianDigits(view.year)}`}><thead><tr>{PERSIAN_WEEKDAYS.map((day, index) => <th key={day} scope="col"><abbr title={day}>{["ش", "ی", "د", "س", "چ", "پ", "ج"][index]}</abbr></th>)}</tr></thead><tbody>{Array.from({ length: 6 }, (_, row) => <tr key={row}>{days.slice(row * 7, row * 7 + 7).map((day) => <td key={day.iso} role="gridcell" aria-selected={day.iso === selected}><button type="button" data-date={day.iso} className={cn("persian-date-day", day.month !== view.month && "persian-date-outside", day.iso === selected && "persian-date-selected", day.iso === today && "persian-date-today")} aria-label={formatLocalizedDate(day.iso, { timeZone: "UTC" })} aria-current={day.iso === today ? "date" : undefined} tabIndex={day.iso === focused ? 0 : -1} disabled={!validRange(day.iso)} onFocus={() => setFocused(day.iso)} onKeyDown={(event) => dayKeyDown(event, day.iso)} onClick={() => commit(day.iso)}>{persianDigits(day.day)}</button></td>)}</tr>)}</tbody></table>
      <div className="persian-date-footer"><button type="button" onClick={() => commit(today)} disabled={!validRange(today)}>امروز</button><span className="text-xs opacity-60">{selected ? formatPersianInputDate(selected) : "سال / ماه / روز"}</span>{!required ? <button type="button" onClick={() => commit("")}>پاک کردن</button> : null}</div>
    </dialog> : null}
  </div>;
}
