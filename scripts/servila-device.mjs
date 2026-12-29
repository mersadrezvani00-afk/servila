// Outbound-only, one restaurant credential and one workstation queue per process.
import { readFile } from "node:fs/promises";
import { createConnection, isIPv4 } from "node:net";
import { spawn } from "node:child_process";
import { pathToFileURL, fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { resolve } from "node:path";

function check(valid) {
  if (!valid) throw new Error("Invalid device configuration or response");
}
export function validate(config) {
  const origin = new URL(config.origin);
  check(
    origin.origin === config.origin &&
      (origin.protocol === "https:" || (origin.protocol === "http:" && origin.hostname === "127.0.0.1")),
  );
  check(/^[A-Za-z0-9_-]{43}$/.test(config.token));
  if (config.mode === "terminal") {
    const url = new URL(config.adapter);
    check(
      url.protocol === "http:" &&
        url.hostname === "127.0.0.1" &&
        !url.username &&
        !url.password &&
        !url.search &&
        !url.hash,
    );
    check(/^[A-Za-z0-9_-]{1,48}$/.test(config.terminalId));
  } else {
    check([384, 512, 576].includes(config.width));
    if (config.mode === "windows") check(typeof config.printer === "string" && config.printer.trim().length > 0);
    else
      check(
        ["graphics", "raster"].includes(config.mode) &&
          isIPv4(config.host) &&
          /^(?:10\.|127\.0\.0\.1$|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(config.host) &&
          Number.isInteger(config.port) &&
          config.port > 0 &&
          config.port < 65536,
      );
  }
  return config;
}
export function render(config, lines, preview) {
  return new Promise((ok, fail) => {
    const child = spawn(
      "pwsh.exe",
      [
        "-NoLogo",
        "-NoProfile",
        "-NonInteractive",
        "-File",
        fileURLToPath(new URL("./servila-print.ps1", import.meta.url)),
      ],
      { windowsHide: true, timeout: 60000 },
    );
    let output = "";
    child.on("error", fail);
    child.stdin.on("error", fail);
    child.stdout.on("data", (b) => {
      output += b.toString("ascii");
    });
    child.stderr.resume();
    child.once("close", (code) =>
      code === 0 ? ok(Buffer.from(output.trim(), "base64")) : fail(new Error("Printer unavailable")),
    );
    child.stdin.end(
      Buffer.from(
        JSON.stringify({
          lines,
          width: config.width,
          printer: config.mode === "windows" ? config.printer : null,
          preview,
        }),
        "utf8",
      ).toString("base64") + "\n",
    );
  });
}
// ESC/POS GS ( L functions 112 and 50, one monochrome band per buffer.
export function graphics(data) {
  const output = [Buffer.from([27, 64])];
  let offset = 2;
  while (offset < data.length - 3) {
    check(data[offset] === 29 && data[offset + 1] === 118 && data[offset + 2] === 48 && data[offset + 3] === 0);
    const stride = data.readUInt16LE(offset + 4),
      height = data.readUInt16LE(offset + 6);
    const length = stride * height + 10,
      width = stride * 8;
    const end = offset + 8 + stride * height;
    check([384, 512, 576].includes(width) && height > 0 && height <= 128 && end <= data.length - 3);
    output.push(
      Buffer.from([29, 40, 76, length & 255, length >> 8, 48, 112, 48, 1, 1, 49, width & 255, width >> 8, height, 0]),
      data.subarray(offset + 8, end),
      Buffer.from([29, 40, 76, 2, 0, 48, 50]),
    );
    offset = end;
  }
  check(offset === data.length - 3 && offset > 2);
  output.push(Buffer.from([10, 10, 10]));
  return Buffer.concat(output);
}
export async function print(config, lines) {
  check(Array.isArray(lines) && lines.length && lines.every((l) => typeof l === "string"));
  const data = await render(config, lines);
  if (config.mode === "windows") return;
  check(data.length > 10 && data[0] === 27 && data[1] === 64);
  const encoded = config.mode === "graphics" ? graphics(data) : data;
  await new Promise((ok, fail) => {
    const socket = createConnection({ host: config.host, port: config.port, timeout: 10000 }, () =>
      socket.end(encoded, () => {
        socket.destroy();
        ok();
      }),
    );
    socket.on("timeout", () => socket.destroy(new Error("Timeout")));
    socket.on("error", fail);
  });
}
async function post(url, body, token, ms) {
  const response = await fetch(url, {
    method: "POST",
    redirect: "error",
    headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(ms),
  });
  check(response.ok);
  return response.json();
}
export async function dispatch(config, job) {
  const result = { op: "result", id: job.id, status: "REVIEW" };
  try {
    if (job.kind === "SALE") {
      result.amountRial = job.amountRial;
      check(config.mode === "terminal" && Number.isSafeInteger(job.amountRial) && job.amountRial > 0);
      const req = { operation: "sale", requestId: job.id, amountRial: job.amountRial, terminalId: config.terminalId };
      const response = await post(config.adapter, req, undefined, 90000);
      check(
        response.requestId === req.requestId &&
          response.terminalId === req.terminalId &&
          response.amountRial === req.amountRial,
      );
      check(["APPROVED", "AMOUNT_SENT", "DECLINED"].includes(response.status));
      if (response.status === "APPROVED") {
        check(typeof response.reference === "string" && /^[A-Za-z0-9_-]{4,32}$/.test(response.reference));
        result.reference = response.reference;
      }
      result.status = response.status;
    } else {
      check(job.kind === "PRINT" && ["windows", "raster", "graphics"].includes(config.mode));
      await print(config, job.lines);
      result.status = "QUEUED";
    }
  } catch {
    console.error("Check the physical device and reconcile in Servila. No automatic replay.");
  }
  return result;
}
export async function once(config) {
  validate(config);
  const send = (body) => post(config.origin + "/api/operations/devices", body, config.token, 12000);
  const { job } = await send({ op: "poll" });
  if (!job) return false;
  const result = await dispatch(config, job);
  // A retry is permitted only for acknowledging an already consumed job.
  await send(result).catch(() => send(result));
  return true;
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    const config = validate(JSON.parse((await readFile(process.argv[2], "utf8")).replace(/^\uFEFF/, "")));
    if (process.argv.includes("--preview")) {
      check(config.mode !== "terminal");
      await render(
        config,
        [
          "سرویلا",
          "آزمون چاپ فارسی",
          "سفارش ۱۲۳۴ · میز چهار",
          "۲ × چلوکباب مخصوص",
          "بدون پیاز و با گوجهٔ اضافه",
          "جمع فاکتور ۱۲۰٬۰۰۰ تومان",
        ],
        resolve("servila-preview"),
      );
    } else
      do {
        let delay = 3000;
        try {
          if (await once(config)) delay = 350;
        } catch {
          console.error("Connection failed. Check pending jobs in Servila.");
          process.exitCode = 1;
          delay = 10000;
        }
        if (process.argv.includes("--once")) break;
        await sleep(delay);
      } while (true);
  } catch {
    console.error("Cannot load device config.");
    process.exitCode = 1;
  }
}
