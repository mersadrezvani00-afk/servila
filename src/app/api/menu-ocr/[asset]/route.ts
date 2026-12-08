import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";

export const runtime = "nodejs";

const assets = new Map([
  ["worker.min.js", ["tesseract.js/dist/worker.min.js", "text/javascript"]],
  ["tesseract-core-lstm.wasm.js", ["tesseract.js-core/tesseract-core-lstm.wasm.js", "text/javascript"]],
  ["tesseract-core-simd-lstm.wasm.js", ["tesseract.js-core/tesseract-core-simd-lstm.wasm.js", "text/javascript"]],
  ["tesseract-core-lstm.wasm", ["tesseract.js-core/tesseract-core-lstm.wasm", "application/wasm"]],
  ["tesseract-core-simd-lstm.wasm", ["tesseract.js-core/tesseract-core-simd-lstm.wasm", "application/wasm"]],
  ["fas.traineddata.gz", ["@tesseract.js-data/fas/4.0.0_best_int/fas.traineddata.gz", "application/gzip"]],
  ["eng.traineddata.gz", ["@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz", "application/gzip"]],
]);

export async function GET(_request: Request, { params }: { params: Promise<{ asset: string }> }) {
  const entry = assets.get((await params).asset);
  if (!entry) return new Response(null, { status: 404 });
  const [path, contentType] = entry;
  const file = join(process.cwd(), "node_modules", path);
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) return new Response(null, { status: 404 });

  return new Response(Readable.toWeb(createReadStream(file)) as ReadableStream<Uint8Array>, {
    headers: {
      "Content-Type": contentType,
      "Content-Length": String(info.size),
      "Cache-Control": "public, max-age=86400",
    },
  });
}
