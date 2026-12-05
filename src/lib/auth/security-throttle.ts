import { createHash } from "node:crypto";

import { prisma } from "@/lib/prisma";
import { clientIpFromHeaders } from "@/lib/rate-limit";

const loginWindowMs = 15 * 60_000;

function bucketKey(scope: string, identifier: string) {
  return createHash("sha256").update(JSON.stringify([scope, identifier])).digest("hex");
}

export async function claimSecurityAttempt(input: {
  scope: string;
  identifier: string;
  limit: number;
  windowMs: number;
  progressive?: boolean;
}) {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + input.windowMs);
  const key = bucketKey(input.scope, input.identifier);
  const stepMs = input.progressive ? 250 : 0;
  const result = await prisma.$queryRaw<{ attempts: number }[]>`
    INSERT INTO "SecurityThrottle" ("key", "attempts", "nextAttemptAt", "expiresAt")
    VALUES (${key}, 1, ${now}, ${expiresAt})
    ON CONFLICT ("key") DO UPDATE SET
      "attempts" = CASE WHEN "SecurityThrottle"."expiresAt" <= ${now}
        THEN 1 ELSE "SecurityThrottle"."attempts" + 1 END,
      "nextAttemptAt" = CASE WHEN "SecurityThrottle"."expiresAt" <= ${now}
        THEN ${now} ELSE ${now}::timestamp +
          (CAST(${stepMs} AS double precision) * POWER(2, LEAST("SecurityThrottle"."attempts", 8))) * INTERVAL '1 millisecond' END,
      "expiresAt" = CASE WHEN "SecurityThrottle"."expiresAt" <= ${now}
        THEN ${expiresAt} ELSE "SecurityThrottle"."expiresAt" END
    WHERE "SecurityThrottle"."expiresAt" <= ${now} OR
      ("SecurityThrottle"."attempts" < ${input.limit} AND "SecurityThrottle"."nextAttemptAt" <= ${now})
    RETURNING "attempts"`;
  return result.length === 1;
}

export async function allowPasswordAttempt(email: string, headers: Headers) {
  const ip = clientIpFromHeaders(headers);
  if (ip !== "unknown" && !await claimSecurityAttempt({ scope: "password-network", identifier: ip, limit: 45, windowMs: loginWindowMs })) return false;

  return claimSecurityAttempt({
    scope: "password-account", identifier: email, limit: 8, windowMs: loginWindowMs, progressive: true,
  });
}

export async function resetPasswordAttempts(email: string) {
  await prisma.securityThrottle.deleteMany({ where: { key: bucketKey("password-account", email) } });
}
