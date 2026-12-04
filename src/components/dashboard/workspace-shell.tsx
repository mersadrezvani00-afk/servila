import { Bell, ChevronDown, UserRound } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { AdminLogoutButton } from "@/components/admin/admin-logout-button";
import { cn } from "@/lib/utils";
import styles from "./workspace.module.css";

export function WorkspaceShell({
  sidebar, breadcrumb, search, notifications, account, children, className,
}: {
  sidebar: ReactNode;
  breadcrumb: ReactNode;
  search?: ReactNode;
  notifications: ReactNode;
  account: ReactNode;
  children: ReactNode;
  className: string;
}) {
  return (
    <div className={cn("internal-panel-scope", styles.workspace, className)} dir="rtl">
      <a className={styles.skip} href="#workspace-main">رفتن به محتوای اصلی</a>
      {sidebar}
      <div className={styles.body}>
        <header className={styles.topBar}>
          <div className={styles.topInner}>
            {breadcrumb}
            <div className={styles.tools}>{search}{notifications}{account}</div>
          </div>
        </header>
        <main className={styles.main} id="workspace-main" tabIndex={-1}>{children}</main>
      </div>
    </div>
  );
}

export function WorkspaceAccount({
  name, role, profileHref, logout,
}: {
  name: string;
  role: string;
  profileHref: string;
  logout: () => Promise<void>;
}) {
  return (
    <details className={styles.menu}>
      <summary aria-label="حساب کاربری" className={styles.account}>
        <span aria-hidden="true" className={styles.avatar}>{Array.from(name.trim())[0] ?? "ک"}</span>
        <span className={styles.accountLabel}><strong>{name}</strong><small>{role}</small></span>
        <ChevronDown aria-hidden="true" size={14} />
      </summary>
      <div className={styles.menuPanel}>
        <Link className={cn(styles.navLink, styles.accountLink)} href={profileHref}>
          <UserRound aria-hidden="true" size={17} /> پروفایل من
        </Link>
        <form action={logout} className="mt-1"><AdminLogoutButton /></form>
      </div>
    </details>
  );
}

export function WorkspaceNotifications({
  children, title = "اعلان‌ها", unread = 0,
}: {
  children: ReactNode;
  title?: string;
  unread?: number;
}) {
  return (
    <details className={styles.menu}>
      <summary aria-label={title} className={styles.iconButton}>
        <Bell aria-hidden="true" size={18} />
        {unread > 0 ? <span className={styles.notificationDot}><span className="sr-only">اعلان خوانده‌نشده</span></span> : null}
      </summary>
      <div className={cn(styles.menuPanel, styles.notificationsPanel)}>{children}</div>
    </details>
  );
}
