import "dotenv/config";
import { createReadStream } from "node:fs";
import { mkdtemp, rm, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname, basename } from "node:path";
import { pipeline } from "node:stream/promises";
import { backupKey, isolatedRestore, decryptBackup, postgresProcess, sqlScalar, jobHeartbeat, randomUUID } from "./backup-common.mjs";

const runId = randomUUID(); let temp;
try {
  isolatedRestore(process.env.DATABASE_URL, process.env.RESTORE_DATABASE_URL, process.argv.includes("--confirm-isolated-restore"));
  const file = process.argv.find(arg => arg.startsWith("--file="))?.slice(7);
  if (!file) throw new Error("Provide --file=/absolute/path/to/encrypted-backup.mizino.");
  const objects = await sqlScalar(process.env.RESTORE_DATABASE_URL, "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%' AND c.relkind IN ('r','v','m','S','p');");
  if (objects !== "0") throw new Error("Restore target is not empty; no cleanup or overwrite is permitted.");
  temp = await mkdtemp(join(tmpdir(), "mizino-restore-check-")); const dump = join(temp, "database.dump");
  // Authenticate the complete file before pg_restore sees any plaintext.
  await decryptBackup(file, dump, backupKey(process.env.BACKUP_ENCRYPTION_KEY));
  await jobHeartbeat("restore-check", runId, "RUNNING");
  const { child, done } = postgresProcess("pg_restore", ["--no-owner", "--no-privileges", "--exit-on-error", "--single-transaction", "--dbname", isolatedRestore(process.env.DATABASE_URL, process.env.RESTORE_DATABASE_URL, true).database], process.env.RESTORE_DATABASE_URL);
  child.stdout.resume();
  try { await Promise.all([pipeline(createReadStream(dump), child.stdin), done]); } catch (error) { child.kill(); throw error; }
  const required = await sqlScalar(process.env.RESTORE_DATABASE_URL, "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('Restaurant','orders','Payment','MenuItem','_prisma_migrations');");
  if (required !== "5") throw new Error("Restored database is missing required application tables.");
  await jobHeartbeat("restore-check", runId, "OK", { requiredTables: 5, authenticatedBackup: true });
  console.log(JSON.stringify({ success: true, requiredTables: 5, target: "isolated_restore_test" }));
} catch (error) {
  await jobHeartbeat("restore-check", runId, "FAILED");
  console.error(error instanceof Error && !error.message.includes("://") ? error.message : "Restore verification failed."); process.exitCode = 1;
} finally {
  if (temp) {
    const target = await realpath(temp), root = await realpath(tmpdir());
    if (dirname(target) !== root || !basename(target).startsWith("mizino-restore-check-")) throw new Error("Unsafe temporary cleanup target.");
    await rm(target, { recursive: true, force: true });
  }
}
