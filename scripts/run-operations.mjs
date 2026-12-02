import "dotenv/config";
try {
  const secret = process.env.OPERATIONS_CRON_SECRET?.trim();
  if (!secret || secret.length < 32) throw new Error("Set OPERATIONS_CRON_SECRET (at least 32 characters).");
  const url = new URL("/api/cron/operations", process.env.AUTH_URL);
  if (url.username || url.password || (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))) throw new Error("AUTH_URL must use HTTPS (except localhost).");
  const response = await fetch(url, { method: "POST", headers: { Authorization: `Bearer ${secret}` }, redirect: "error", signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`Operations scan failed (HTTP ${response.status}).`);
  const { open, critical, expiredOrders } = await response.json(); console.log(JSON.stringify({ open, critical, expiredOrders }));
} catch (error) { console.error(error instanceof Error ? error.message : "Operations scan failed."); process.exitCode = 1; }
