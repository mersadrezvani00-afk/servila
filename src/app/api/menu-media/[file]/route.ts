import { menuMediaFormats, menuMediaRange } from "@/lib/menu-media";
import { prisma } from "@/lib/prisma";
import { publicMenuEnabled, publicMenuGate } from "@/lib/public-menu-access";

export const dynamic = "force-dynamic";

async function serveMedia(request: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const match = /^([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})\.(mp4|glb|usdz)$/.exec(file);
  if (!match) return new Response(null, { status: 404 });
  const [, id, extension] = match;
  const [platform, asset] = await Promise.all([
    prisma.platformSetting.findUnique({ where: { key: "platform" }, select: publicMenuGate }),
    prisma.menuMediaAsset.findFirst({
      where: { id, restaurant: { status: "ACTIVE" }, OR: [{ itemId: null }, { item: { isAvailable: true, category: { isActive: true } } }] },
      select: { kind: true, sizeBytes: true },
    }),
  ]);
  if (!asset || !publicMenuEnabled(platform) || menuMediaFormats[asset.kind].extension !== extension) return new Response(null, { status: 404 });

  const headers = new Headers({ "Accept-Ranges": "bytes", "Cache-Control": "no-store", "Content-Type": menuMediaFormats[asset.kind].contentType, "X-Content-Type-Options": "nosniff" });
  const range = menuMediaRange(request.headers.get("range"), asset.sizeBytes);
  if (!range) {
    headers.set("Content-Range", `bytes */${asset.sizeBytes}`);
    return new Response(null, { status: 416, headers });
  }
  const length = range.end - range.start + 1;
  if (range.partial) headers.set("Content-Range", `bytes ${range.start}-${range.end}/${asset.sizeBytes}`);
  headers.set("Content-Length", String(length));
  const status = range.partial ? 206 : 200;
  if (request.method === "HEAD") return new Response(null, { status, headers });

  const [segment] = await prisma.$queryRaw<{ data: Uint8Array }[]>`
    SELECT substring("data" from ${range.start + 1}::int for ${length}::int) AS "data"
    FROM "MenuMediaAsset" WHERE "id" = ${id}
  `;
  if (!segment) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(segment.data), { status, headers });
}

export const GET = serveMedia;
export const HEAD = serveMedia;
