import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, realpath, stat, open, rm } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { spawn } from "node:child_process";
import { isAbsolute, relative, resolve, join } from "node:path";

const magic = Buffer.from("MIZINOBACKUP1\n");
export function backupKey(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9+/]{43}=$/.test(value)) throw new Error("BACKUP_ENCRYPTION_KEY must be an independent 32-byte base64 key.");
  const key = Buffer.from(value, "base64"); if (key.length !== 32) throw new Error("Invalid backup key."); return key;
}
export function databaseIdentity(value) {
  const url = new URL(value); if (!["postgresql:", "postgres:"].includes(url.protocol) || !url.hostname || !url.pathname.slice(1)) throw new Error("Invalid PostgreSQL connection configuration.");
  return { host: url.hostname.toLowerCase().replace(/^localhost$/, "127.0.0.1"), port: url.port || "5432", database: decodeURIComponent(url.pathname.slice(1)), user: decodeURIComponent(url.username), password: decodeURIComponent(url.password), ssl: url.searchParams.get("sslmode") || "prefer" };
}
export function isolatedRestore(source, target, confirmed) {
  const a = databaseIdentity(source), b = databaseIdentity(target);
  if (!confirmed || !/^[a-zA-Z0-9_]+_restore_test$/.test(b.database) || a.database.toLowerCase() === b.database.toLowerCase()) throw new Error("Restore requires a separately named *_restore_test database and --confirm-isolated-restore.");
  return b;
}
function inside(root, path) { const r = relative(root, path); return r === "" || (!r.startsWith("..") && !isAbsolute(r)); }
export async function backupDirectory(value) {
  if (!value || !isAbsolute(value)) throw new Error("Set an absolute BACKUP_DIRECTORY outside the application/public tree.");
  const path = resolve(value), root = resolve(process.cwd());
  if (path.split(/[\\/]/).some(part => ["public", "public_html", "htdocs", "wwwroot"].includes(part.toLowerCase()))) throw new Error("Backup directory must not be in a web-served directory.");
  const testOnly = process.env.NODE_ENV === "test" && process.env.BACKUP_LOCAL_TEST === "1";
  if (inside(join(root, "public"), path) || (!testOnly && inside(root, path))) throw new Error("Backup directory must not be publicly served or committed.");
  await mkdir(path, { recursive: true, mode: 0o700 });
  const actual = await realpath(path);
  if (inside(await realpath(root), actual) && !testOnly) throw new Error("Backup directory resolves inside application tree.");
  if (inside(resolve(root, "public"), actual)) throw new Error("Unsafe backup path.");
  return actual;
}
export function postgresProcess(program, args, value) {
  if (!["pg_dump", "pg_restore", "psql"].includes(program)) throw new Error("Unsupported PostgreSQL program.");
  const db = databaseIdentity(value);
  const env = { ...process.env, PGHOST: db.host, PGPORT: db.port, PGDATABASE: db.database, PGUSER: db.user, PGPASSWORD: db.password, PGSSLMODE: db.ssl };
  let executable = process.env.PG_BIN_DIRECTORY ? join(process.env.PG_BIN_DIRECTORY, `${program}${process.platform === "win32" ? ".exe" : ""}`) : program;
  let commandArgs = args;
  if (process.env.PG_CONTAINER) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/.test(process.env.PG_CONTAINER) || !["127.0.0.1", "[::1]"].includes(db.host)) throw new Error("Container mode is only for an explicitly named local PostgreSQL container.");
    env.PGHOST = "127.0.0.1"; env.PGPORT = "5432";
    executable = process.env.PG_CONTAINER_ENGINE || "docker";
    if (!["docker", "podman"].includes(executable)) throw new Error("Unsupported container engine.");
    commandArgs = ["exec", "-i", ...["PGHOST", "PGPORT", "PGDATABASE", "PGUSER", "PGPASSWORD", "PGSSLMODE"].flatMap(name => ["--env", name]), process.env.PG_CONTAINER, program, ...args];
  }
  const child = spawn(executable, commandArgs, { env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  // Never print raw libpq stderr: it may include connection information.
  child.stderr.resume();
  const done = new Promise((resolve, reject) => { child.once("error", () => reject(new Error(`${program} could not start.`))); child.once("close", code => code === 0 ? resolve() : reject(new Error(`${program} failed; inspect protected operator logs.`))); });
  void done.catch(() => undefined);
  return { child, done };
}
export async function sqlScalar(url, sql) {
  const { child, done } = postgresProcess("psql", ["--no-psqlrc", "--tuples-only", "--no-align", "--set", "ON_ERROR_STOP=1", "--command", sql], url);
  let text = ""; child.stdout.on("data", bytes => { if (text.length < 4096) text += bytes.toString("utf8"); }); child.stdin.end(); await done; return text.trim();
}
export async function encryptStream(source, file, key) {
  const nonce = randomBytes(12), cipher = createCipheriv("aes-256-gcm", key, nonce);
  const destination = createWriteStream(file, { flags: "wx", mode: 0o600 });
  destination.write(Buffer.concat([magic, nonce]));
  await pipeline(source, cipher, destination, { end: false });
  await new Promise((resolve, reject) => { destination.once("error", reject); destination.end(cipher.getAuthTag(), resolve); });
}
export async function decryptBackup(file, output, key) {
  const info = await stat(file), headerLength = magic.length + 12;
  if (info.size < headerLength + 16) throw new Error("Backup is truncated.");
  const source = await open(file, "r"); const header = Buffer.alloc(headerLength), tag = Buffer.alloc(16);
  try { await source.read(header, 0, headerLength, 0); await source.read(tag, 0, 16, info.size - 16); } finally { await source.close(); }
  if (!header.subarray(0, magic.length).equals(magic)) throw new Error("Unsupported backup format.");
  const decipher = createDecipheriv("aes-256-gcm", key, header.subarray(magic.length)); decipher.setAuthTag(tag);
  try { await pipeline(createReadStream(file, { start: headerLength, end: info.size - 17 }), decipher, createWriteStream(output, { flags: "wx", mode: 0o600 })); }
  catch { await rm(output, { force: true }); throw new Error("Backup authentication/decryption failed; restore was not started."); }
}
export async function jobHeartbeat(name, runId, status, summary = {}) {
  const { PrismaClient } = await import("@prisma/client"); const db = new PrismaClient();
  try {
    if (status === "RUNNING") await db.operationalHeartbeat.upsert({ where: { name }, create: { name, runId, status, startedAt: new Date() }, update: { runId, status, startedAt: new Date(), finishedAt: null } });
    else await db.operationalHeartbeat.updateMany({ where: { name, runId }, data: { status, finishedAt: new Date(), ...(status === "OK" ? { lastSucceededAt: new Date() } : {}), summary } });
  } catch { console.warn("[backup] Monitoring heartbeat could not be stored."); } finally { await db.$disconnect(); }
}
export { randomUUID };
