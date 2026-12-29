import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createServer as tcpServer } from "node:net";
import { once as event } from "node:events";
import { once, validate, print, render, graphics } from "./servila-device.mjs";

const token = "a".repeat(43);
const device = {
  mode: "terminal",
  origin: "https://servila.example",
  terminalId: "TEST",
  token,
  adapter: "http://127.0.0.1:11111/sale",
};
test("graphics framing and truncated input", () => {
  const band = Buffer.concat([Buffer.from([29, 118, 48, 0, 48, 0, 1, 0]), Buffer.alloc(48, 170)]);
  const packet = Buffer.concat([Buffer.from([27, 64]), band, band, Buffer.from([10, 10, 10])]);
  const bytes = graphics(packet);
  assert.deepEqual([...bytes.subarray(2, 17)], [29, 40, 76, 58, 0, 48, 112, 48, 1, 1, 49, 128, 1, 1, 0]);
  assert.deepEqual([...bytes.subarray(65, 72)], [29, 40, 76, 2, 0, 48, 50]);
  assert.equal(bytes.length, 145);
  assert.throws(() => graphics(packet.subarray(0, -1)));
});
test("local only adapter and printer destinations", () => {
  assert.throws(() => validate({ ...device, adapter: "http://example.org" }));
  assert.throws(() => validate({ ...device, origin: "http://servila.example" }));
  assert.throws(() => validate({ ...device, mode: "raster", host: "8.8.8.8", port: 9100, width: 384 }));
  assert.throws(() => validate({ ...device, mode: "windows", printer: "", width: 576 }));
});
test("local PSP bridge never forwards token, correlates responses and does not replay after lost ack", async () => {
  let sales = 0,
    result,
    acks = 0,
    mode = "APPROVED";
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const part of req) raw += part;
    const body = JSON.parse(raw);
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/sale") {
      sales++;
      assert.equal(req.headers.authorization, undefined);
      assert.equal(body.amountRial, 12340);
      res.end(
        JSON.stringify({
          ...body,
          requestId: mode === "mismatch" ? "other" : body.requestId,
          reference: "T1234",
          status: mode === "mismatch" ? "APPROVED" : mode,
        }),
      );
    } else {
      assert.equal(req.headers.authorization, "Bearer " + token);
      if (body.op === "poll")
        res.end(JSON.stringify({ job: { id: "sale-" + sales, kind: "SALE", amountRial: 12340 } }));
      else {
        result = body;
        acks++;
        if (acks === 1) res.statusCode = 503;
        res.end("{}");
      }
    }
  });
  server.listen(0, "127.0.0.1");
  await event(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  try {
    for (mode of ["APPROVED", "AMOUNT_SENT", "DECLINED", "mismatch", "unknown"]) {
      await once({ ...device, origin, adapter: origin + "/sale" });
      assert.equal(result.status, ["mismatch", "unknown"].includes(mode) ? "REVIEW" : mode);
      assert.equal(result.reference, mode === "APPROVED" ? "T1234" : undefined);
    }
    assert.equal(sales, 5);
    assert.equal(acks, 6);
  } finally {
    server.close();
  }
});
test(
  "Persian GDI raster to loopback printer at three paper widths",
  { skip: process.platform !== "win32" },
  async () => {
    const chunks = [];
    const server = tcpServer((socket) =>
      socket.on("data", (b) => chunks.push(b)).on("end", () => server.emit("ticket")),
    );
    server.listen(0, "127.0.0.1");
    await event(server, "listening");
    try {
      for (const width of [384, 512, 576]) {
        const config = validate({
          mode: "raster",
          width,
          origin: device.origin,
          token,
          host: "127.0.0.1",
          port: server.address().port,
        });
        const done = event(server, "ticket");
        await print(config, ["سرویلا", "سفارش ۱۲۳", "دو عدد چای"]);
        await done;
        const bytes = Buffer.concat(chunks.splice(0));
        assert.deepEqual([...bytes.subarray(0, 8)], [27, 64, 29, 118, 48, 0, width / 8, 0]);
        assert.ok(bytes.subarray(10, -3).some((b) => b !== 0));
      }
      const long = await render({ width: 384 }, Array(31).fill("یک سفارش دیگر"));
      assert.ok(long.length > (384 * 960) / 8);
    } finally {
      server.close();
    }
  },
);
