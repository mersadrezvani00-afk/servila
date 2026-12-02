"use client";

import { useState, type CSSProperties } from "react";
import { Languages } from "lucide-react";
import { menuCopy, menuUrlInLanguage } from "@/lib/guest-menu-copy";
import { menuLanguages, type MenuLanguage, type SecondaryMenuLanguage } from "@/lib/menu-translations";

export function useGuestMenuLanguage(secondary: SecondaryMenuLanguage | undefined, initial: MenuLanguage = "fa") {
  const [selected, setSelected] = useState(initial);
  const language: MenuLanguage = selected === secondary ? selected : "fa";
  function select(value: MenuLanguage) {
    setSelected(value);
    const { pathname, search, hash } = window.location;
    window.history.replaceState(window.history.state, "", menuUrlInLanguage(pathname + search + hash, value));
  }
  return { language, select };
}

export function MenuLanguageSelect({ secondary, value, onChange, style }: {
  secondary: SecondaryMenuLanguage;
  value: MenuLanguage;
  onChange: (value: MenuLanguage) => void;
  style?: CSSProperties;
}) {
  return (
    <label className="inline-flex min-h-11 shrink-0 items-center gap-2 border px-3 text-sm font-semibold" style={style}>
      <Languages aria-hidden="true" className="size-4" />
      <select className="min-h-10 bg-transparent" aria-label={menuCopy(value, "زبان منو")} value={value}
        onChange={event => onChange(event.target.value === secondary ? secondary : "fa")}>
        {(["fa", secondary] as const).map(code => <option key={code} lang={code} dir={menuLanguages[code].direction} value={code}>{menuLanguages[code].label}</option>)}
      </select>
    </label>
  );
}
