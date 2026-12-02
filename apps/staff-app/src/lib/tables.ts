import type { Table } from "../types";

export type TableState = "idle" | "busy" | "ready";
export type TableFilter = "all" | TableState;

export function tableState(table: Table): TableState {
  // Ready is the actionable state even when other orders at the table are cooking.
  return table.readyCount > 0 ? "ready" : table.activeOrderCount > 0 ? "busy" : "idle";
}

export function normalizeTableText(value: string) {
  return value.normalize("NFKC")
    .replace(/[۰-۹]/g, digit => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, digit => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/ك/g, "ک").replace(/[يى]/g, "ی")
    .replace(/[\s\u200c\u200d]+/g, "").toLocaleLowerCase("fa-IR");
}

const tableCollator = new Intl.Collator("fa-IR", { numeric: true, sensitivity: "base" });
export function tableView(tables: Table[], query: string, filter: TableFilter) {
  const active = tables.filter(table => table.status === "ACTIVE").sort((a, b) =>
    tableCollator.compare(normalizeTableText(a.name), normalizeTableText(b.name)) ||
    tableCollator.compare(normalizeTableText(a.code), normalizeTableText(b.code)) || a.id.localeCompare(b.id));
  const term = normalizeTableText(query);
  const matched = active.filter(table => !term || normalizeTableText(table.name).includes(term) || normalizeTableText(table.code).includes(term));
  const counts = { all: matched.length, idle: 0, busy: 0, ready: 0 };
  for (const table of matched) counts[tableState(table)]++;
  return { active, counts, visible: filter === "all" ? matched : matched.filter(table => tableState(table) === filter) };
}

export function tableLabel(value: string) {
  return value.replace(/[0-9]/g, digit => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)])
    .replace(/[٠-٩]/g, digit => "۰۱۲۳۴۵۶۷۸۹"["٠١٢٣٤٥٦٧٨٩".indexOf(digit)]);
}

export function tableTitle(table: Pick<Table, "name">) {
  return /^\d+$/.test(normalizeTableText(table.name)) ? `میز ${tableLabel(table.name)}` : tableLabel(table.name);
}
