import { uncertainMenuPriceLines } from "./menu-draft";

export const MENU_PHOTO_LIMIT = 8 * 1024 * 1024;

type PhotoDraft = { text: string; uncertainPrices: string[] };

export async function readMenuPhoto(file: File, language: "fas" | "eng", progress: (value: number) => void) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || !file.size || file.size > MENU_PHOTO_LIMIT) {
    throw new Error("یک عکس JPG، PNG یا WebP تا ۸ مگابایت انتخاب کنید.");
  }

  const bitmap = await createImageBitmap(file).catch(() => { throw new Error("باز کردن عکس ممکن نبود. فایل دیگری انتخاب کنید."); });
  const canvas = document.createElement("canvas");
  try {
    const scale = Math.min(1, 2800 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("مرورگر امکان پردازش این تصویر را ندارد.");
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  } finally {
    bitmap.close();
  }

  const { createWorker, OEM } = await import("tesseract.js");
  const assets = new URL("/api/menu-ocr", window.location.origin).href;
  const failure = new Error("خواندن عکس انجام نشد. دوباره تلاش کنید یا متن منو را وارد کنید.");
  let worker: Awaited<ReturnType<typeof createWorker>> | undefined;
  let stopped = false;
  let timer: number | undefined;
  try {
    const result = await Promise.race([
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => reject(failure), 120_000);
      }),
      new Promise<PhotoDraft>((resolve, reject) => {
        void createWorker(language, OEM.LSTM_ONLY, {
          workerPath: `${assets}/worker.min.js`,
          corePath: assets,
          langPath: assets,
          workerBlobURL: false,
          cachePath: "servila-menu-ocr-v1",
          errorHandler: () => reject(failure),
          logger: ({ status, progress: value }) => {
            if (!stopped && status === "recognizing text") progress(Math.round(value * 100));
          },
        }).then(async instance => {
          if (stopped) { await instance.terminate(); return; }
          worker = instance;
          const { data } = await instance.recognize(canvas, {}, { text: true, blocks: true });
          const lines = data.blocks?.flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines)) ?? [];
          resolve({ text: data.text.trim(), uncertainPrices: uncertainMenuPriceLines(lines) });
        }).catch(() => reject(failure));
      }),
    ]);
    if (!result.text) throw new Error("متن خوانایی در عکس پیدا نشد. عکس واضح‌تر یا متن منو را امتحان کنید.");
    return result;
  } finally {
    stopped = true;
    window.clearTimeout(timer);
    await worker?.terminate();
  }
}
