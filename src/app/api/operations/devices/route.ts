import { deviceExchange, callerEvent } from "@/lib/device-jobs";
import { channelExchange } from "@/lib/channel-exchange";
import { opaqueTokenPattern } from "@/lib/auth/security-token";
import { checkRateLimit } from "@/lib/rate-limit";
import { z } from "zod";
import { AppError } from "@/lib/errors";
export const runtime = "nodejs";
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
export async function POST(request: Request) {
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!opaqueTokenPattern.test(token)) return json({ error: "unauthorized" }, 401);
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json" || !request.body)
    return json({ error: "json_required" }, 400);
  try {
    if (!(await checkRateLimit({ identifier: token, scope: "device", limit: 420, windowMs: 60000 })).allowed)
      return json({ error: "slow_down" }, 429);
    const reader = request.body.getReader();
    let size = 0;
    const chunks: Uint8Array[] = [];
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > 32768) {
        await reader.cancel();
        return json({ error: "too_large" }, 413);
      }
      chunks.push(chunk.value);
    }
    const raw = JSON.parse(Buffer.concat(chunks).toString());
    if (raw?.op === "call") return json(await callerEvent(token, raw));
    if (["create", "status", "cancel"].includes(raw?.op)) return json(await channelExchange(token, raw));
    return json(await deviceExchange(token, raw));
  } catch (error) {
    if (error instanceof z.ZodError || error instanceof SyntaxError) return json({ error: "bad_request" }, 400);
    if (error instanceof AppError) return json({ error: "request_refused" }, 409);
    return json({ error: "check_status" }, 503);
  }
}
