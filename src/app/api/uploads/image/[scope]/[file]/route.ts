import { readFile, stat } from "node:fs/promises";
import path from "node:path";

export const runtime = "nodejs";

const formats = new Map([["jpg", "image/jpeg"], ["gif", "image/gif"], ["png", "image/png"], ["webp", "image/webp"]]);

export async function GET(_request: Request, { params }: { params: Promise<{ scope: string; file: string }> }) {
  const { scope, file } = await params;
  const match = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.(jpg|gif|png|webp)$/.exec(file);
  const type = match && formats.get(match[1]);
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(scope) || !type) return new Response(null, { status: 404 });

  try {
    const imagePath = path.join(process.cwd(), "public", "uploads", "images", scope, file);
    const info = await stat(imagePath);
    if (!info.isFile() || info.size > 5 * 1024 * 1024) return new Response(null, { status: 404 });
    const image = new Uint8Array(await readFile(imagePath));
    return new Response(image, { headers: {
      "Content-Type": type, "X-Content-Type-Options": "nosniff", "Cache-Control": "public, max-age=31536000, immutable",
    } });
  } catch {
    return new Response(null, { status: 404 });
  }
}
