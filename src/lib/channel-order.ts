import "server-only";
import { createHash } from "node:crypto";
import { channels, channelInput, parseOrderFile } from "./channel-import";
import { prisma } from "./prisma";

export async function channelOrder(
  restaurantId: string,
  restaurantSlug: string,
  channel: string,
  reference: string,
  raw: string,
  deviceId?: string,
) {
  const parsed = channelInput.safeParse({ channel, reference });
  const rows = parseOrderFile(raw);
  if (!parsed.success || !rows) return null;
  const items = await prisma.menuItem.findMany({
    where: { restaurantId, isAvailable: true, category: { isActive: true }, slug: { in: rows.map((i) => i.slug) } },
    select: { id: true, slug: true, name: true, priceInCents: true },
  });
  const mapped = rows.map((row) => ({ ...row, item: items.find((i) => i.slug === row.slug) }));
  if (mapped.some((line) => !line.item || line.item.priceInCents !== line.expectedUnitPriceInCents)) return null;
  const identity = JSON.stringify([
    restaurantId,
    parsed.data.channel,
    parsed.data.reference,
    ...(deviceId ? [deviceId] : []),
  ]);
  const id = createHash("sha256").update(identity).digest("hex").slice(0, 32);
  const form = new FormData();
  form.set("restaurantSlug", restaurantSlug);
  form.set(
    "idempotencyKey",
    [id.slice(0, 8), id.slice(8, 12), id.slice(12, 16), id.slice(16, 20), id.slice(20)].join("-"),
  );
  form.set("fulfillmentType", "TAKEAWAY");
  form.set("paymentMethod", "UNPAID");
  form.set("note", channels[parsed.data.channel] + " · " + parsed.data.reference);
  form.set(
    "cart",
    JSON.stringify(
      mapped.map((line) => ({
        id: line.item!.id,
        quantity: line.quantity,
        expectedUnitPriceInCents: line.expectedUnitPriceInCents,
      })),
    ),
  );
  return {
    form,
    lines: mapped.map((line) => line.item!.name + " × " + line.quantity),
    fingerprint:
      "channel:" +
      (deviceId ? deviceId + ":" : "") +
      createHash("sha256")
        .update(JSON.stringify([identity, rows]))
        .digest("hex"),
  };
}
