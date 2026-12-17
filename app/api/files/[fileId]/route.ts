import { createReadStream } from "node:fs";
import { Readable } from "node:stream";

import { downloadDisposition, fileInfo } from "@/lib/server/files";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(
  request: Request,
  context: { params: Promise<{ fileId: string }> },
) {
  const { fileId } = await context.params;
  const info = fileInfo(fileId);
  if (!info) {
    return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  }

  const url = new URL(request.url);
  const headers = new Headers({
    "Content-Type": info.mime,
    "Cache-Control": "private, max-age=3600",
    "Accept-Ranges": "bytes",
    "X-Content-Type-Options": "nosniff",
  });
  if (url.searchParams.get("download") === "1") {
    headers.set("Content-Disposition", downloadDisposition(url.searchParams.get("name") || fileId));
  }

  const rangeHeader = request.headers.get("range");
  if (rangeHeader) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
    if (!match) {
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${info.size}` },
      });
    }
    const start = match[1] ? Number(match[1]) : 0;
    const end = match[2] ? Math.min(Number(match[2]), info.size - 1) : info.size - 1;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start > end || start >= info.size) {
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${info.size}` },
      });
    }
    headers.set("Content-Range", `bytes ${start}-${end}/${info.size}`);
    headers.set("Content-Length", String(end - start + 1));
    const stream = createReadStream(info.path, { start, end });
    return new Response(
      Readable.toWeb(stream) as unknown as BodyInit,
      { status: 206, headers },
    );
  }

  headers.set("Content-Length", String(info.size));
  const stream = createReadStream(info.path);
  return new Response(Readable.toWeb(stream) as unknown as BodyInit, { status: 200, headers });
}
