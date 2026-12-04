"use client";

import { Search, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { cn } from "@/lib/utils";
import styles from "./workspace.module.css";

export type WorkspaceSearchResult = { key: string; href: string; label: string; meta?: string; icon: ReactNode };
export type WorkspaceSearchGroup = { label: string; items: WorkspaceSearchResult[] };

export function WorkspaceSearch({ label, resultsFor }: { label: string; resultsFor: (query: string) => WorkspaceSearchGroup[] }) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const titleId = useId();
  const groups = resultsFor(query.trim()).filter((group) => group.items.length > 0);
  const results = groups.flatMap((group) => group.items);

  function show() {
    if (!dialog.current?.open) {
      dialog.current?.showModal();
      input.current?.focus();
    }
  }

  useEffect(() => {
    function shortcut(event: globalThis.KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (dialog.current?.open) dialog.current.close();
        else show();
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);

  function onInputKey(event: KeyboardEvent<HTMLInputElement>) {
    if (!results.length) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setSelected((index) => (index + step + results.length) % results.length);
    } else if (event.key === "Enter" && results[selected]) {
      event.preventDefault();
      dialog.current?.close();
      router.push(results[selected].href);
    }
  }

  const selectedKey = results[selected]?.key;
  return (
    <>
      <button aria-haspopup="dialog" aria-keyshortcuts="Control+k Meta+k" aria-label={label} className={styles.searchTrigger} onClick={show} type="button">
        <Search aria-hidden="true" size={17} /><span>{label}</span><kbd dir="ltr">Ctrl K</kbd>
      </button>
      <dialog aria-labelledby={titleId} className={styles.searchDialog} onClose={() => { setQuery(""); setSelected(0); }} ref={dialog}>
        <div className={styles.searchContent}>
          <div className={styles.searchInputRow}>
            <label className="sr-only" htmlFor={titleId + "-input"} id={titleId}>{label}</label>
            <Search aria-hidden="true" size={18} />
            <input id={titleId + "-input"} onChange={(event) => { setQuery(event.target.value); setSelected(0); }} onKeyDown={onInputKey} placeholder={label} ref={input} type="search" value={query} />
            <button aria-label="بستن جست‌وجو" className={styles.iconButton} onClick={() => dialog.current?.close()} type="button"><X aria-hidden="true" size={17} /></button>
          </div>
          <div className={styles.searchResults}>
            {groups.map((group) => (
              <section key={group.label}>
                <h2>{group.label}</h2>
                {group.items.map((item) => (
                  <Link className={cn(styles.searchItem, item.key === selectedKey && styles.searchSelected)} href={item.href} key={item.key}
                    onClick={() => dialog.current?.close()} onMouseEnter={() => setSelected(results.indexOf(item))}>
                    <span className={styles.identityIcon}>{item.icon}</span>
                    <span><strong>{item.label}</strong>{item.meta ? <small>{item.meta}</small> : null}</span>
                  </Link>
                ))}
              </section>
            ))}
            {results.length === 0 ? <p className={styles.searchEmpty}>نتیجه‌ای پیدا نشد.</p> : null}
          </div>
        </div>
      </dialog>
    </>
  );
}
