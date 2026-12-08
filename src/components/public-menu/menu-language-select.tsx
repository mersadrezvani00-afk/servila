"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { Languages } from "lucide-react";
import { menuCopy, menuUrlInLanguage } from "@/lib/guest-menu-copy";
import { menuLanguages, type MenuLanguage, type SecondaryMenuLanguage } from "@/lib/menu-translations";

export function useGuestMenuLanguage(languages: readonly SecondaryMenuLanguage[], initial: MenuLanguage = "fa") {
  const [selected, setSelected] = useState(initial);
  useEffect(() => setSelected(initial), [initial]);
  const language: MenuLanguage = selected !== "fa" && languages.includes(selected) ? selected : "fa";
  function select(value: MenuLanguage) {
    setSelected(value);
    const { pathname, search, hash } = window.location;
    window.history.replaceState(window.history.state, "", menuUrlInLanguage(pathname + search + hash, value));
  }
  return { language, select };
}

export function MenuLanguageSelect({ languages, value, onChange, style }: {
  languages: readonly SecondaryMenuLanguage[];
  value: MenuLanguage;
  onChange: (value: MenuLanguage) => void;
  style?: CSSProperties;
}) {
  return (
    <label className="inline-flex min-h-11 shrink-0 items-center gap-2 border px-3 text-sm font-semibold" style={style}>
      <Languages aria-hidden="true" className="size-4" />
      <select className="min-h-10 bg-transparent" aria-label={menuCopy(value, "زبان منو")} value={value}
        onChange={event => onChange(languages.find(code => code === event.target.value) ?? "fa")}>
        {(["fa", ...languages] as const).map(code => <option key={code} lang={code} dir={menuLanguages[code].direction} value={code}>{menuLanguages[code].label}</option>)}
      </select>
    </label>
  );
}
