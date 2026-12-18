// Serves the built plugin packages with HTTP Range support (needed for resume).
// Usage: node scripts/serve-plugins.mjs [dir] [port]
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.resolve(process.argv[2] || path.join(here, "..", "..", ".tools", "stage4", "dist"));
const port = Number(process.argv[3] || process.env.PORT || 8766);
const mime = { ".json": "application/json; charset=utf-8", ".zip": "application/zip" };

createServer((req, res) => {
  try {
    const url = new URL(req.url || "/", "http://localhost");
    const rel = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    const file = path.resolve(dir, rel);
    if (!file.startsWith(dir + path.sep) || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404);
      res.end("not found");
      return;
    }
    const size = statSync(file).size;
    const headers = {
      "Content-Type": mime[path.extname(file)] || "application/octet-stream",
      "Accept-Ranges": "bytes",
      "Cache-Control": "no-store",
    };
    const range = req.headers.range;
    if (range) {
      const match = /^bytes=(\d+)-(\d*)$/.exec(range);
      if (!match) {
        res.writeHead(416, { "Content-Range": `bytes */${size}` });
        res.end();
        return;
      }
      const start = Number(match[1]);
      const end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
      if (start > end || start >= size) {
        res.writeHead(416, { "Content-Range": `bytes */${size}` });
        res.end();
        return;
      }
      res.writeHead(206, {
        ...headers,
        "Content-Length": end - start + 1,
        "Content-Range": `bytes ${start}-${end}/${size}`,
      });
      createReadStream(file, { start, end }).pipe(res);
    } else {
      res.writeHead(200, { ...headers, "Content-Length": size });
      createReadStream(file).pipe(res);
    }
    console.log(`[plugin-server] ${req.method} /${rel}${range ? ` (range ${range})` : ""} -> ${res.statusCode}`);
  } catch (error) {
    res.writeHead(500);
    res.end(String(error));
  }
}).listen(port, "0.0.0.0", () => {
  console.log(`[plugin-server] serving ${dir} on http://0.0.0.0:${port}/ (emulator reverse: http://127.0.0.1:${port}/)`);
});
