import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { compare } from "bcryptjs";
import { prisma } from "../prisma";
import { requestReset, completeReset } from "./account-recovery";
import { hashOpaqueToken } from "./security-token";
test(
  "recovery only mails verified users and atomically consumes a valid link",
  { skip: process.env.OPERATIONS_DB_TESTS !== "1" },
  async () => {
    const database = new URL(process.env.DATABASE_URL!);
    assert.equal(database.host, "127.0.0.1:15432");
    assert.match(database.pathname, /test$/);
    process.env.APP_URL = "https://app.example.invalid";
    const email = randomUUID() + "@example.invalid",
      messages: string[] = [];
    const send = async (to: string, link: string) => {
      assert.equal(to, email);
      assert.equal(new URL(link).origin, process.env.APP_URL);
      messages.push(new URL(link).hash.slice(1));
    };
    const password = "New-Test-Pass-42";
    await requestReset(email, send);
    await prisma.user.create({ data: { email, passwordHash: "old" } });
    try {
      await requestReset(email, send);
      await prisma.user.update({ where: { email }, data: { role: "SUPER_ADMIN", emailVerified: new Date() } });
      await requestReset(email, send);
      assert.equal(messages.length, 0);
      await prisma.user.update({ where: { email }, data: { role: "USER" } });
      await requestReset(email, send);
      await requestReset(email, send);
      assert.equal(messages.length, 1);
      const row = await prisma.user.findUniqueOrThrow({ where: { email } });
      assert.equal(row.resetTokenHash, hashOpaqueToken(messages[0]));
      await prisma.user.update({ where: { email }, data: { resetExpiresAt: new Date(0), resetRequestedAt: null } });
      assert.equal(await completeReset(messages[0], password), false);
      await requestReset(email, send);
      assert.equal(await completeReset(messages[1], "short"), false);
      const attempts = await Promise.all([completeReset(messages[1], password), completeReset(messages[1], password)]);
      assert.equal(attempts.filter(Boolean).length, 1);
      assert.equal(await completeReset(messages[1], password), false);
      const saved = await prisma.user.findUniqueOrThrow({ where: { email } });
      assert.equal(saved.sessionVersion, 1);
      assert.equal(saved.resetTokenHash, null);
      assert.ok(await compare(password, saved.passwordHash!));
    } finally {
      await prisma.user.delete({ where: { email } });
      await prisma.$disconnect();
    }
  },
);
