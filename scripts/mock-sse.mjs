// Mock OpenAI-compatible endpoints for local development / device tests.
// Supports chat streaming (3 styles), model listing, image generation and
// xAI-compatible video submit/status/edit flows.
// Usage: node scripts/mock-sse.mjs [port]
import http from 'node:http';
import zlib from 'node:zlib';

const port = Number(process.argv[2] || 8765);
const pieces = ['你好，', '这是', '一段', '逐块', '到达的', '流式', '测试文本。', 'Lume', ' 本机聊天', '验证成功。'];
const MODELS = [
  { id: 'mock-chat', object: 'model' },
  { id: 'mock-chat-mini', object: 'model' },
  { id: 'gpt-image-2', object: 'image' },
  { id: 'grok-imagine-image', object: 'image' },
  { id: 'grok-imagine-video', object: 'model' },
  { id: 'gpt-4o-mini', object: 'model' },
  { id: 'whisper-1', object: 'model' },
];
const videoTasks = new Map();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc ^= buffer[i];
    for (let j = 0; j < 8; j += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBytes = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])), 0);
  return Buffer.concat([length, typeBytes, data, crc]);
}

function makePng(width, height) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * (width * 3 + 1);
    raw[row] = 0;
    for (let x = 0; x < width; x += 1) {
      const offset = row + 1 + x * 3;
      raw[offset] = 110 + Math.round((x / width) * 130);
      raw[offset + 1] = 90 + Math.round((y / height) * 130);
      raw[offset + 2] = 230;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const mockImage = makePng(512, 512);
const mockVideo = Buffer.from('mock-video-bytes-for-lume-device-tests', 'utf8');

function sendJson(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 80 * 1024 * 1024) {
        reject(new Error('body_too_large'));
        req.destroy();
      }
    });
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

function parseJson(body) {
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}

function log(line) {
  console.log(`[${new Date().toISOString()}] [mock-sse] ${line}`);
}

const server = http.createServer(async (req, res) => {
  const url = req.url || '/';
  const pathname = url.split('?')[0];
  if (req.method === 'GET' && url.endsWith('/models')) {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ object: 'list', data: MODELS }));
    log(`GET ${url} auth=${req.headers.authorization ? 'yes' : 'no'}`);
    return;
  }
  if (req.method === 'GET' && pathname === '/assets/mock-image.png') {
    res.writeHead(200, {
      'Content-Type': 'image/png',
      'Content-Length': String(mockImage.length),
    });
    res.end(mockImage);
    log('GET /assets/mock-image.png');
    return;
  }
  if (req.method === 'GET' && pathname === '/assets/mock-video.mp4') {
    res.writeHead(200, {
      'Content-Type': 'video/mp4',
      'Content-Length': String(mockVideo.length),
    });
    res.end(mockVideo);
    log('GET /assets/mock-video.mp4');
    return;
  }
  const taskMatch = /^\/v\d+\/videos\/([^/]+)$/.exec(pathname);
  if (req.method === 'GET' && taskMatch) {
    const taskId = decodeURIComponent(taskMatch[1]);
    const task = videoTasks.get(taskId);
    if (!task) {
      sendJson(res, 404, { error: { message: 'mock task not found' } });
      return;
    }
    const elapsed = Date.now() - task.createdAt;
    if (elapsed < 1500) {
      sendJson(res, 200, { status: 'pending', progress: 5 });
    } else if (elapsed < 4000) {
      sendJson(res, 200, { status: 'running', progress: 55 });
    } else {
      const host = req.headers.host || `127.0.0.1:${port}`;
      sendJson(res, 200, {
        status: 'done',
        progress: 100,
        video: { url: `http://${host}/assets/mock-video.mp4` },
      });
    }
    log(`GET ${url} elapsed=${elapsed}ms`);
    return;
  }
  if (req.method !== 'POST') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('POST only');
    return;
  }

  const isImageGenerate = url.endsWith('/images/generations');
  const isImageEdit = url.endsWith('/images/edits');
  const isVideoGenerate = url.endsWith('/videos/generations');
  const isVideoEdit = url.endsWith('/videos/edits');
  const isTranscription = url.endsWith('/audio/transcriptions');

  const body = await readBody(req).catch((error) => {
    sendJson(res, 413, { error: { message: String(error?.message || 'body failed') } });
    return null;
  });
  if (body === null) return;
  const data = parseJson(body);

  if (isTranscription) {
    sendJson(res, 200, { text: '这是一段模拟的语音转写文本。' });
    log(`POST ${url} transcription bytes=${body.length} modelHeader=${body.includes('name="model"') ? 'yes' : 'no'}`);
    return;
  }

  if (data && data.stream === false && url.endsWith('/chat/completions')) {
    const hasImage = JSON.stringify(data).includes('image_url');
    sendJson(res, 200, {
      id: `mock-vision-${Date.now()}`,
      object: 'chat.completion',
      choices: [
        {
          index: 0,
          message: {
            role: 'assistant',
            content: hasImage
              ? '这是模拟的图片分析结果：画面可见文字 P4-VISION-OK。'
              : '这是模拟的非流式回复。',
          },
          finish_reason: 'stop',
        },
      ],
    });
    log(`POST ${url} nonstream model=${data.model || '-'} image=${hasImage ? 'yes' : 'no'}`);
    return;
  }

  if (isImageGenerate || isImageEdit) {
    const requested = isImageGenerate && data && Number.isInteger(data.n) ? Math.min(data.n, 4) : 1;
    const host = req.headers.host || `127.0.0.1:${port}`;
    const images = Array.from({ length: Math.max(1, requested) }, (_, index) => {
      if (isImageEdit) {
        return { url: `http://${host}/assets/mock-image.png?index=${index}` };
      }
      return { b64_json: makePng(384, 384).toString('base64') };
    });
    sendJson(res, 200, { created: Math.floor(Date.now() / 1000), data: images });
    log(
      `POST ${url} image=${isImageEdit ? 'edit' : 'generate'} model=${data?.model || '-'} n=${requested} refs=${Array.isArray(data?.images) ? data.images.length : 0}`,
    );
    return;
  }

  if (isVideoGenerate || isVideoEdit) {
    const taskId = `mock-video-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    videoTasks.set(taskId, { createdAt: Date.now() });
    sendJson(res, 200, { request_id: taskId });
    log(
      `POST ${url} video=${isVideoEdit ? 'edit' : 'generate'} model=${data?.model || '-'} promptChars=${typeof data?.prompt === 'string' ? data.prompt.length : 0}`,
    );
    return;
  }

  const style = url.endsWith('/responses')
    ? 'responses'
    : url.endsWith('/messages')
      ? 'messages'
      : 'chat';
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  let i = 0;
  const timer = setInterval(() => {
    if (res.destroyed) {
      clearInterval(timer);
      return;
    }
    if (i < pieces.length) {
      if (style === 'responses') {
        res.write(`data: ${JSON.stringify({ type: 'response.output_text.delta', delta: pieces[i] })}\n\n`);
      } else if (style === 'messages') {
        res.write(`data: ${JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text: pieces[i] } })}\n\n`);
      } else {
        const chunk = {
          id: 'mock-' + Date.now(),
          object: 'chat.completion.chunk',
          choices: [{ index: 0, delta: { content: pieces[i] }, finish_reason: null }],
        };
        res.write(`data: ${JSON.stringify(chunk)}\n\n`);
      }
      i += 1;
    } else if (i === pieces.length) {
      if (style === 'responses') {
        res.write(`data: ${JSON.stringify({ type: 'response.completed' })}\n\n`);
      } else if (style === 'messages') {
        res.write(`data: ${JSON.stringify({ type: 'message_stop' })}\n\n`);
      } else {
        res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\n`);
        res.write('data: [DONE]\n\n');
      }
      i += 1;
    } else {
      clearInterval(timer);
      res.end();
    }
  }, 250);
  res.on('close', () => clearInterval(timer));
  const noteIndex = body.lastIndexOf('用户上传的附件');
  const attachmentNote = noteIndex >= 0;
  log(
    `stream started, style=${style}, body bytes=${body.length}, url=${url}, auth=${req.headers.authorization || req.headers['x-api-key'] ? 'yes' : 'no'}, attachments=${attachmentNote ? 'yes' : 'no'}${attachmentNote ? `, note=${JSON.stringify(body.slice(noteIndex, noteIndex + 1200))}` : ''}`,
  );
});

server.listen(port, '0.0.0.0', () => {
  log(`listening on http://0.0.0.0:${port} (emulator: http://10.0.2.2:${port})`);
});
