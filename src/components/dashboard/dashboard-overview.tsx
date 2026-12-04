import { ArrowLeft, ArrowUpRight, CalendarDays, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import type { DashboardSeries } from "@/lib/dashboard-overview";
import { formatLocalizedNumber } from "@/lib/localization";
import { cn } from "@/lib/utils";
import { DashboardTrend } from "./dashboard-trend";
import styles from "./overview.module.css";

export type DashboardTone = "brand" | "neutral" | "good" | "warn" | "bad";
export type DashboardMetric = {
  label: string;
  value: string;
  unit?: string;
  note?: string;
  tone?: DashboardTone;
  href?: string;
  positive?: boolean;
  icon: LucideIcon;
};
export type DashboardFollowup = {
  label: string;
  detail: string;
  count: number;
  icon: LucideIcon;
  href: string;
  tone: DashboardTone;
};
export type DashboardRow = {
  id: string;
  label: string;
  caption?: string;
  detail: string;
  date: string;
  status: string;
  tone: DashboardTone;
  href?: string;
  icon: LucideIcon;
};

function Glyph({ icon: Icon, tone = "neutral" }: { icon: LucideIcon; tone?: DashboardTone }) {
  return <span className={cn(styles.glyph, styles[tone])}><Icon aria-hidden="true" size={17} strokeWidth={1.7} /></span>;
}

function MoreLink({ href, children, label }: { href: string; children: ReactNode; label?: string }) {
  const content = <>{children}<ArrowLeft aria-hidden="true" size={15} strokeWidth={1.7} /></>;
  return href.startsWith("#")
    ? <a aria-label={label} className={styles.moreLink} href={href}>{content}</a>
    : <Link aria-label={label} className={styles.moreLink} href={href}>{content}</Link>;
}

function Metric({ metric }: { metric: DashboardMetric }) {
  const content = (
    <>
      <div className={styles.metricTop}><h2>{metric.label}</h2><Glyph icon={metric.icon} tone={metric.tone} /></div>
      <div className={styles.metricValue}><strong>{metric.value}</strong>{metric.unit ? <small>{metric.unit}</small> : null}</div>
      {metric.note ? <p className={cn(styles.metricNote, metric.positive && styles.positive)}>
        {metric.positive ? <ArrowUpRight aria-hidden="true" size={13} /> : null}{metric.note}
      </p> : null}
    </>
  );
  if (!metric.href) return <div className={cn(styles.panel, styles.metric)}>{content}</div>;
  if (metric.href.startsWith("#")) return <a className={cn(styles.panel, styles.metric)} href={metric.href}>{content}</a>;
  return <Link className={cn(styles.panel, styles.metric)} href={metric.href}>{content}</Link>;
}

function Followups({ items, anchor, locale }: { items: DashboardFollowup[]; anchor?: string; locale?: string }) {
  return (
    <section className={cn(styles.panel, styles.followups)}>
      <header className={styles.panelHeading}><h2>نیازمند پیگیری</h2><p>کارهایی که باید امروز بررسی شوند</p></header>
      <ul className={styles.followupList}>
        {items.map((item) => {
          const content = <>
              <Glyph icon={item.icon} tone={item.tone} />
              <span><strong>{item.label}</strong><small>{item.detail}</small></span>
              <span className={styles.followupCount}>{formatLocalizedNumber(item.count, { locale })}</span>
          </>;
          return <li key={item.label}>{item.href.startsWith("#")
            ? <a href={item.href}>{content}</a>
            : <Link href={item.href}>{content}</Link>}
          </li>;
        })}
        {items.length === 0 ? <li className={styles.empty}>در حال حاضر موردی برای پیگیری نیست.</li> : null}
      </ul>
      {anchor ? <div className={styles.panelFooter}><MoreLink href={anchor}>مشاهدهٔ موارد پیگیری</MoreLink></div> : null}
    </section>
  );
}

function RecentSubject({ row }: { row: DashboardRow }) {
  return <span className={styles.subject}>
    <Glyph icon={row.icon} /><span><strong>{row.label}</strong>{row.caption ? <small>{row.caption}</small> : null}</span>
  </span>;
}

function RecentStatus({ row }: { row: DashboardRow }) {
  return <span className={cn(styles.status, styles[row.tone])}>{row.status}</span>;
}

function Recent({ title, columns, rows, link, empty }: {
  title: string;
  columns: [string, string, string, string];
  rows: DashboardRow[];
  link?: { href: string; label: string };
  empty: string;
}) {
  const hasLinks = Boolean(link) || rows.some(({ href }) => href);
  return (
    <section className={cn(styles.panel, styles.recent)}>
      <header className={cn(styles.panelHeading, styles.recentHeading)}>
        <h2>{title}</h2>
        {link ? <MoreLink href={link.href}>{link.label}</MoreLink> : null}
      </header>
      <div aria-label={title} className={styles.tableViewport} role="region" tabIndex={0}>
        <table className={styles.recentTable}>
          <thead><tr>{[...columns, ...(hasLinks ? ["جزئیات"] : [])].map((column) => <th key={column} scope="col">{column}</th>)}</tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <th scope="row"><RecentSubject row={row} /></th>
                <td className={styles.cellDetail}>{row.detail}</td>
                <td>{row.date}</td>
                <td><RecentStatus row={row} /></td>
                {hasLinks ? <td className={styles.tableAction}>{row.href ? <MoreLink href={row.href} label={"مشاهدهٔ " + row.label}>مشاهده</MoreLink> : null}</td> : null}
              </tr>
            ))}
            {rows.length === 0 ? <tr><td className={styles.empty} colSpan={columns.length + Number(hasLinks)}>{empty}</td></tr> : null}
          </tbody>
        </table>
      </div>
      <div className={styles.recentMobile}>
        {rows.length > 0 ? <ul aria-label={"فهرست " + title}>
          {rows.map((row) => <li key={row.id}>
            <div className={styles.mobileRowTop}><RecentSubject row={row} /><RecentStatus row={row} /></div>
            <div className={styles.mobileRowBottom}>
              <div><span>{columns[1]} <strong>{row.detail}</strong></span><span>{row.date}</span></div>
              {row.href ? <MoreLink href={row.href} label={"مشاهدهٔ " + row.label}>مشاهده</MoreLink> : null}
            </div>
          </li>)}
        </ul> : <p className={styles.empty}>{empty}</p>}
      </div>
    </section>
  );
}

export function DashboardOverview({
  title, description, date, dateTime, action, metrics, series, chartTitle, followups, followupAnchor, recent, locale, children,
}: {
  title: string;
  description: string;
  date: string;
  dateTime: string;
  action: { href: string; label: string; icon: LucideIcon };
  metrics: DashboardMetric[];
  series: DashboardSeries;
  chartTitle: string;
  followups: DashboardFollowup[];
  followupAnchor?: string;
  recent: Parameters<typeof Recent>[0];
  locale?: string;
  children?: ReactNode;
}) {
  const ActionIcon = action.icon;
  return (
    <section aria-labelledby="workspace-overview-title" className={styles.overview}>
      <header className={styles.heading}>
        <div><h1 id="workspace-overview-title">{title}</h1><p>{description}</p></div>
        <div className={styles.headingActions}>
          <time className={styles.date} dateTime={dateTime}><CalendarDays aria-hidden="true" size={17} />{date}</time>
          <Link className={styles.primaryAction} href={action.href}><ActionIcon aria-hidden="true" size={17} />{action.label}</Link>
        </div>
      </header>
      <div className={styles.metrics}>{metrics.map((metric) => <Metric key={metric.label} metric={metric} />)}</div>
      <div className={styles.split}>
        <DashboardTrend locale={locale} series={series} title={chartTitle} />
        <Followups anchor={followupAnchor} items={followups} locale={locale} />
      </div>
      <Recent {...recent} />
      {children ? <div className={styles.overviewDetails}>{children}</div> : null}
    </section>
  );
}
