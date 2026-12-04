"use client";

import { ArrowDownRight, ArrowUpRight, ChevronDown } from "lucide-react";
import { useId, useState, type CSSProperties } from "react";

import { dashboardCurrency, dashboardMoney, type DashboardSeries } from "@/lib/dashboard-overview";
import { formatLocalizedNumber } from "@/lib/localization";
import { cn } from "@/lib/utils";
import styles from "./overview.module.css";

const plotWidth = 700;
const plotHeight = 144;

function sum(values: number[]) {
  return values.reduce((total, value) => total + value, 0);
}

function chartTicks(values: number[]) {
  const maximum = Math.max(0, ...values);
  const minimum = Math.min(0, ...values);
  const desired = Math.max((maximum - minimum) / 3, 1);
  const base = 10 ** Math.floor(Math.log10(desired));
  const step = ([1, 2, 2.5, 4, 5, 10].find((scale) => scale * base >= desired) ?? 10) * base;
  const top = Math.ceil(maximum / step) * step;
  const bottom = Math.floor(minimum / step) * step;
  if (top === bottom) return [3 * step, 2 * step, step, 0];
  return Array.from({ length: Math.round((top - bottom) / step) + 1 }, (_, index) => top - step * index);
}

type Point = { x: number; y: number };

function line(points: Point[]) {
  return points.map(({ x, y }, index) => {
    if (index === 0) return "M " + x + " " + y;
    const previous = points[index - 1];
    const middle = (previous.x + x) / 2;
    return ["C", middle, previous.y, middle, y, x, y].join(" ");
  }).join(" ");
}

export function DashboardTrend({ title, series, locale }: { title: string; series: DashboardSeries; locale?: string }) {
  const [period, setPeriod] = useState(7);
  const [selectedCurrency, setSelectedCurrency] = useState<string>();
  const gradient = useId();
  const currency = series.currencies.find((entry) => entry.currency === selectedCurrency) ?? series.currencies[0];
  const days = series.days.slice(-period);
  const current = currency.values.slice(-period);
  const previous = currency.values.slice(-2 * period, -period);
  const total = sum(current);
  const previousTotal = sum(previous);
  const change = previousTotal > 0 ? (total - previousTotal) / previousTotal * 100 : null;
  const ChangeIcon = (change ?? 0) < 0 ? ArrowDownRight : ArrowUpRight;
  const ticks = chartTicks([...current, ...previous]);
  const maximum = ticks[0];
  const minimum = ticks[ticks.length - 1];
  const money = dashboardMoney(total, currency.currency, locale);
  const { unit, divisor } = dashboardCurrency(currency.currency, total);
  const format = (amount: number) => formatLocalizedNumber(amount, { locale, maximumFractionDigits: 3 });
  const tickLabels = ticks.map((amount) => format(amount / divisor));
  const y = (value: number) => plotHeight * (maximum - value) / (maximum - minimum);
  const points = (values: number[]) => values.map((value, index) => ({
    x: plotWidth * (1 - (index + 0.5) / period), y: y(value),
  }));
  const actual = points(current);
  const comparison = points(previous);
  const origin = actual[0];
  const end = actual[actual.length - 1];
  const currentLine = line(actual);
  const area = currentLine + " L " + end.x + " " + y(0) + " H " + origin.x + " Z";
  const description = days.map((day, index) => day.date + "، " + format(current[index] / divisor)).join("؛ ");
  const latest = dashboardMoney(current[current.length - 1], currency.currency, locale);

  return (
    <figure aria-labelledby={gradient + "-title"} className={cn(styles.panel, styles.trend)}>
      <div className={cn(styles.panelHeading, styles.trendHeading)}>
        <div><h2 id={gradient + "-title"}>{title}</h2><p>{period === 7 ? "مقایسه با هفتهٔ گذشته" : "مقایسه با دورهٔ پیش"}</p></div>
        <div className={styles.chartFilters}>
          {series.currencies.length > 1 ? <label className={styles.select}>
            <select aria-label="واحد پول نمودار" onChange={(event) => setSelectedCurrency(event.target.value)} value={currency.currency}>
              {series.currencies.map(({ currency: code }) => <option key={code} value={code}>{dashboardCurrency(code).unit}</option>)}
            </select>
            <ChevronDown aria-hidden="true" size={14} />
          </label> : null}
          <label className={styles.select}>
            <select aria-label="بازهٔ نمودار" onChange={(event) => setPeriod(Number(event.target.value))} value={period}>
              <option value={7}>۷ روز اخیر</option><option value={14}>۱۴ روز اخیر</option>
            </select>
            <ChevronDown aria-hidden="true" size={14} />
          </label>
        </div>
      </div>
      <div className={styles.trendSummary}>
        <p className={styles.trendValue} aria-live="polite">
          <strong>{money.value}</strong><small>{money.unit}</small>
          {change !== null ? <span className={cn(styles.change, change < 0 ? styles.negative : styles.positive)}>
            <ChangeIcon aria-hidden="true" size={13} />{formatLocalizedNumber(Math.abs(change) / 100, { locale, style: "percent", maximumFractionDigits: 1 })}
            <span className="sr-only">{change < 0 ? "کاهش" : "افزایش"}</span>
          </span> : null}
        </p>
        <ul className={styles.legend}><li><i />{period === 7 ? "هفتهٔ جاری" : "این دوره"}</li><li><i />{period === 7 ? "هفتهٔ قبل" : "دورهٔ قبل"}</li></ul>
      </div>
      <div aria-label={title + "، " + unit + "، " + description} className={styles.chart} role="img"
        style={{ "--axis-width": Math.max(27, Math.max(...tickLabels.map((label) => label.length)) * 6 + 8) + "px" } as CSSProperties}>
        <div aria-hidden="true" className={styles.axis}>{tickLabels.map((label, index) => <span key={index}>{label}</span>)}</div>
        <div aria-hidden="true" className={styles.plot}>
          {ticks.map((tick, index) => <span className={styles.gridLine} key={tick} style={{ top: index * 100 / (ticks.length - 1) + "%" }} />)}
          <svg className={styles.series} viewBox={"0 0 " + plotWidth + " " + plotHeight} preserveAspectRatio="none">
            <defs><linearGradient id={gradient} x2="0" y2="1"><stop stopColor="#fa6744" stopOpacity=".21" /><stop offset="1" stopColor="#fa6744" stopOpacity=".015" /></linearGradient></defs>
            <path d={area} fill={"url(#" + gradient + ")"} />
            <path className={styles.previousLine} d={line(comparison)} vectorEffect="non-scaling-stroke" />
            <path className={styles.marker} d={"M " + end.x + " 0 V " + plotHeight} vectorEffect="non-scaling-stroke" />
            <path className={styles.currentLine} d={currentLine} vectorEffect="non-scaling-stroke" />
          </svg>
          <span className={styles.point} style={{ left: end.x / plotWidth * 100 + "%", top: end.y / plotHeight * 100 + "%" }}
            title={days[days.length - 1].date + "، " + latest.value + " " + latest.unit} />
        </div>
        <div aria-hidden="true" className={styles.days} style={{ gridTemplateColumns: "repeat(" + days.length + ", minmax(0, 1fr))" }}>
          {days.map((day, index) => <span key={day.key}>{period === 7 ? day.label : index % 2 === 1 ? day.date : ""}</span>)}
        </div>
      </div>
    </figure>
  );
}
