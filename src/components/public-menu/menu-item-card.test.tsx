import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { MenuItemCard, type MenuItemCardAppearance } from "./menu-item-card";
import { publicMenuCardStyleOptions } from "../../lib/theme-options";

const appearance: MenuItemCardAppearance = {
  surface: "#fafafa", text: "#111111", mutedText: "#666666",
  primary: "#e75c00", accent: "#e75c00", border: "#eeeeee", radius: "12px", spacing: 18,
};
const item = { name: "اسپرسو", description: "قهوه تازه", imageUrl: "/uploads/images/coffee.png", isFeatured: true };

for (const cardStyle of publicMenuCardStyleOptions) {
  test(`${cardStyle}: displays the supplied image, price and cart controls`, () => {
    const html = renderToStaticMarkup(
      <MenuItemCard item={item} appearance={appearance} cardStyle={cardStyle} price="۱۲۰٬۰۰۰ تومان">
        <button type="button">افزودن</button>
      </MenuItemCard>,
    );
    assert.equal((html.match(/<img /g) ?? []).length, 1);
    assert.ok(html.includes(`src="${item.imageUrl}"`));
    assert.ok(html.includes(`alt="${item.name}"`));
    assert.ok(html.includes(item.description));
    assert.ok(html.includes("۱۲۰٬۰۰۰ تومان"));
    assert.ok(html.includes('<button type="button">افزودن</button>'));
  });

  test(`${cardStyle}: an item without an image has no media placeholder or order controls in view-only mode`, () => {
    for (const imageUrl of [null, ""]) {
      const html = renderToStaticMarkup(
        <MenuItemCard item={{ ...item, imageUrl }} appearance={appearance} cardStyle={cardStyle} price="۱۲۰٬۰۰۰ تومان" />,
      );
      assert.doesNotMatch(html, /<img|<button|aspect-|min-height:160/);
      assert.ok(html.includes(item.name));
      assert.ok(html.includes("۱۲۰٬۰۰۰ تومان"));
    }
  });
}
