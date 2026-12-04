import assert from "node:assert/strict";
import test, { after } from "node:test";

import {
  extractThemeCustomCss,
  getPublicMenuBackgroundStyle,
  publicMenuBackgroundPatternOptions,
  sanitizeThemeCustomCss,
  serializeThemeCustomCss,
  servilaMenuColors,
} from "./theme-options";
import { buildPublicOrderUrl } from "./public-order";
import { checkRateLimit } from "./rate-limit";
import { acquireSseConnection } from "./sse-security";
import { tableSessionTimeoutDate } from "./table-sessions";

// The application intentionally keeps Redis connections open. A test worker
// must release its own client after its cases, without touching app clients.
after(async () => {
  const state = (globalThis as typeof globalThis & {
    securityRateLimitState?: { client?: ReturnType<typeof import("redis").createClient> };
  }).securityRateLimitState;
  if (state?.client?.isOpen) await state.client.quit();
});

test("stored custom CSS cannot terminate the style element", () => {
  const malicious = `body{color:red}</style><script>alert(1)</script><style>`;
  const sanitized = sanitizeThemeCustomCss(malicious);
  assert.equal(sanitized.includes("<"), false);
  assert.equal(sanitized.includes(">"), false);

  const legacyValue = `/*__MENU_THEME_META__{}*/\n${malicious}`;
  assert.equal(extractThemeCustomCss(legacyValue).customCss.includes("<"), false);

  const serialized = serializeThemeCustomCss(
    {
      cardStyle: "carded",
      colorMode: "light",
      layoutDensity: "default",
      radiusStyle: "soft",
    },
    malicious,
  );
  assert.equal(serialized.includes("<"), false);
});

test("ordinary custom CSS remains usable", () => {
  assert.equal(
    sanitizeThemeCustomCss(`.menu-card { color: #123456; }`),
    `.menu-card { color: #123456; }`,
  );
});

test("legacy theme metadata keeps its layout and defaults to no background pattern", () => {
  const legacy = '/*__MENU_THEME_META__{"cardStyle":"simple","colorMode":"dark"}*/\n.menu-card { color: #123456; }';
  const extracted = extractThemeCustomCss(legacy);
  assert.equal(extracted.appearance.cardStyle, "simple");
  assert.equal(extracted.appearance.colorMode, "dark");
  assert.equal(extracted.appearance.backgroundPattern, "none");
  assert.equal(extracted.customCss, ".menu-card { color: #123456; }");
});

test("all background patterns survive theme serialization without changing custom CSS", () => {
  const base = extractThemeCustomCss(null).appearance;
  for (const backgroundPattern of publicMenuBackgroundPatternOptions) {
    const css = ".menu-card { color: #123456; }";
    const saved = serializeThemeCustomCss({ ...base, backgroundPattern, cardStyle: "image-first" }, css);
    const loaded = extractThemeCustomCss(saved);
    assert.equal(loaded.appearance.backgroundPattern, backgroundPattern);
    assert.equal(loaded.appearance.cardStyle, "image-first");
    assert.equal(loaded.customCss, css);
    const style = getPublicMenuBackgroundStyle(backgroundPattern, "#123456");
    if (backgroundPattern === "none" || backgroundPattern === "dots") {
      assert.equal(style.backgroundImage.includes("url("), false);
    } else {
      assert.ok(style.backgroundImage.startsWith('url("data:image/svg+xml,'));
      const svg = decodeURIComponent(style.backgroundImage.slice('url("data:image/svg+xml,'.length, -2));
      assert.ok(svg.includes('stroke="#123456"'));
      assert.doesNotMatch(svg, /<script|<image|href=|onload=/i);
    }
  }
});

test("illustrated background patterns are distinct and reject markup in theme colors", () => {
  const patterns = ["grid", "diagonal", "rings"] as const;
  const images = patterns.map((pattern) => getPublicMenuBackgroundStyle(pattern, "#123456").backgroundImage);
  assert.equal(new Set(images).size, patterns.length);
  for (const pattern of patterns) {
    const style = getPublicMenuBackgroundStyle(pattern, '\"/><script>alert(1)</script>');
    const svg = decodeURIComponent(style.backgroundImage.slice('url("data:image/svg+xml,'.length, -2));
    assert.ok(svg.includes(`stroke="${servilaMenuColors.primaryColor}"`));
    assert.doesNotMatch(svg, /<script|alert\(/i);
  }
});

test("unrecognized stored background patterns cannot inject arbitrary CSS or image URLs", () => {
  const stored = '/*__MENU_THEME_META__{"backgroundPattern":"url(https://example.com/track)"}*/';
  const loaded = extractThemeCustomCss(stored);
  assert.equal(loaded.appearance.backgroundPattern, "none");
  assert.equal(getPublicMenuBackgroundStyle(loaded.appearance.backgroundPattern, "#123456").backgroundImage, "none");
});

test("public table URLs carry an opaque capability", () => {
  const token = "76e30dd9-8ec9-47a6-9d5a-206488052a34";
  const url = buildPublicOrderUrl("https://menu.example", "demo", token);
  assert.equal(url, `https://menu.example/m/demo/${token}`);
});

test("table session timeout is enforced at two hours", () => {
  const now = new Date("2026-08-21T12:00:00.000Z");
  assert.equal(
    tableSessionTimeoutDate(now).toISOString(),
    "2026-08-21T10:00:00.000Z",
  );
});

test("rate limits reject requests beyond their quota", async () => {
  const identifier = `test-${crypto.randomUUID()}`;
  assert.equal(
    (await checkRateLimit({ identifier, limit: 1, scope: "test", windowMs: 60_000 })).allowed,
    true,
  );
  assert.equal(
    (await checkRateLimit({ identifier, limit: 1, scope: "test", windowMs: 60_000 })).allowed,
    false,
  );
});

test("SSE quota is released when a connection closes", async () => {
  const userId = `user-${crypto.randomUUID()}`;
  const restaurantId = `restaurant-${crypto.randomUUID()}`;
  const connections = await Promise.all(
    Array.from({ length: 4 }, () => acquireSseConnection(userId, restaurantId)),
  );
  assert.equal(connections.every(Boolean), true);
  assert.equal(await acquireSseConnection(userId, restaurantId), null);
  await connections[0]?.release();
  const replacement = await acquireSseConnection(userId, restaurantId);
  assert.notEqual(replacement, null);
  await Promise.all(connections.slice(1).map((connection) => connection?.release()));
  await replacement?.release();
});
