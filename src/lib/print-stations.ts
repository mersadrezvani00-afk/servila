type TicketItem = { menuItem?: { category: { id: string; name: string } } | null };
export function stationTickets<T extends TicketItem>(items: T[]) {
  const grouped = new Map<string, { id: string; name: string; items: T[] }>();
  for (const item of items) {
    const category = item.menuItem?.category;
    const id = category?.id ?? "unknown";
    const group = grouped.get(id) ?? { id, name: category?.name ?? "بدون دسته", items: [] as T[] };
    group.items.push(item);
    grouped.set(id, group);
  }
  return Array.from(grouped.values());
}
