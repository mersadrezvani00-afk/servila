import { createHash } from "node:crypto";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const directory = new URL(`../${process.argv[2] || "dist"}/`, import.meta.url);
const paths = [];
async function collect(path = "") {
  for (const entry of await readdir(new URL(path, directory), { withFileTypes: true })) {
    const name = join(path, entry.name).replaceAll("\\", "/");
    if (entry.isDirectory()) await collect(`${name}/`);
    else if (name !== "sw.js") paths.push(`/${name}`);
  }
}
await collect();
const hash = createHash("sha256");
for (const path of paths.sort()) hash.update(path).update(await readFile(new URL(path.slice(1), directory)));
const version = hash.digest("hex").slice(0, 12);
await writeFile(new URL("sw.js", directory), `const CACHE = 'mizino-companion-${version}';
const ASSETS = ${JSON.stringify(paths)};
self.addEventListener('install', event => { event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)).then(() => self.skipWaiting())); });
self.addEventListener('activate', event => { event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('mizino-companion-') && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', event => {
 const request = event.request, url = new URL(request.url);
 if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
 // Serve HTML and its assets from the same precached build. Public files are
 // invariant across Origin; Vite/static hosts may add Vary: Origin to them.
 if (request.mode === 'navigate') { event.respondWith(caches.open(CACHE).then(cache => cache.match('/index.html', { ignoreVary: true })).then(cached => cached || fetch(request))); return; }
 if (ASSETS.includes(url.pathname)) event.respondWith(caches.open(CACHE).then(cache => cache.match(url.pathname, { ignoreVary: true })).then(cached => cached || fetch(request)));
});
`);
console.log(`PWA shell generated: ${paths.length} public assets; API responses are never cached.`);
