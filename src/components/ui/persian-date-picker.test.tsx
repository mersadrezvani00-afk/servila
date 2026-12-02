import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PersianDatePicker } from "./persian-date-picker";

test("date picker renders Persian text but submits the existing ISO field", () => {
  const html = renderToStaticMarkup(<PersianDatePicker name="birthday" defaultValue="1991-03-21" theme="menu" />);
  assert.match(html, /<input(?=[^>]*name="birthday")(?=[^>]*type="hidden")(?=[^>]*value="1991-03-21")[^>]*>/);
  assert.match(html, /value="۱۳۷۰\/۰۱\/۰۱"/);
  assert.match(html, /role="combobox"/);
  assert.match(html, /data-theme="menu"/);
  assert.doesNotMatch(html, /type="date"|<dialog/);
});

test("required, disabled and readonly behaviors survive server rendering", () => {
  const required = renderToStaticMarkup(<PersianDatePicker name="expires" required />);
  assert.match(required, /required=""/);
  const readonly = renderToStaticMarkup(<PersianDatePicker name="birthday" defaultValue="1991-03-21" readOnly />);
  assert.match(readonly, /readOnly=""/);
  assert.match(readonly, /<input(?=[^>]*name="birthday")(?=[^>]*type="hidden")(?=[^>]*value="1991-03-21")[^>]*>/);
  assert.match(readonly, /<button[^>]*disabled=""/);
  const disabled = renderToStaticMarkup(<PersianDatePicker name="from" disabled />);
  assert.match(disabled, /<input(?=[^>]*name="from")(?=[^>]*type="hidden")(?=[^>]*disabled="")[^>]*>/);
});
