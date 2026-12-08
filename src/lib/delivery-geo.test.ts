import assert from "node:assert/strict";
import test from "node:test";
import { deliveryPolygonSchema, insideDeliveryPolygon } from "./delivery-geo";
import { defaultRestaurantOperations, quoteDelivery } from "./restaurant-operation-options";

test("delivery polygons include edges, reject crossed boundaries and use stable zone priority", () => {
  const polygon = [{ lat: 35, lng: 51 }, { lat: 35, lng: 52 }, { lat: 36, lng: 52 }, { lat: 36, lng: 51 }];
  assert.ok(deliveryPolygonSchema.safeParse(polygon).success);
  assert.equal(deliveryPolygonSchema.safeParse([polygon[0], polygon[2], polygon[1], polygon[3]]).success, false);
  assert.equal(insideDeliveryPolygon({ lat: 35, lng: 51.5 }, polygon), true);
  assert.equal(insideDeliveryPolygon({ lat: 36.1, lng: 51.5 }, polygon), false);
  const base = { fulfillmentType: "DELIVERY", subtotal: 100_000, discount: 0 };
  const postal = { id: "postal", enabled: true, name: "کدپستی", priority: 0, etaMinutes: 30, postalPrefixes: ["1"], feeInCents: 10, minOrderInCents: 20 };
  const quote = (deliveryZones: ReturnType<typeof defaultRestaurantOperations>["deliveryZones"], point?: { lat: number; lng: number }) =>
    quoteDelivery({ ...defaultRestaurantOperations(), deliveryZones }, { ...base, zoneId: "postal", postalCode: "1234567890", point });
  assert.equal(quote([postal]).fee, 10);
  const first = { ...postal, id: "first", postalPrefixes: [], polygon, feeInCents: 100, priority: 5 };
  const preferred = { ...first, id: "preferred", priority: 10, feeInCents: 500 };
  assert.throws(() => quote([postal, first]), /نقطهٔ تحویل/);
  assert.throws(() => quote([postal, first], { lat: 40, lng: 51 }), /خارج از محدوده/);
  const exact = { lat: 35, lng: 51.5 };
  assert.deepEqual(quote([postal, first, preferred], exact).snapshot?.point, exact);
  assert.equal(quote([postal, first, preferred], exact).fee, 500);
});
