import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, writeFile, rm, realpath } from "node:fs/promises";
import { Readable } from "node:stream";
import { tmpdir } from "node:os";
import { join, basename, dirname } from "node:path";
import { backupKey, databaseIdentity, isolatedRestore, backupDirectory, encryptStream, decryptBackup } from "./backup-common.mjs";

test("backup key and restore destinations fail closed; credentials never become shell arguments", async () => {
  const key = randomBytes(32).toString("base64"); assert.equal(backupKey(key).length, 32);
  for (const invalid of [undefined, "short", "a".repeat(32), randomBytes(16).toString("base64")]) assert.throws(() => backupKey(invalid));
  const source = "postgresql://test:p%40ss@localhost:15432/source?sslmode=require";
  assert.equal(databaseIdentity(source).password, "p@ss"); assert.equal(databaseIdentity(source).ssl, "require");
  assert.throws(() => isolatedRestore(source, source, true));
  assert.throws(() => isolatedRestore(source, "postgresql://test:x@localhost/prod", true));
  assert.throws(() => isolatedRestore(source, "postgresql://test:x@localhost/scratch_restore_test", false));
  assert.equal(isolatedRestore(source, "postgresql://test:x@localhost/scratch_restore_test", true).database, "scratch_restore_test");
  await assert.rejects(() => backupDirectory("relative/path"));
  await assert.rejects(() => backupDirectory(join(process.cwd(), "public", "backups")));
});

test("encrypted backups authenticate complete content before any restore; tampering and wrong keys fail", async () => {
  const directory = await mkdtemp(join(tmpdir(), "mizino-backup-test-"));
  try {
    const key = randomBytes(32), data = Buffer.concat([Buffer.from("PRIVATE_TEST_DB_CONTENT"), randomBytes(256000)]);
    const file = join(directory, "sample.mizino"), output = join(directory, "restored.dump");
    await encryptStream(Readable.from([data]), file, key);
    const encrypted = await readFile(file); assert.equal(encrypted.includes(Buffer.from("PRIVATE_TEST_DB_CONTENT")), false);
    await decryptBackup(file, output, key); assert.deepEqual(await readFile(output), data);
    await assert.rejects(() => decryptBackup(file, join(directory, "wrong.dump"), randomBytes(32)), /authentication/);
    encrypted[50] ^= 1; const corrupted = join(directory, "corrupted.mizino"); await writeFile(corrupted, encrypted);
    await assert.rejects(() => decryptBackup(corrupted, join(directory, "corrupt.dump"), key), /authentication/);
    const truncated = join(directory, "truncated.mizino"); await writeFile(truncated, encrypted.subarray(0, 8));
    await assert.rejects(() => decryptBackup(truncated, join(directory, "truncated.dump"), key), /truncated/);
  } finally {
    const target = await realpath(directory), root = await realpath(tmpdir());
    assert.equal(dirname(target), root); assert(basename(target).startsWith("mizino-backup-test-")); await rm(target, { recursive: true, force: true });
  }
});
