import { createReadStream } from "node:fs";
import { Readable } from "node:stream";

import { mediaFileInfo } from "@/lib/server/media";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function notFound() {
  return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
}

export async function GET(
  request: Request,
  context: { params: Promise<{ fileId: string }> },
) {
  const { fileId } = await context.params;
  const info = mediaFileInfo(fileId);
  if (!info) return notFound();

  const rangeHeader = request.headers.get("range");
  const baseHeaders = new Headers({
    "Content-Type": info.mime,
    "Cache-Control": "private, max-age=3600",
    "Accept-Ranges": "bytes",
    "X-Content-Type-Options": "nosniff",
  });
  if (new URL(request.url).searchParams.get("download") === "1") {
    const filename = fileId.replace(/^img-|^vid-/, "");
    baseHeaders.set("Content-Disposition", `attachment; filename="lume-${filename}"`);
  }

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
    const length = end - start + 1;
    baseHeaders.set("Content-Range", `bytes ${start}-${end}/${info.size}`);
    baseHeaders.set("Content-Length", String(length));
    const stream = createReadStream(info.path, { start, end });
    return new Response(
      Readable.toWeb(stream) as unknown as BodyInit,
      { status: 206, headers: baseHeaders },
    );
  }

  baseHeaders.set("Content-Length", String(info.size));
  const stream = createReadStream(info.path);
  return new Response(Readable.toWeb(stream) as unknown as BodyInit, {
    status: 200,
    headers: baseHeaders,
  });
}
