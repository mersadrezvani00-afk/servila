"use client";

import { ChevronDown, ChevronLeft, Ellipsis, Menu, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { BrandLogo } from "@/components/branding/brand-logo";
import { cn } from "@/lib/utils";
import styles from "./workspace.module.css";

export type WorkspaceLink = {
  href: string;
  label: string;
  icon: ReactNode;
  exact?: boolean;
  detail?: ReactNode;
};

export type WorkspaceGroup = { label: string; links: WorkspaceLink[] };

export function workspaceActiveLink(pathname: string, links: WorkspaceLink[]) {
  return links.reduce<WorkspaceLink | undefined>((best, link) => {
    const matches = pathname === link.href || (!link.exact && pathname.startsWith(link.href + "/"));
    return matches && (!best || link.href.length > best.href.length) ? link : best;
  }, undefined);
}

export function WorkspaceBreadcrumb({ scope, current }: { scope: string; current: string }) {
  return (
    <div className={styles.crumbs}>
      <span>{scope}</span><ChevronLeft aria-hidden="true" size={14} /><strong>{current}</strong>
    </div>
  );
}

export function WorkspaceIdentity({ title, note, icon, children }: {
  title: string;
  note?: string;
  icon: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className={styles.workspaceIdentity}>
      <span className={styles.identityIcon}>{icon}</span>
      <div className={styles.identityText}><strong>{title}</strong>{note ? <small>{note}</small> : null}</div>
      {children}
    </div>
  );
}

export function WorkspaceSidebar({ homeHref, identity, groups, more = [], footer }: {
  homeHref: string;
  identity: ReactNode;
  groups: WorkspaceGroup[];
  more?: WorkspaceLink[];
  footer?: WorkspaceLink;
}) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const active = workspaceActiveLink(pathname, [...groups.flatMap(({ links }) => links), ...more, ...(footer ? [footer] : [])]);

  useEffect(() => {
    if (!menuOpen) return;
    function handleKey(event: KeyboardEvent) {
      const inDialog = event.target instanceof Element && event.target.closest("dialog[open]");
      if (event.key === "Escape" && !event.defaultPrevented && !inDialog) {
        setMenuOpen(false);
        button.current?.focus();
      }
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [menuOpen]);

  function renderLink(link: WorkspaceLink) {
    return (
      <Link aria-current={active === link ? "page" : undefined} className={styles.navLink} href={link.href} key={link.href} onClick={() => setMenuOpen(false)}>
        {link.icon}<span className={styles.navLabel}>{link.label}</span>
        {link.detail ? <span className={styles.navCount}>{link.detail}</span> : null}
      </Link>
    );
  }

  return (
    <aside className={styles.sidebar}>
      <div className={styles.brandRow}>
        <Link href={homeHref} onClick={() => setMenuOpen(false)}><BrandLogo className={styles.brand} /></Link>
        <button
          aria-controls={menuId}
          aria-expanded={menuOpen}
          aria-label={menuOpen ? "بستن منوی مدیریت" : "باز کردن منوی مدیریت"}
          className={cn(styles.iconButton, styles.menuToggle)}
          onClick={() => setMenuOpen((open) => !open)}
          ref={button}
          type="button"
        >
          {menuOpen ? <X aria-hidden="true" size={19} /> : <Menu aria-hidden="true" size={19} />}
        </button>
      </div>
      <div className={cn(styles.sidebarContent, menuOpen && styles.open)} id={menuId}>
        {identity}
        <nav aria-label="منوی مدیریت" className={styles.navigation}>
          {groups.map(({ label, links }) => links.length ? (
            <div className={styles.navGroup} key={label}>
              <p className={styles.navGroupTitle}>{label}</p>
              {links.map(renderLink)}
            </div>
          ) : null)}
          {more.length ? (
            <details className={styles.navMore} open={active && more.includes(active) ? true : undefined}>
              <summary className={styles.navLink}>
                <Ellipsis aria-hidden="true" size={19} /><span className={styles.navLabel}>بخش‌های بیشتر</span><ChevronDown aria-hidden="true" size={14} />
              </summary>
              <div className={styles.extraLinks}>{more.map(renderLink)}</div>
            </details>
          ) : null}
        </nav>
        {footer ? <div className={styles.sideFooter}>{renderLink(footer)}</div> : null}
      </div>
    </aside>
  );
}
