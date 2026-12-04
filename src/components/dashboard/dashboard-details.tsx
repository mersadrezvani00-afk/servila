"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";

import styles from "./overview.module.css";

export function DashboardDetails({ id, title, children }: { id?: string; title: string; children: ReactNode }) {
  const details = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    if (!id) return;
    const target = id;
    function reveal() {
      if (window.location.hash === "#" + target && details.current && !details.current.open) {
        details.current.open = true;
        document.getElementById(target)?.scrollIntoView();
      }
    }
    reveal();
    window.addEventListener("hashchange", reveal);
    return () => window.removeEventListener("hashchange", reveal);
  }, [id]);

  return (
    <details className={styles.details} ref={details}>
      <summary><span>{title}</span><ChevronDown aria-hidden="true" size={17} /></summary>
      <div className={styles.detailsBody} id={id}>{children}</div>
    </details>
  );
}
