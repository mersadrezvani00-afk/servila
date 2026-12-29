export function csvRow(cells: string[]) {
  return cells
    .map((cell) => {
      const escaped = cell.replaceAll('"', '""');
      return '"' + (/^[\s\uFEFF]*[=+@-]/.test(cell) ? "'" : "") + escaped + '"';
    })
    .join(",");
}
