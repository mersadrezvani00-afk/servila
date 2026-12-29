import "server-only";
import { z } from "zod";
import { withPaymentTransaction } from "./payments/order-hold";
import { ownedAccountingBranches } from "./branch-accounting";
import { assertRestaurantPlanFeature } from "./plan-features";
import { customerError } from "./customer-auth";
import { quantityMilliSchema } from "./inventory-options";

const inputSchema = z.object({
  kind: z.enum(["PURCHASE", "TRANSFER_OUT", "WASTE"]),
  resourceId: z.cuid(),
  quantityMilli: quantityMilliSchema,
  documentRef: z.string().trim().min(1).max(64),
  supplier: z.string().trim().max(100).optional(),
  destinationId: z.string().optional(),
  destinationWarehouse: z.string().trim().max(50).optional(),
  unitCost: z.number().int().positive().max(2147483647).optional(),
});
export function recordStockDocument(actorUserId: string, restaurantId: string, raw: z.input<typeof inputSchema>) {
  const parsed = inputSchema.safeParse(raw);
  if (!parsed.success) throw customerError("شماره سند، قلم و مقدار مثبت را بررسی کنید.");
  const { kind, resourceId, quantityMilli, documentRef, supplier, destinationId, unitCost } = parsed.data;
  const purchase = kind === "PURCHASE",
    transfer = kind === "TRANSFER_OUT";
  if (purchase && (!supplier || !unitCost)) throw customerError("نام تأمین‌کننده و قیمت خرید لازم است.");
  return withPaymentTransaction(async (tx) => {
    const branches = await ownedAccountingBranches(actorUserId, tx);
    const source = branches.find((b) => b.id === restaurantId);
    const destination = transfer ? branches.find((b) => b.id === destinationId) : null;
    if (!source || (transfer && (!destination || destination.currency !== source.currency)))
      throw customerError("دسترسی یا ارز شعبه معتبر نیست.", 403);
    await assertRestaurantPlanFeature(tx, source.id, "orders");
    if (destination) await assertRestaurantPlanFeature(tx, destination.id, "orders");
    const common = { currency: source.currency, isActive: true, daily: false };
    const item = await tx.inventoryResource.findFirst({ where: { ...common, id: resourceId, restaurantId } });
    if (!item) throw customerError("فقط اقلام فعال با موجودی غیروزانه قابل انتخاب هستند.");
    const warehouse = parsed.data.destinationWarehouse || "اصلی";
    if (destination?.id === restaurantId && warehouse === item.warehouse)
      throw customerError("انبار مقصد باید متفاوت باشد.");
    const targets = destination
      ? await tx.inventoryResource.findMany({
          where: {
            ...common,
            warehouse,
            restaurantId: destination.id,
            name: item.name,
            unit: item.unit,
            kind: item.kind,
          },
          take: 2,
        })
      : [];
    if (transfer && targets.length !== 1)
      throw customerError("در مقصد دقیقاً یک قلم فعال هم‌نام، هم‌نوع و هم‌واحد لازم است.");
    const counterparty = destination
      ? warehouse === "اصلی"
        ? destination.id
        : destination.id + "/" + warehouse
      : purchase
        ? supplier!
        : "WASTE";
    if (await tx.inventoryMovement.findFirst({ where: { restaurantId, resourceId, kind, documentRef, counterparty } }))
      throw customerError("این ردیف سند قبلاً ثبت شده است.", 409);
    if (!purchase && item.quantityMilli < quantityMilli) throw customerError("موجودی مبدأ کافی نیست.", 409);
    const price = purchase ? unitCost! : item.unitCostInCents;
    const costAmount = (BigInt(quantityMilli) * BigInt(price) + BigInt(500)) / BigInt(1000);
    const stamp = new Date();
    const reason = [
      purchase ? "خرید" : transfer ? "انتقال" : "ضایعات",
      documentRef,
      purchase ? supplier : destination ? destination.name + " · " + warehouse : undefined,
    ]
      .filter(Boolean)
      .join(" · ");
    async function write(
      resource: NonNullable<typeof item>,
      movement: string,
      deltaMilli: number,
      party: string,
      memo: string,
    ) {
      const balanceMilli = resource.quantityMilli + deltaMilli;
      if (balanceMilli < 0 || balanceMilli > 2147483647) throw customerError("ماندهٔ موجودی خارج از محدوده است.");
      const unitCostInCents =
        deltaMilli < 0
          ? resource.unitCostInCents
          : Number(
              (BigInt(resource.unitCostInCents) * BigInt(resource.quantityMilli) +
                BigInt(price) * BigInt(deltaMilli) +
                BigInt(Math.floor(balanceMilli / 2))) /
                BigInt(balanceMilli),
            );
      const changed = await tx.inventoryResource.updateMany({
        where: {
          id: resource.id,
          restaurantId: resource.restaurantId,
          updatedAt: resource.updatedAt,
          quantityMilli: resource.quantityMilli,
        },
        data: { quantityMilli: balanceMilli, unitCostInCents },
      });
      if (changed.count !== 1) throw customerError("موجودی تغییر کرده است. دوباره بررسی کنید.", 409);
      return tx.inventoryMovement.create({
        data: {
          restaurantId: resource.restaurantId,
          resourceId: resource.id,
          actorUserId,
          deltaMilli,
          balanceMilli,
          kind: movement,
          reason: memo,
          documentRef,
          counterparty: party,
          costAmount,
          documentCurrency: resource.currency,
          createdAt: stamp,
        },
      });
    }
    const line = await write(item, kind, purchase ? quantityMilli : -quantityMilli, counterparty, reason);
    if (transfer)
      await write(
        targets[0],
        "TRANSFER_IN",
        quantityMilli,
        item.warehouse === "اصلی" ? restaurantId : restaurantId + "/" + item.warehouse,
        "دریافت از " + source.name + " · " + item.warehouse + " · " + documentRef,
      );
    return line.id;
  });
}
