// Serves the decrypted site from Cache Storage. Until the right password has been entered
// the cache is empty, so every request falls through to the network (the locked login page).
// 7633dfcd2e35 is replaced per deploy, so a new deploy clears the old unlocked copy.
const CACHE = "fk-preview-7633dfcd2e35";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) =>
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("fk-preview-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  )
);

self.addEventListener("message", (e) => {
  if (e.data === "lock") e.waitUntil(caches.delete(CACHE));
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  const scope = new URL(self.registration.scope).pathname;
  if (!url.pathname.startsWith(scope)) return;
  // Decode so "%5B...path%5D" matches the "[...path]" folder name the files were stored under.
  let path = decodeURIComponent(url.pathname.slice(scope.length));
  if (path === "sw.js" || /^site(-[0-9a-f]+-\d+)?\.enc$/.test(path)) return;
  if (path === "" || path.endsWith("/")) path += "index.html";
  e.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const hit = await cache.match(scope + path);
      if (hit) return ranged(req, hit);
      // Unknown path inside an unlocked site: serve the site's own 404 page if we have one.
      if (req.mode === "navigate") {
        const nf = await cache.match(scope + "404.html");
        if (nf) return new Response(nf.body, { status: 404, headers: nf.headers });
      }
      return fetch(req);
    })
  );
});

// Video players ask for byte ranges (Safari and iOS will not play without a 206 answer),
// so cut the cached file to the requested range.
async function ranged(req, res) {
  const range = req.headers.get("range");
  const m = range && /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (!m) return res;
  const blob = await res.blob();
  const size = blob.size;
  let start, end;
  if (m[1] === "") {
    start = Math.max(0, size - Number(m[2]));
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (start >= size || start > end)
    return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  const headers = new Headers(res.headers);
  headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
  headers.set("Content-Length", String(end - start + 1));
  headers.set("Accept-Ranges", "bytes");
  return new Response(blob.slice(start, end + 1), { status: 206, headers });
}
