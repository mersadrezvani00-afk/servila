import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { credentialStamp, issueStaffToken, STAFF_TOKEN_SECONDS, verifyStaffToken } from "./tokens";

test("app tokens bind user, restaurant and current credential; reject tampering, other purpose and expiry", () => {
  const previous = process.env.STAFF_APP_TOKEN_SECRET;
  process.env.STAFF_APP_TOKEN_SECRET = "unit-test-only-app-secret-with-at-least-32-characters";
  const now = Date.UTC(2026, 0, 1);
  try {
    const token = issueStaffToken("cmqtdqap60000c1u0szdw1c57", "cmqtdqap60001c1u0szdw1c58", "password-hash", now);
    const claims = verifyStaffToken(token.accessToken, now);
    assert.equal(claims.sub, "cmqtdqap60000c1u0szdw1c57");
    assert.equal(claims.rid, "cmqtdqap60001c1u0szdw1c58");
    assert.equal(claims.stamp, credentialStamp("password-hash"));
    assert.notEqual(claims.stamp, credentialStamp("new-password-hash"));
    assert.equal(Date.parse(token.expiresAt), now + STAFF_TOKEN_SECONDS * 1000);
    assert.throws(() => verifyStaffToken(token.accessToken, now + STAFF_TOKEN_SECONDS * 1000));
    assert.throws(() => verifyStaffToken(token.accessToken, now - 31_000));
    const [header, payload] = token.accessToken.split(".");
    assert.throws(() => verifyStaffToken(`${header}.${payload.slice(0, -1)}A.${token.accessToken.split(".")[2]}`, now));
    const input = `${header}.${payload}`;
    const genericSignature = createHmac("sha256", process.env.STAFF_APP_TOKEN_SECRET).update(input).digest("base64url");
    assert.throws(() => verifyStaffToken(`${input}.${genericSignature}`, now));
    for (const malformed of ["", "Bearer x", "a.b.c", "x".repeat(2001)]) assert.throws(() => verifyStaffToken(malformed, now));
    process.env.STAFF_APP_TOKEN_SECRET = "another-test-key-of-at-least-32-characters";
    assert.throws(() => verifyStaffToken(token.accessToken, now));
    process.env.STAFF_APP_TOKEN_SECRET = "short";
    assert.throws(() => issueStaffToken(claims.sub, claims.rid, "hash", now));
  } finally {
    if (previous === undefined) delete process.env.STAFF_APP_TOKEN_SECRET;
    else process.env.STAFF_APP_TOKEN_SECRET = previous;
  }
});
