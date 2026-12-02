// Node 22+. This sends only due campaigns, never bypassing consent or quotas.
import { loadEnvFile } from "node:process";
try { loadEnvFile(); } catch (error) { if (error.code !== "ENOENT") throw error; }
try {
  const secret = process.env.CUSTOMER_CAMPAIGN_CRON_SECRET?.trim();
  if (!secret || secret.length < 32) throw new Error("Set CUSTOMER_CAMPAIGN_CRON_SECRET (at least 32 characters).");
  const url = new URL("/api/cron/customer-campaigns", process.env.AUTH_URL);
  if (url.username || url.password || (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))) throw new Error("AUTH_URL must use HTTPS (except localhost).");
  const response = await fetch(url, { method: "POST", headers: { Authorization: `Bearer ${secret}` }, redirect: "error", signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`Campaign scan failed (HTTP ${response.status}).`);
  const body = await response.json();
  console.log(JSON.stringify(body.data));
} catch (error) {
  console.error(error instanceof Error ? error.message : "Campaign scan failed.");
  process.exitCode = 1;
}
