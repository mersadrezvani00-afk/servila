import "dotenv/config";
import { rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { backupKey, backupDirectory, databaseIdentity, encryptStream, postgresProcess, jobHeartbeat, randomUUID } from "./backup-common.mjs";

const runId = randomUUID(); let partial;
try {
  databaseIdentity(process.env.DATABASE_URL);
  const key = backupKey(process.env.BACKUP_ENCRYPTION_KEY), directory = await backupDirectory(process.env.BACKUP_DIRECTORY);
  const filename = `database-${new Date().toISOString().replace(/[:.]/g, "-")}-${runId}.mizino`;
  partial = join(directory, `${filename}.partial`);
  await jobHeartbeat("backup", runId, "RUNNING");
  const { child, done } = postgresProcess("pg_dump", ["--format=custom", "--no-owner", "--no-privileges"], process.env.DATABASE_URL);
  child.stdin.end();
  try { await Promise.all([encryptStream(child.stdout, partial, key), done]); } catch (error) { child.kill(); throw error; }
  await rename(partial, join(directory, filename)); partial = undefined;
  await jobHeartbeat("backup", runId, "OK", { encrypted: true });
  console.log(JSON.stringify({ success: true, file: filename, encrypted: true }));
} catch (error) {
  if (partial) await rm(partial, { force: true }).catch(() => undefined);
  await jobHeartbeat("backup", runId, "FAILED");
  console.error(error instanceof Error && !error.message.includes("://") ? error.message : "Backup failed."); process.exitCode = 1;
}
