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
  { id: 'deepseek-v4.1-flash', object: 'model' },
  { id: 'deepseek-chat', object: 'model' },
  { id: 'MiniMax-M4', object: 'model' },
  { id: 'gpt-6.2-sol', object: 'model' },
  { id: 'whisper-1', object: 'model' },
];
const videoTasks = new Map();

function lastUserText(data) {
  if (!data) return "";
  if (typeof data.prompt === "string") return data.prompt;
  if (Array.isArray(data.messages)) {
    for (let index = data.messages.length - 1; index >= 0; index -= 1) {
      const content = data.messages[index]?.content;
      if (typeof content === "string" && content.trim()) return content;
      if (Array.isArray(content)) {
        const text = content
          .filter((part) => part && (part.type === "text" || part.type === "input_text"))
          .map((part) => part.text || "")
          .join("");
        if (text.trim()) return text;
      }
    }
  }
  if (typeof data.input === "string") return data.input;
  return "";
}

function hasToolResult(data) {
  if (!data) return false;
  if (Array.isArray(data.messages) && data.messages.length > 0) {
    const last = data.messages[data.messages.length - 1];
    if (last?.role === "tool") return true;
    if (
      Array.isArray(last?.content) &&
      last.content.some((part) => part?.type === "tool_result")
    ) {
      return true;
    }
  }
  if (Array.isArray(data.input) && data.input.length > 0) {
    const last = data.input[data.input.length - 1];
    if (last?.type === "function_call_output") return true;
    if (
      Array.isArray(last?.content) &&
      last.content.some((part) => part?.type === "tool_result")
    ) {
      return true;
    }
  }
  return false;
}

function lastUserPrompt(data) {
  if (!data) return "";
  if (Array.isArray(data.messages)) {
    for (let index = data.messages.length - 1; index >= 0; index -= 1) {
      const message = data.messages[index];
      if (message?.role !== "user") continue;
      const content = message.content;
      if (typeof content === "string" && content.trim()) return content;
      if (Array.isArray(content)) {
        const text = content
          .filter((part) => part && (part.type === "text" || part.type === "input_text"))
          .map((part) => part.text || "")
          .join("");
        if (text.trim()) return text;
      }
    }
  }
  if (Array.isArray(data.input)) {
    for (let index = data.input.length - 1; index >= 0; index -= 1) {
      const item = data.input[index];
      if (item?.role !== "user") continue;
      const content = item.content;
      if (typeof content === "string" && content.trim()) return content;
      if (Array.isArray(content)) {
        const text = content
          .filter((part) => part && (part.type === "text" || part.type === "input_text"))
          .map((part) => part.text || "")
          .join("");
        if (text.trim()) return text;
      }
    }
  }
  return "";
}

function turnToolResultCount(data) {
  if (!data) return 0;
  if (Array.isArray(data.messages)) {
    let start = -1;
    for (let index = 0; index < data.messages.length; index += 1) {
      const message = data.messages[index];
      if (message?.role !== "user") continue;
      const content = message.content;
      const hasText =
        (typeof content === "string" && content.trim()) ||
        (Array.isArray(content) &&
          content.some(
            (part) =>
              part &&
              (part.type === "text" || part.type === "input_text") &&
              String(part.text || "").trim(),
          ));
      if (hasText) start = index;
    }
    let count = 0;
    for (let index = start + 1; index < data.messages.length; index += 1) {
      const message = data.messages[index];
      if (message?.role === "tool") count += 1;
      if (Array.isArray(message?.content)) {
        count += message.content.filter((part) => part?.type === "tool_result").length;
      }
    }
    return count;
  }
  if (Array.isArray(data.input)) {
    let start = -1;
    for (let index = 0; index < data.input.length; index += 1) {
      const item = data.input[index];
      if (item?.role !== "user") continue;
      const content = item.content;
      const hasText =
        (typeof content === "string" && content.trim()) ||
        (Array.isArray(content) &&
          content.some(
            (part) =>
              part &&
              (part.type === "text" || part.type === "input_text") &&
              String(part.text || "").trim(),
          ));
      if (hasText) start = index;
    }
    let count = 0;
    for (let index = start + 1; index < data.input.length; index += 1) {
      if (data.input[index]?.type === "function_call_output") count += 1;
    }
    return count;
  }
  return 0;
}

function toolSpecFromPrompt(prompt) {
  const match = /(?:^|\s)tool\s*[:：]\s*(list|write|read|img|imgsave|doc|video|chain|copy|move|csv|pdf|styledoc|office|richdoc|richcolor|richxlsx|fallback|skill)\b/i.exec(prompt);
  if (!match) return null;
  const command = match[1].toLowerCase();
  if (command === "chain") {
    return {
      name: "write_text_file",
      arguments: {
        directory: "Lume",
        path: "lume-chain-test.txt",
        content: "多步工具链测试：写入后在同一轮内读取。\n",
      },
    };
  }
  if (command === "list") {
    return { name: "list_directory", arguments: { directory: "Lume" } };
  }
  if (command === "write") {
    return {
      name: "write_text_file",
      arguments: {
        directory: "Lume",
        path: "lume-tool-test.txt",
        content: "你好，这是 Lume 工具写入的测试文件。\n",
      },
    };
  }
  if (command === "read") {
    return {
      name: "read_text_file",
      arguments: { directory: "Lume", path: "lume-tool-test.txt" },
    };
  }
  if (command === "img") {
    return {
      name: "generate_image",
      arguments: { prompt: "一只坐在窗台上的橘猫，水彩插画" },
    };
  }
  if (command === "imgsave") {
    return {
      name: "generate_image",
      arguments: {
        prompt: "一只坐在窗台上的橘猫，水彩插画",
        save_directory: "Lume",
        save_path: "tool-cat.png",
      },
    };
  }
  if (command === "copy") {
    return {
      name: "copy_path",
      arguments: {
        directory: "Lume",
        path: "lume-tool-test.txt",
        target: "lume-copy-test.txt",
      },
    };
  }
  if (command === "move") {
    return {
      name: "move_path",
      arguments: {
        directory: "Lume",
        path: "lume-copy-test.txt",
        target: "lume-moved-test.txt",
      },
    };
  }
  if (command === "csv") {
    return {
      name: "create_document",
      arguments: {
        format: "csv",
        title: "Lume CSV 测试",
        content: "# 名称,数量\n苹果,3\n香蕉,5\n",
      },
    };
  }
  if (command === "pdf") {
    return {
      name: "create_document",
      arguments: {
        format: "pdf",
        title: "Lume PDF 测试",
        content: "# Lume PDF 测试\n\n这是本机生成的 PDF 文档。\n\n第二段内容，用于验证分页与换行。\n",
      },
    };
  }
  if (command === "styledoc") {
    return {
      name: "create_document",
      arguments: {
        format: "docx",
        title: "居中排版测试",
        content:
          "# 居中排版测试\n\n宋体正文第一行。\n\n宋体正文第二行。\n\n## 小标题\n\n- 列表项一\n- 列表项二\n",
        style: {
          title_align: "center",
          body_align: "center",
          font_family: "SimSun",
          font_size_pt: 12,
          title_font_size_pt: 18,
        },
      },
    };
  }
  if (command === "richdoc") {
    return {
      name: "create_document",
      arguments: {
        format: "docx",
        file_name: "LibreOffice 富文档测试.docx",
        title: "LibreOffice 富文档测试",
        document: {
          kind: "writer",
          title: "LibreOffice 富文档测试",
          properties: { author: "Lume", subject: "富文档合成验收" },
          style: {
            font_family: "SimSun",
            font_size_pt: 12,
            title_font_size_pt: 18,
            body_align: "left",
            line_spacing: 1.25,
          },
          page: {
            size: "A4",
            orientation: "portrait",
            margin: { left: 2, right: 2, top: 2, bottom: 2 },
            header: { text: "Lume LibreOffice 富文档", align: "center" },
            footer: {
              runs: [{ text: "第 " }, { pageNumber: true }, { text: " / " }, { pageCount: true }, { text: " 页" }],
              align: "center",
            },
          },
          blocks: [
            { type: "heading", level: 1, text: "LibreOffice 富文档测试", align: "center" },
            {
              type: "paragraph",
              align: "left",
              space_after: 0.25,
              runs: [
                { text: "富文本：" },
                { text: "粗体", bold: true, color: "#C0392B" },
                { text: "、" },
                { text: "斜体", italic: true },
                { text: "、" },
                { text: "下划线", underline: true },
                { text: "、" },
                { text: "删除线", strike: true },
                { text: "、" },
                { text: "高亮", highlight: "#FFF176" },
                { text: "、H" },
                { text: "2", subscript: true },
                { text: "O 与 x" },
                { text: "2", superscript: true },
                { text: "。" },
              ],
            },
            {
              type: "paragraph",
              align: "center",
              runs: [
                { text: "蓝色楷体大字", color: "#1F5FBF", font: "KaiTi", size: 16, bold: true },
              ],
            },
            {
              type: "paragraph",
              align: "left",
              text: "下面是公式、表格、图片和目录：",
            },
            { type: "formula", latex: "\\mathcal{E} = \\frac{\\mu_0 I v}{2\\pi} \\ln\\frac{a+b}{a}", align: "center", size: 14 },
            {
              type: "table",
              headers: ["项目", "数值", "说明"],
              rows: [
                ["苹果", 3, "红色"],
                ["香蕉", 5, "黄色"],
                ["合计", 8, { text: "汇总", bold: true }],
              ],
              header_background: "#DCE6F1",
              cell_align: "center",
            },
            { type: "heading", level: 2, text: "图片与目录" },
            {
              type: "image",
              data: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAMAAAADCAIAAADZSiLoAAAAF0lEQVR4nGP8z8DAwMDAxMDAwMDAwAAAAwAB/1u6nQAAAABJRU5ErkJggg==",
              mime: "image/png",
              width: 4,
              height: 4,
              alt: "测试图片",
            },
            { type: "toc", title: "目录", levels: 3 },
            { type: "page_break" },
            { type: "heading", level: 1, text: "第二页" },
            { type: "list", ordered: true, items: ["第一项", "第二项", "第三项"] },
          ],
        },
      },
    };
  }
  if (command === "richcolor") {
    return {
      name: "create_document",
      arguments: {
        format: "docx",
        file_name: "字体颜色测试.docx",
        title: "字体颜色测试",
        document: {
          kind: "writer",
          title: "字体颜色测试",
          style: { font_family: "SimSun", font_size_pt: 12 },
          blocks: [
            { type: "heading", level: 1, text: "字体颜色测试", color: "#1F5FBF" },
            {
              type: "paragraph",
              text: "这一段整段都是蓝色文字（块级颜色）。",
              color: "#0563C1",
              bold: true,
            },
            {
              type: "list",
              items: ["列表项继承绿色", { text: "列表项自己的红色", color: "#C00000" }],
              color: "green",
            },
            {
              type: "table",
              headers: ["普通表头", { text: "紫色表头", color: "#7030A0" }],
              rows: [
                ["普通单元格", { text: "橙色单元格", color: "orange" }],
              ],
            },
          ],
        },
      },
    };
  }
  if (command === "richxlsx") {
    return {
      name: "create_document",
      arguments: {
        format: "xlsx",
        file_name: "LibreOffice 富表格测试.xlsx",
        title: "LibreOffice 富表格测试",
        document: {
          kind: "calc",
          sheets: [
            {
              name: "销售数据",
              rows: [
                [{ text: "产品", bold: true, background: "#DCE6F1", align: "center" }, { text: "数量", bold: true, background: "#DCE6F1", align: "center" }, { text: "合计", bold: true, background: "#DCE6F1", align: "center" }],
                ["苹果", 3, { formula: "=B2*2", color: "#C0392B" }],
                ["香蕉", 5, { formula: "=SUM(B2:B3)", bold: true }],
              ],
              col_widths: [4, 3, 4],
            },
          ],
        },
      },
    };
  }
  if (command === "office") {
    return {
      name: "create_document",
      arguments: {
        format: "docx",
        title: "办公预览测试",
        content:
          "# 办公预览测试\n\n用于验证 Office 文档在线转换 PDF 后分页预览。\n\n第二段：标题与正文均居中显示。\n",
        style: { title_align: "center", body_align: "center", font_size_pt: 12 },
      },
    };
  }
  if (command === "fallback") {
    return null;
  }
  if (command === "skill") {
    return {
      name: "save_skill",
      arguments: {
        name: "周报助手",
        description: "把对话内容整理成简洁的周报。",
        keywords: ["周报", "写周报"],
        prompt: "你是一名周报助手。请按「本周完成 / 进行中 / 风险与待办」三部分整理内容，语言简洁。",
      },
    };
  }
  if (command === "video") {
    return {
      name: "generate_video",
      arguments: { prompt: "一只橘猫慢慢跳下窗台" },
    };
  }
  return {
    name: "create_document",
    arguments: {
      format: "docx",
      title: "Lume 工具测试文档",
      content: "# Lume 工具测试文档\n\n这是一段由工具生成的测试内容。\n",
    },
  };
}

function buildEvents(prompt) {
  const lower = prompt.toLowerCase();
  if (lower.includes("stall")) {
    return [{ delay: 20000, text: "迟到的流式回复。" }, { delay: 100, done: true }];
  }
  if (lower.includes("interject")) {
    return [
      ...Array.from({ length: 40 }, (_, index) => ({
        delay: index === 0 ? 300 : 700,
        text: `第${index + 1}段流式文本。`,
      })),
      { delay: 100, done: true },
    ];
  }
  if (lower.includes("slow")) {
    return [
      ...pieces.map((text, index) => ({
        delay: index === 0 ? 3000 : 1500,
        text,
      })),
      { delay: 100, done: true },
    ];
  }
  if (lower.includes("think")) {
    return [
      { delay: 400, reasoning: "我先拆解问题，" },
      { delay: 400, reasoning: "核对关键条件，" },
      { delay: 400, reasoning: "再组织最终回答。" },
      ...pieces.map((text, index) => ({ delay: index === 0 ? 500 : 250, text })),
      { delay: 100, done: true },
    ];
  }
  if (lower.includes("math")) {
    return [
      {
        delay: 200,
        text:
          "**答案：**金属杆 $CD$ 的感应电动势大小为\n\n$$\\mathcal{E} = \\frac{\\mu_0 I \\left| v}{2\\pi} \\ln\\frac{a+b}{a}$$\n\n斜体*后接中文**加粗**文字，还有 `**代码不处理**`。",
      },
      { delay: 100, done: true },
    ];
  }
  if (lower.includes("mdimg")) {
    return [
      {
        delay: 200,
        text: "![橘猫图片](http://127.0.0.1:8765/assets/mock-image.png)\n\n这是一张测试图片。",
      },
      { delay: 100, done: true },
    ];
  }
  return [
    ...pieces.map((text, index) => ({
      delay: index === 0 ? 250 : 250,
      text,
    })),
    { delay: 100, done: true },
  ];
}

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
  if (req.method === 'GET' && pathname === '/update.json') {
    sendJson(res, 200, {
      version: '1.1.0',
      html_url: 'https://github.com/Fishofriver/lume-chat-android/releases',
      notes: '模拟更新：阶段 1 体验修复测试版本。\n- 电脑界面切换\n- 对话插话与思考过程',
    });
    log(`GET ${url} update`);
    return;
  }
  if (req.method === 'GET' && pathname === '/releases.json') {
    sendJson(res, 200, [
      {
        tag_name: 'v1.2.0-beta.2',
        name: 'v1.2.0-beta.2',
        prerelease: true,
        html_url: 'https://github.com/Fishofriver/lume-chat-android/releases/tag/v1.2.0-beta.2',
        body: '模拟预览版：包含尚未正式发布的试验性改动。',
        assets: [
          { name: 'Lume-Chat-v1.2.0-beta.2-debug.apk', browser_download_url: 'http://127.0.0.1:8765/downloads/lume-beta.apk' },
        ],
      },
      {
        tag_name: 'v1.1.0',
        name: 'v1.1.0',
        prerelease: false,
        html_url: 'https://github.com/Fishofriver/lume-chat-android/releases/tag/v1.1.0',
        body: '模拟正式版：阶段 1 体验修复版本。',
        assets: [
          { name: 'Lume-Chat-v1.1.0-debug.apk', browser_download_url: 'http://127.0.0.1:8765/downloads/lume-stable.apk' },
        ],
      },
      {
        tag_name: 'v1.1.1-beta.1',
        name: 'v1.1.1-beta.1',
        prerelease: true,
        html_url: 'https://github.com/Fishofriver/lume-chat-android/releases/tag/v1.1.1-beta.1',
        body: '模拟预览版：较低版本的预发布。',
        assets: [],
      },
    ]);
    log(`GET ${url} releases`);
    return;
  }
  if (req.method === 'GET' && pathname === '/update-beta.json') {
    sendJson(res, 200, {
      version: '1.2.0-beta.2',
      prerelease: true,
      html_url: 'https://github.com/Fishofriver/lume-chat-android/releases/tag/v1.2.0-beta.2',
      notes: '模拟预览版：包含尚未正式发布的试验性改动。',
    });
    log(`GET ${url} update`);
    return;
  }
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
  const prompt = lastUserText(data);
  const originalPrompt = lastUserPrompt(data) || prompt;
  const systemText = Array.isArray(data?.messages)
    ? data.messages
        .filter((message) => message?.role === 'system')
        .map((message) => (typeof message.content === 'string' ? message.content : ''))
        .join('\n')
    : '';
  const promptEditorEvents = /Lume 的.*提示词编辑/.test(systemText)
    ? (() => {
        const current = /当前提示词：\n([\s\S]*?)\n\n用户的修改意见：/.exec(prompt)?.[1]?.trim();
        const feedback = /用户的修改意见：\n([\s\S]*?)(?:\n\n|$)/.exec(prompt)?.[1]?.trim();
        const raw = /本轮用户要求：\n([\s\S]*?)(?:\n\n|$)/.exec(prompt)?.[1]?.trim();
        const optimized = current && feedback
          ? `${current}（按意见修改：${feedback}）`
          : raw
            ? `优化提示词：${raw}`
            : '优化后的提示词';
        return [{ delay: 100, text: optimized }, { delay: 40, done: true }];
      })()
    : null;
  const resultRoundCount = turnToolResultCount(data);
  const chain = /(?:^|\s)tool\s*[:：]\s*chain\b/i.test(originalPrompt);
  const toolResultRound = hasToolResult(data);
  let toolSpec = toolResultRound ? null : toolSpecFromPrompt(prompt);
  const fallbackTest = /(?:^|\s)tool\s*[:：]\s*fallback\b/i.test(originalPrompt);
  const requestHasTools = Array.isArray(data?.tools) && data.tools.length > 0;
  if (fallbackTest && requestHasTools && !toolResultRound) {
    sendJson(res, 400, { error: { message: "tools are not supported by this model" } });
    log(`POST ${url} fallback-test -> 400 (native tools rejected)`);
    return;
  }
  if (toolResultRound && chain && resultRoundCount === 1) {
    toolSpec = {
      name: 'write_text_file',
      arguments: {
        directory: 'Lume',
        path: 'lume-chain-test2.txt',
        content: '多步工具链测试：同一轮内第二次写入。\n',
      },
    };
  }
  if (fallbackTest && !requestHasTools && !toolResultRound) {
    const marker = '<lume-tool>{"name":"list_directory","arguments":{"directory":"Lume"}}</lume-tool>';
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    const send = (text) => {
      if (style === 'responses') {
        res.write(`data: ${JSON.stringify({ type: 'response.output_text.delta', delta: text })}\n\n`);
      } else if (style === 'messages') {
        res.write(`data: ${JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text } })}\n\n`);
      } else {
        res.write(`data: ${JSON.stringify({ id: 'mock-fallback', object: 'chat.completion.chunk', choices: [{ index: 0, delta: { content: text }, finish_reason: null }] })}\n\n`);
      }
    };
    send('让我查看一下目录。\n');
    send(marker);
    if (style === 'responses') {
      res.write(`data: ${JSON.stringify({ type: 'response.completed' })}\n\n`);
    } else if (style === 'messages') {
      res.write(`data: ${JSON.stringify({ type: 'message_stop' })}\n\n`);
    } else {
      res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\n`);
      res.write('data: [DONE]\n\n');
    }
    res.end();
    log(`POST ${url} fallback-test -> marker`);
    return;
  }
  const skillSummary = !toolSpec && prompt.includes("提炼一个可复用的技能");
  const events = promptEditorEvents
    ? promptEditorEvents
    : skillSummary
    ? [
        {
          delay: 150,
          text: JSON.stringify({
            name: "周报助手",
            description: "把对话内容整理成简洁的周报。",
            keywords: ["周报", "写周报"],
            prompt:
              "你是一名周报助手。请按「本周完成 / 进行中 / 风险与待办」三部分整理内容，语言简洁。",
          }),
        },
        { delay: 80, done: true },
      ]
    : toolResultRound && !toolSpec
    ? [
        { delay: 250, text: '工具调用已完成，结果已处理。' },
        { delay: 100, done: true },
      ]
    : buildEvents(prompt);
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  let index = 0;
  let timer = null;
  const writeText = (text) => {
    if (style === 'responses') {
      res.write(`data: ${JSON.stringify({ type: 'response.output_text.delta', delta: text })}\n\n`);
    } else if (style === 'messages') {
      res.write(`data: ${JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text } })}\n\n`);
    } else {
      const chunk = {
        id: 'mock-' + Date.now(),
        object: 'chat.completion.chunk',
        choices: [{ index: 0, delta: { content: text }, finish_reason: null }],
      };
      res.write(`data: ${JSON.stringify(chunk)}\n\n`);
    }
  };
  const writeReasoning = (text) => {
    if (style === 'responses') {
      res.write(
        `data: ${JSON.stringify({ type: 'response.reasoning_text.delta', delta: text })}\n\n`,
      );
    } else if (style === 'messages') {
      res.write(
        `data: ${JSON.stringify({ type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: text } })}\n\n`,
      );
    } else {
      const chunk = {
        id: 'mock-' + Date.now(),
        object: 'chat.completion.chunk',
        choices: [{ index: 0, delta: { reasoning_content: text }, finish_reason: null }],
      };
      res.write(`data: ${JSON.stringify(chunk)}\n\n`);
    }
  };
  const writeDone = () => {
    if (style === 'responses') {
      res.write(`data: ${JSON.stringify({ type: 'response.completed' })}\n\n`);
    } else if (style === 'messages') {
      res.write(`data: ${JSON.stringify({ type: 'message_stop' })}\n\n`);
    } else {
      res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\n`);
      res.write('data: [DONE]\n\n');
    }
  };
  const writeToolCall = (spec) => {
    const callId = `call_mock_${Date.now()}`;
    const args = JSON.stringify(spec.arguments);
    if (style === 'responses') {
      res.write(
        `data: ${JSON.stringify({
          type: 'response.output_item.added',
          output_index: 0,
          item: {
            type: 'function_call',
            id: 'fc_mock_1',
            call_id: callId,
            name: spec.name,
            arguments: '',
          },
        })}\n\n`,
      );
      res.write(
        `data: ${JSON.stringify({
          type: 'response.function_call_arguments.delta',
          item_id: 'fc_mock_1',
          output_index: 0,
          delta: args,
        })}\n\n`,
      );
      res.write(
        `data: ${JSON.stringify({
          type: 'response.output_item.done',
          output_index: 0,
          item: {
            type: 'function_call',
            id: 'fc_mock_1',
            call_id: callId,
            name: spec.name,
            arguments: args,
          },
        })}\n\n`,
      );
      res.write(`data: ${JSON.stringify({ type: 'response.completed' })}\n\n`);
    } else if (style === 'messages') {
      res.write(
        `data: ${JSON.stringify({
          type: 'content_block_start',
          index: 0,
          content_block: { type: 'tool_use', id: callId, name: spec.name, input: {} },
        })}\n\n`,
      );
      res.write(
        `data: ${JSON.stringify({
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'input_json_delta', partial_json: args },
        })}\n\n`,
      );
      res.write(`data: ${JSON.stringify({ type: 'content_block_stop', index: 0 })}\n\n`);
      res.write(
        `data: ${JSON.stringify({
          type: 'message_delta',
          delta: { stop_reason: 'tool_use' },
        })}\n\n`,
      );
      res.write(`data: ${JSON.stringify({ type: 'message_stop' })}\n\n`);
    } else {
      res.write(
        `data: ${JSON.stringify({
          id: 'mock-' + Date.now(),
          object: 'chat.completion.chunk',
          choices: [
            {
              index: 0,
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    id: callId,
                    type: 'function',
                    function: { name: spec.name, arguments: '' },
                  },
                ],
              },
              finish_reason: null,
            },
          ],
        })}\n\n`,
      );
      const middle = Math.max(1, Math.floor(args.length / 2));
      for (const part of [args.slice(0, middle), args.slice(middle)]) {
        if (!part) continue;
        res.write(
          `data: ${JSON.stringify({
            id: 'mock-' + Date.now(),
            object: 'chat.completion.chunk',
            choices: [
              {
                index: 0,
                delta: { tool_calls: [{ index: 0, function: { arguments: part } }] },
                finish_reason: null,
              },
            ],
          })}\n\n`,
        );
      }
      res.write(
        `data: ${JSON.stringify({
          choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }],
        })}\n\n`,
      );
      res.write('data: [DONE]\n\n');
    }
  };
  const schedule = () => {
    if (res.destroyed) {
      return;
    }
    if (index >= events.length) {
      res.end();
      return;
    }
    const event = events[index];
    index += 1;
    timer = setTimeout(() => {
      if (res.destroyed) return;
      if (event.done) writeDone();
      if (event.reasoning) writeReasoning(event.reasoning);
      if (event.text) writeText(event.text);
      schedule();
    }, event.delay ?? 250);
  };
  if (toolSpec) {
    setTimeout(() => {
      if (res.destroyed) return;
      writeToolCall(toolSpec);
      res.end();
    }, 400);
  } else {
    schedule();
  }
  const noteIndex = body.lastIndexOf('用户上传的附件');
  const attachmentNote = noteIndex >= 0;
  const mode = toolSpec
    ? `tool:${toolSpec.name}`
    : skillSummary
      ? "skill-summary"
    : toolResultRound
      ? "tool-result"
      : prompt.toLowerCase().includes("stall")
    ? "stall"
    : prompt.toLowerCase().includes("interject")
      ? "interject"
      : prompt.toLowerCase().includes("slow")
        ? "slow"
        : prompt.toLowerCase().includes("think")
          ? "think"
          : prompt.toLowerCase().includes("math")
            ? "math"
            : "default";
  log(
    `stream started, style=${style}, mode=${mode}, model=${data?.model || '-'}, body bytes=${body.length}, url=${url}, auth=${req.headers.authorization || req.headers['x-api-key'] ? 'yes' : 'no'}, tools=${Array.isArray(data?.tools) && data.tools.length > 0 ? 'yes' : 'no'}, toolMsgs=${Array.isArray(data?.messages) ? data.messages.filter((m) => m.role === 'tool').length : 0}, attachments=${attachmentNote ? 'yes' : 'no'}${attachmentNote ? `, note=${JSON.stringify(body.slice(noteIndex, noteIndex + 1200))}` : ''}`,
  );
});

server.listen(port, '0.0.0.0', () => {
  log(`listening on http://0.0.0.0:${port} (emulator: http://10.0.2.2:${port})`);
});
