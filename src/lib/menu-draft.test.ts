import assert from "node:assert/strict";
import { test } from "node:test";

import { menuDraftImportRows, parseMenuDraft, uncertainMenuPriceLines } from "./menu-draft";

test("turns Persian headings and prices into rows, retaining text to review", () => {
  const rows = parseMenuDraft("نوشیدنی:\nاسپرسو ۱۲۰٬۰۰۰ تومان\nلاته ۱۸۰ ۰۰۰\n\n# دسر\nکیک شکلاتی");
  assert.deepEqual(rows, [
    { line: 2, name: "اسپرسو", category: "نوشیدنی", price: "۱۲۰٬۰۰۰", currency: "TOMAN" },
    { line: 3, name: "لاته", category: "نوشیدنی", price: "۱۸۰ ۰۰۰", currency: "" },
    { line: 6, name: "کیک شکلاتی", category: "دسر", price: "", currency: "" },
  ]);
  assert.deepEqual(menuDraftImportRows(rows).at(-1), { line: 4, cells: ["کیک شکلاتی", "دسر", "", ""] });
});

test("keeps source units and handles a price preceding the item", () => {
  assert.deepEqual(parseMenuDraft("۲۵۰٬۰۰۰ ریال چای\nBrownie | 3.50 USD", "کافه"), [
    { line: 1, name: "چای", category: "کافه", price: "۲۵۰٬۰۰۰", currency: "IRR" },
    { line: 2, name: "Brownie", category: "کافه", price: "3.50", currency: "USD" },
  ]);
});

test("refuses more source rows than the shared import allows", () => {
  assert.throws(() => parseMenuDraft(Array.from({ length: 251 }, () => "چای 100").join("\n")), /۲۵۰/);
});

test("leaves low-confidence photographed prices empty for manual correction", () => {
  const text = "اسپرسو + ۱۳۳ تومان\nلاته ۱۸۰,۰۰۰ تومان";
  const pricesToReview = uncertainMenuPriceLines([
    { text: "اسپرسو + ۱۳۳ تومان\n", words: [{ text: "۱۳۳", confidence: 45 }] },
    { text: "لاته ۱۸۰,۰۰۰ تومان\n", words: [{ text: "۱۸۰,۰۰۰", confidence: 85 }] },
  ]);
  assert.deepEqual(parseMenuDraft(text, "نوشیدنی", pricesToReview).map(row => row.price), ["", "۱۸۰,۰۰۰"]);
});
