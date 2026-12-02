// Next.js aliases server-only internally. Use its bundled empty server marker
// when running server modules in isolated Node tests, outside the Next compiler.
// eslint-disable-next-line @typescript-eslint/no-require-imports -- Node preloads this hook as CommonJS.
const Module = require("node:module");
const originalResolve = Module._resolveFilename;
const marker = require.resolve("next/dist/compiled/server-only/empty.js");
Module._resolveFilename = function (request, parent, ...options) {
  return request === "server-only" ? marker : originalResolve.call(this, request, parent, ...options);
};
