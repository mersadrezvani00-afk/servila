import { randomUUID } from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../prisma";
import { sendProfileCode, confirmProfileEmail } from "./profile-email";
import { requestReset } from "./account-recovery";

test(
  "staff can verify their own profile before password recovery",
  { skip: process.env.OPERATIONS_DB_TESTS !== "1" },
  async () => {
    const db = new URL(process.env.DATABASE_URL!);
    assert.equal(db.host, "127.0.0.1:15432");
    assert.match(db.pathname, /test$/);
    process.env.APP_URL = "https://qa.example.invalid";
    process.env.AUTH_SECRET = randomUUID();
    const email = randomUUID() + "@example.invalid";
    const user = await prisma.user.create({
      data: { email, passwordHash: "fixture" },
      select: { id: true, email: true, sessionVersion: true },
    });
    try {
      let code = "";
      assert.ok(
        await sendProfileCode(user, async (to, value) => {
          assert.equal(to, email);
          code = value;
        }),
      );
      assert.equal(await confirmProfileEmail({ ...user, email: "other@example.invalid" }, code), false);
      assert.ok(await confirmProfileEmail(user, code));
      assert.equal(await confirmProfileEmail(user, code), false);
      let sent = false;
      await requestReset(email, async () => {
        sent = true;
      });
      assert.ok(sent);
    } finally {
      await prisma.user.delete({ where: { id: user.id } });
      await prisma.$disconnect();
    }
  },
);
