import test from "node:test";
import assert from "node:assert/strict";
import { serviceUnavailable } from "./connectivity";
test("connected Wi-Fi cannot mask missing API responses, and access denials never authorize offline work", () => {
  for (const status of [0, 502, 503, 504]) assert.equal(serviceUnavailable(status), true);
  for (const status of [200, 400, 401, 403, 409, 429]) assert.equal(serviceUnavailable(status), false);
});
