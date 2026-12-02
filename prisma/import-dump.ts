import { Prisma, PrismaClient } from "@prisma/client";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const prisma = new PrismaClient();

type CopyBlock = {
  tableName: string;
  tableSql: string;
  columns: string[];
  rows: string[];
};

const DATA_FILE = process.env.DATABASE_DUMP_PATH || join(process.cwd(), "prisma", "seed-dump.sql");
const BATCH_SIZE = 100;
const SKIPPED_TABLES = new Set(["_prisma_migrations"]);

const IMPORT_ORDER = [
  "PlatformSetting",
  "PlatformSmsConfig",
  "User",
  "SubscriptionPlan",
  "Restaurant",
  "ThemeSetting",
  "RestaurantPaymentSetting",
  "RestaurantSmsSetting",
  "RestaurantUser",
  "Category",
  "MenuItem",
  "restaurant_tables",
  "table_sessions",
  "orders",
  "OrderItem",
  "Subscription",
  "Payment",
  "Notification",
  "WaiterRequest",
  "waiter_requests",
  "SmsDeliveryLog",
  "AuditLog",
];
const IMPORT_TABLES = new Set(IMPORT_ORDER);
const SQL_IDENTIFIER_PATTERN = /^(?:[A-Za-z_][A-Za-z0-9_]*|"[A-Za-z_][A-Za-z0-9_]*")$/;

function normalizeTableName(tableSql: string) {
  if (tableSql.startsWith('"') && tableSql.endsWith('"')) {
    return tableSql.slice(1, -1).replace(/""/g, '"');
  }
  return tableSql;
}

function splitSqlList(input: string) {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    const next = input[i + 1];

    if (char === '"') {
      current += char;
      if (inQuotes && next === '"') {
        current += next;
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (char === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
      continue;
    }

    current += char;
  }

  if (current.trim()) result.push(current.trim());
  return result;
}

function parseCopyBlocks(sql: string) {
  const lines = sql.replace(/^\uFEFF/, "").split(/\r?\n/);
  const blocks: CopyBlock[] = [];
  let active: CopyBlock | null = null;

  for (const line of lines) {
    if (!active) {
      const match = line.match(/^COPY public\.((?:"[^"]+")|[A-Za-z_][A-Za-z0-9_]*) \((.*)\) FROM stdin;$/);
      if (!match) continue;

      const [, tableSql, columnsSql] = match;
      const tableName = normalizeTableName(tableSql);
      const columns = splitSqlList(columnsSql);
      if (
        !IMPORT_TABLES.has(tableName) ||
        !SQL_IDENTIFIER_PATTERN.test(tableSql) ||
        columns.length === 0 ||
        columns.some((column) => !SQL_IDENTIFIER_PATTERN.test(column))
      ) {
        throw new Error(`Unsafe or unknown COPY target: ${tableName}`);
      }

      active = {
        tableName,
        tableSql,
        columns,
        rows: [],
      };
      continue;
    }

    if (line === "\\.") {
      blocks.push(active);
      active = null;
      continue;
    }

    active.rows.push(line);
  }

  if (active) {
    throw new Error(`Unclosed COPY block for ${active.tableName}`);
  }

  return blocks.filter((block) => !SKIPPED_TABLES.has(block.tableName));
}

function decodeCopyValue(value: string) {
  if (value === "\\N") return null;

  let decoded = "";
  for (let i = 0; i < value.length; i += 1) {
    const char = value[i];
    if (char !== "\\") {
      decoded += char;
      continue;
    }

    const next = value[i + 1];
    if (!next) {
      decoded += "\\";
      continue;
    }

    i += 1;
    if (next === "b") decoded += "\b";
    else if (next === "f") decoded += "\f";
    else if (next === "n") decoded += "\n";
    else if (next === "r") decoded += "\r";
    else if (next === "t") decoded += "\t";
    else if (next === "v") decoded += "\v";
    else decoded += next;
  }

  return decoded;
}

function sqlValue(value: string | null) {
  if (value === null) return "NULL";
  return `'${value.replace(/\u0000/g, "").replace(/'/g, "''")}'`;
}

function rowToSqlTuple(row: string, block: CopyBlock) {
  const values = row.split("\t").map(decodeCopyValue);
  if (values.length !== block.columns.length) {
    throw new Error(
      `Column mismatch in ${block.tableName}: expected ${block.columns.length}, got ${values.length}`,
    );
  }
  return `(${values.map(sqlValue).join(", ")})`;
}

function sortBlocks(blocks: CopyBlock[]) {
  return [...blocks].sort((a, b) => {
    const aIndex = IMPORT_ORDER.indexOf(a.tableName);
    const bIndex = IMPORT_ORDER.indexOf(b.tableName);
    const normalizedA = aIndex === -1 ? Number.MAX_SAFE_INTEGER : aIndex;
    const normalizedB = bIndex === -1 ? Number.MAX_SAFE_INTEGER : bIndex;
    if (normalizedA !== normalizedB) return normalizedA - normalizedB;
    return a.tableName.localeCompare(b.tableName);
  });
}

async function truncateImportedTables(tx: Prisma.TransactionClient, blocks: CopyBlock[]) {
  const tables = blocks.map((block) => `public.${block.tableSql}`);
  if (!tables.length) return;
  await tx.$executeRawUnsafe(`TRUNCATE TABLE ${tables.join(", ")} RESTART IDENTITY CASCADE`);
}

async function findNonEmptyImportedTables(blocks: CopyBlock[]) {
  const nonEmptyTables: Array<{ tableName: string; count: number }> = [];

  for (const block of blocks) {
    const rows = await prisma.$queryRawUnsafe<Array<{ count: number }>>(
      `SELECT count(*)::int AS count FROM public.${block.tableSql}`,
    );
    const count = Number(rows[0]?.count ?? 0);
    if (count > 0) nonEmptyTables.push({ tableName: block.tableName, count });
  }

  return nonEmptyTables;
}

function buildNonEmptyDatabaseMessage(nonEmptyTables: Array<{ tableName: string; count: number }>) {
  const sample = nonEmptyTables
    .slice(0, 8)
    .map((table) => `${table.tableName}=${table.count}`)
    .join(", ");

  return [
    "Dump import stopped because the target database is not empty.",
    "This dump must be imported into a clean/replaced database so exported ids and foreign keys stay consistent.",
    sample ? `Non-empty tables: ${sample}` : undefined,
    "Run this if you want to replace current local data with the dump:",
    "npm run db:import:dump:replace",
    "Or set IMPORT_DUMP_TRUNCATE=true before running db:import:dump.",
  ]
    .filter(Boolean)
    .join("\n");
}
async function importBlock(tx: Prisma.TransactionClient, block: CopyBlock) {
  if (!block.rows.length) return 0;

  const columnsSql = block.columns.join(", ");
  let imported = 0;

  for (let index = 0; index < block.rows.length; index += BATCH_SIZE) {
    const batch = block.rows.slice(index, index + BATCH_SIZE);
    const valuesSql = batch.map((row) => rowToSqlTuple(row, block)).join(",\n");
    await tx.$executeRawUnsafe(
      `INSERT INTO public.${block.tableSql} (${columnsSql}) VALUES ${valuesSql} ON CONFLICT DO NOTHING`,
    );
    imported += batch.length;
  }

  return imported;
}

async function main() {
  if (!existsSync(DATA_FILE)) {
    throw new Error(`Dump data file not found: ${DATA_FILE}`);
  }

  const sql = readFileSync(DATA_FILE, "utf8");
  const blocks = sortBlocks(parseCopyBlocks(sql));
  const truncateFirst = process.env.IMPORT_DUMP_TRUNCATE === "true" || process.argv.includes("--replace");

  if (!truncateFirst) {
    const nonEmptyTables = await findNonEmptyImportedTables(blocks);
    if (nonEmptyTables.length) throw new Error(buildNonEmptyDatabaseMessage(nonEmptyTables));
  }

  const result = await prisma.$transaction(
    async (tx) => {
      if (truncateFirst) await truncateImportedTables(tx, blocks);

      const importedTables: Record<string, number> = {};
      for (const block of blocks) {
        importedTables[block.tableName] = await importBlock(tx, block);
      }

      return importedTables;
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      maxWait: 10_000,
      timeout: 120_000,
    },
  );

  console.log(
    JSON.stringify(
      {
        imported: true,
        truncateFirst,
        source: DATA_FILE,
        tables: result,
      },
      null,
      2,
    ),
  );
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
