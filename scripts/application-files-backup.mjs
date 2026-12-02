import "dotenv/config";
import { spawn } from "node:child_process";
import { stat, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { backupKey, backupDirectory, encryptStream, randomUUID } from "./backup-common.mjs";

// Optional complement to database-backup: only recovery configuration and
// uploaded assets, never node_modules/.git or unrelated directories.
let partial;
try {
  const directory = await backupDirectory(process.env.BACKUP_DIRECTORY), key = backupKey(process.env.BACKUP_ENCRYPTION_KEY);
  const files = [];
  for (const path of [".env", ".env.local", "public/uploads"]) if (await stat(path).then(() => true, () => false)) files.push(path);
  if (!files.length) throw new Error("No application recovery files were found.");
  const filename = `application-files-${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID()}.mizino`;
  partial = join(directory, `${filename}.partial`);
  const child = spawn("tar", ["-cf", "-", "--", ...files], { cwd: process.cwd(), windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  child.stderr.resume();
  const done = new Promise((resolve, reject) => { child.once("error", () => reject(new Error("Archive tool could not start."))); child.once("close", code => code === 0 ? resolve() : reject(new Error("Application archive did not complete."))); });
  try { await Promise.all([encryptStream(child.stdout, partial, key), done]); } catch (error) { child.kill(); throw error; }
  await rename(partial, join(directory, filename)); partial = undefined;
  console.log(JSON.stringify({ success: true, file: filename, encrypted: true, included: files }));
} catch {
  if (partial) await rm(partial, { force: true }).catch(() => undefined);
  console.error("Encrypted application-files backup failed; source files were not modified."); process.exitCode = 1;
}
