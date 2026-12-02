export const MENU_IMPORT_FILE_LIMIT = 512 * 1024;
export const MENU_IMPORT_ROW_LIMIT = 250;
export const MENU_IMPORT_COLUMN_LIMIT = 32;
export const MENU_IMPORT_CELL_LIMIT = 16_000;
export type MenuImportFileRow = { line: number; cells: string[]; issue?: string };

function checkRows(rows: MenuImportFileRow[]) {
  if (!rows.length) throw new Error("فایل منو خالی است.");
  if (rows.length > MENU_IMPORT_ROW_LIMIT + 1) throw new Error("فایل منو حداکثر ۲۵۰ ردیف داده می‌پذیرد.");
  if (rows.some(row => row.cells.length > MENU_IMPORT_COLUMN_LIMIT || row.cells.some(cell => cell.length > MENU_IMPORT_CELL_LIMIT))) {
    throw new Error("تعداد ستون‌ها یا طول یکی از خانه‌های فایل بیش از حد مجاز است.");
  }
  return rows;
}

function csvDelimiter(source: string) {
  const header = source.split(/\r?\n/).find(line => line.trim() !== "") ?? "";
  const stripped = header.replace(/"(?:[^"]|"")*"/g, "");
  return [",", ";", "\t"].reduce((best, candidate) =>
    stripped.split(candidate).length > stripped.split(best).length ? candidate : best,
  );
}

export function readMenuCsv(source: string) {
  const delimiter = csvDelimiter(source);
  const rows: MenuImportFileRow[] = [];
  let line = 1, firstLine = 1, cell = "", cells: string[] = [], quoted = false, closedQuote = false;
  function finishCell() { cells.push(cell); cell = ""; closedQuote = false; }
  function finishRow() {
    finishCell();
    if (cells.some(value => value.trim() !== "")) rows.push({ line: firstLine, cells });
    cells = [];
  }

  for (let i = 0; i < source.length; i++) {
    let character = source[i];
    if (character === "\r") {
      if (source[i + 1] === "\n") i++;
      character = "\n";
    }
    if (quoted) {
      if (character === '"' && source[i + 1] === '"') { cell += '"'; i++; }
      else if (character === '"') { quoted = false; closedQuote = true; }
      else { cell += character; if (character === "\n") line++; }
    } else if (character === delimiter) finishCell();
    else if (character === "\n") { finishRow(); firstLine = ++line; }
    else if (character === '"' && !cell && !closedQuote) quoted = true;
    else if (closedQuote || character === '"') throw new Error(`قالب نقل‌قول در ردیف ${line} فایل CSV درست نیست.`);
    else cell += character;
  }
  if (quoted) throw new Error(`نقل‌قول ردیف ${firstLine} فایل CSV بسته نشده است.`);
  finishRow();
  return checkRows(rows);
}

const ZIP_XML_LIMIT = 1024 * 1024;
const invalidXlsx = () => new Error("ساختار فایل Excel معتبر نیست. فایل را به صورت ‎.xlsx‎ ذخیره کنید.");

function zipContents(buffer: ArrayBuffer) {
  if (buffer.byteLength < 22) throw invalidXlsx();
  const view = new DataView(buffer), bytes = new Uint8Array(buffer);
  let end = buffer.byteLength - 22;
  const minimum = Math.max(0, end - 65535);
  while (end >= minimum && (view.getUint32(end, true) !== 0x06054b50 || end + 22 + view.getUint16(end + 20, true) !== buffer.byteLength)) end--;
  if (end < minimum || view.getUint32(end + 4, true) !== 0) throw invalidXlsx();
  const entryCount = view.getUint16(end + 10, true), directory = view.getUint32(end + 16, true);
  if (entryCount > 128 || view.getUint16(end + 8, true) !== entryCount || directory + view.getUint32(end + 12, true) !== end) throw invalidXlsx();
  const entries = new Map<string, { flags: number; method: number; compressed: number; size: number; offset: number }>();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let index = directory;
  for (let n = 0; n < entryCount; n++) {
    if (index + 46 > end || view.getUint32(index, true) !== 0x02014b50) throw invalidXlsx();
    const startName = index + 46, endName = startName + view.getUint16(index + 28, true);
    const next = endName + view.getUint16(index + 30, true) + view.getUint16(index + 32, true);
    if (next > end) throw invalidXlsx();
    const name = decoder.decode(bytes.subarray(startName, endName));
    if (entries.has(name)) throw invalidXlsx();
    entries.set(name, { flags: view.getUint16(index + 8, true), method: view.getUint16(index + 10, true), compressed: view.getUint32(index + 20, true), size: view.getUint32(index + 24, true), offset: view.getUint32(index + 42, true) });
    index = next;
  }

  return async (name: string) => {
    const entry = entries.get(name);
    if (!entry) throw invalidXlsx();
    const { flags, method, compressed, size, offset } = entry;
    if ((flags & 1) || size > ZIP_XML_LIMIT || ![0, 8].includes(method) || offset + 30 > directory || view.getUint32(offset, true) !== 0x04034b50 || view.getUint16(offset + 8, true) !== method) throw invalidXlsx();
    const start = offset + 30 + view.getUint16(offset + 26, true) + view.getUint16(offset + 28, true);
    if (start + compressed > directory) throw invalidXlsx();
    if (method === 0) {
      if (compressed !== size) throw invalidXlsx();
      return decoder.decode(bytes.subarray(start, start + compressed));
    }
    const reader = new Blob([buffer.slice(start, start + compressed)]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
    let received = 0, text = "";
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        received += value.byteLength;
        if (received > size) throw invalidXlsx();
        text += decoder.decode(value, { stream: true });
      }
    } finally { await reader.cancel(); }
    if (received !== size) throw invalidXlsx();
    return text + decoder.decode();
  };
}

function xml(contents: string) {
  if (/<!DOCTYPE|<!ENTITY/i.test(contents)) throw invalidXlsx();
  const document = new DOMParser().parseFromString(contents, "application/xml");
  if (document.getElementsByTagNameNS("*", "parsererror").length) throw invalidXlsx();
  return document;
}

function worksheetPath(relationship: Element, folder: string) {
  if (relationship.getAttribute("TargetMode") === "External") throw invalidXlsx();
  const href = new URL(relationship.getAttribute("Target") ?? "", "https://worksheet.invalid/xl/workbook.xml");
  if (href.origin !== "https://worksheet.invalid" || !href.pathname.startsWith(folder) || !href.pathname.endsWith(".xml") || href.search || href.hash) throw invalidXlsx();
  return href.pathname.slice(1);
}

async function readXlsx(buffer: ArrayBuffer) {
  const readPart = zipContents(buffer);
  const workbook = xml(await readPart("xl/workbook.xml"));
  const sheet = workbook.getElementsByTagNameNS("*", "sheet")[0];
  const relationshipId = sheet && Array.from(sheet.attributes).find(attribute => attribute.localName === "id")?.value;
  const links = Array.from(xml(await readPart("xl/_rels/workbook.xml.rels")).getElementsByTagNameNS("*", "Relationship"));
  const firstWorksheet = links.find(link => link.getAttribute("Id") === relationshipId && link.getAttribute("Type")?.endsWith("/worksheet"));
  if (!firstWorksheet) throw invalidXlsx();
  const textNodes = (element: Element) => Array.from(element.getElementsByTagNameNS("*", "t"), node => node.textContent ?? "").join("");
  const shared = links.find(link => link.getAttribute("Type")?.endsWith("/sharedStrings"));
  const strings = shared ? Array.from(xml(await readPart(worksheetPath(shared, "/xl/"))).getElementsByTagNameNS("*", "si"), textNodes) : [];
  const data = xml(await readPart(worksheetPath(firstWorksheet, "/xl/worksheets/")));
  const rows: MenuImportFileRow[] = [];
  for (const [index, row] of Array.from(data.getElementsByTagNameNS("*", "row")).entries()) {
    const cells: string[] = [];
    let issue: string | undefined;
    for (const cell of Array.from(row.getElementsByTagNameNS("*", "c"))) {
      const type = cell.getAttribute("t"), value = cell.getElementsByTagNameNS("*", "v")[0]?.textContent ?? "";
      if (cell.getElementsByTagNameNS("*", "f").length || type === "e") issue = "فرمول یا خطای Excel در این ردیف وجود دارد. مقدار ثابت وارد کنید.";
      const text = type === "inlineStr" ? textNodes(cell) : type === "s" ? strings[Number(value)] : value;
      if (text === undefined) throw invalidXlsx();
      if (!text) continue;
      const ref = /^[A-Z]+/.exec(cell.getAttribute("r") ?? "")?.[0];
      const column = ref ? [...ref].reduce((number, letter) => number * 26 + letter.charCodeAt(0) - 64, 0) - 1 : cells.length;
      if (column >= MENU_IMPORT_COLUMN_LIMIT) throw new Error("تعداد ستون‌های فایل بیش از حد مجاز است.");
      cells[column] = text;
    }
    if (issue || cells.some(cell => cell.trim() !== "")) rows.push({ line: Number(row.getAttribute("r")) || index + 1, cells: Array.from(cells, cell => cell ?? ""), issue });
  }
  return checkRows(rows);
}

export async function readMenuImportFile(file: File) {
  if (!file.size || file.size > MENU_IMPORT_FILE_LIMIT) throw new Error("فایل باید کوچک‌تر از ۵۱۲ کیلوبایت باشد.");
  const extension = file.name.split(".").at(-1)?.toLowerCase();
  if (extension !== "csv" && extension !== "xlsx") throw new Error("فایل CSV یا Excel با پسوند ‎.xlsx‎ انتخاب کنید.");
  const data = await file.arrayBuffer();
  if (extension === "xlsx") return readXlsx(data);
  const bytes = new Uint8Array(data);
  const encoding = bytes[0] === 255 && bytes[1] === 254 ? "utf-16le" : bytes[0] === 254 && bytes[1] === 255 ? "utf-16be" : "utf-8";
  try { return readMenuCsv(new TextDecoder(encoding, { fatal: true }).decode(data)); }
  catch (error) {
    if (error instanceof TypeError) throw new Error("فایل CSV را با کدگذاری UTF-8 ذخیره کنید.");
    throw error;
  }
}
