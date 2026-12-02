import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { menuCopy, menuMoney, menuUrlInLanguage } from "./guest-menu-copy";
import { approvedMenuTexts, secondaryMenuLanguage, sourceMenuTexts } from "./menu-translations";

test("approval applies to unchanged source fields and identities without leaking drafts", () => {
  const id = randomUUID(), first = randomUUID(), added = randomUUID();
  const source = {
    name: "خوراک آزمایشی", description: "توضیح قبلی",
    groups: { [id]: { name: "سس", options: { [first]: "سس گوجه" } } },
  };
  const saved = { en: { draft: { name: "Unreviewed" }, published: {
    source, texts: { name: "Test dish", description: "Reviewed", groups: { [id]: { name: "Sauce", options: { [first]: "Tomato sauce" } } } },
  } } };
  const current = {
    ...source, description: "توضیح تازه", groups: { [id]: { name: "چاشنی", options: { [first]: "سس گوجه", [added]: "سس سبز" } } },
  };
  assert.deepEqual(approvedMenuTexts(saved, "en", current), { name: "Test dish", groups: { [id]: { options: { [first]: "Tomato sauce" } } } });
  assert.equal(approvedMenuTexts(saved, "ar", current), undefined);
  assert.equal(approvedMenuTexts({ en: { draft: { name: "Unreviewed" }, published: null } }, "en", source), undefined);
  assert.deepEqual(sourceMenuTexts({ name: "منو", description: null }), { name: "منو" });
});

test("guest language navigation preserves context and price amounts", () => {
  const path = "/m/fixture/main?skipTable=1&table=fixture-token#section";
  const english = menuUrlInLanguage(path, "en");
  assert.equal(english, "/m/fixture/main?skipTable=1&table=fixture-token&lang=en#section");
  assert.equal(menuUrlInLanguage(english, "fa"), path);
  assert.equal(secondaryMenuLanguage("en"), "en");
  assert.equal(secondaryMenuLanguage("de"), undefined);
  assert.equal(menuMoney(128_500, "TOMAN", "en", "fa-IR"), "128,500 toman");
  assert.equal(menuMoney(128_500, "TOMAN", "fa", "fa-IR"), "۱۲۸٬۵۰۰ تومان");
  assert.equal(menuCopy("ar", "سبد سفارش"), "سلة الطلب");
});
