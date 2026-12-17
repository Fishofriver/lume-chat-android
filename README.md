# Lume Chat

一个独立实现、交互体验接近现代 AI 聊天产品的本地 Web 应用。

> 第一次使用请先阅读 **[使用教程](./USAGE.md)**。
>
> **独立产品声明**
> Lume Chat 是独立实现，不隶属于、不受任何模型提供商赞助或认可，也不代表任何官方产品。界面、Logo 和文案均为本项目原创，没有使用第三方官方 Logo 或品牌视觉。GPT、Grok、Claude、DeepSeek 等服务商名称只用于说明可接入的兼容接口；接口地址、API Key 和模型由你在应用内自行配置。

---

## 功能概览

- **多服务商**：在应用内添加 GPT、Grok、Claude、DeepSeek 或其他兼容接口，每个服务商独立保存接口地址、API Key 和模型列表
- **模型分组**：顶部模型下拉框按服务商分组；每个服务商各自显示自己的模型
- **应用内配置**：无需改 `.env`、无需登录；在「设置 → 服务商」里添加、编辑、删除、拉取模型
- **对话 / 生图 / 生视频三分区**：生图与生视频使用当前选中的对话模型先优化提示词，也可以关闭这一步
- **按模型能力选择媒体参数**：比例、尺寸、质量、清晰度、时长、张数、参考图、首帧 / 尾帧按模型能力显示
- **连续媒体修改**：生图可基于上一张生成图继续修改；生视频可基于上一段视频继续编辑（xAI `grok-imagine-video`）
- **聊天附件**：图片、PDF、Word、Excel、PowerPoint、文本 / Markdown / CSV / JSON、音频和视频
- **公式与文件输出**：KaTeX 数学公式；回答可导出 txt / md / docx / xlsx / pptx；AI 可以直接生成带下载按钮的文件
- **电脑版 / PWA**：顶栏提供独立的电脑版按钮，浅色与深色切换彼此独立；支持安装为本地 PWA
- **接口类型**：
  - OpenAI Chat Completions：GPT、Grok、DeepSeek、Kimi 等大多数兼容接口
  - OpenAI Responses：支持 Responses API 的服务商或中转
  - Anthropic Messages：Claude 及兼容 Anthropic Messages 的接口
- 左侧会话栏：新建、切换、重命名、删除会话
- 多行输入框：`Enter` 发送，`Shift + Enter` 换行，兼容中文输入法组合状态
- 流式回复、停止生成、重新生成、错误重试
- 复制消息、复制代码、编辑用户消息后重新发送
- Markdown 标题/段落/列表/引用/链接/表格/任务列表
- 代码语言标签、语法高亮、复制按钮
- 模型、温度、系统提示词设置
- 主题：设置里可选浅色 / 深色 / 跟随系统；顶栏的浅/深色按钮可直接切换，不再和“跟随系统”或电脑版混在一起
- 电脑版视图：顶栏独立的小电脑按钮一键切到桌面宽度布局并整页缩放适配当前屏幕；再次点击显示“退出电脑版”即可回到手机界面；刷新后保留
- 可安装为桌面 PWA：Lume 自有图标、manifest、Service Worker
- 匿名会话 ID；刷新后会话仍在
- 基础限流、来源校验、服务端密钥隔离
- 空状态、加载状态、错误状态、停止生成状态
- 键盘可达、焦点环、语义化标签和错误提示

---

## 预览

![Lume 桌面端](docs/preview-desktop.png)

![Lume 移动端](docs/preview-mobile.png)

多服务商设置：

![Lume 服务商设置](docs/preview-providers.png)

![Lume 编辑服务商](docs/preview-provider-edit.png)

> 截图来自本地模拟上游的界面测试，展示的是 Lume 自己的品牌、布局和交互。

---

## 多模态与附件

- **图片**：当前对话模型支持视觉时直接作为图片输入；否则自动使用已配置的视觉模型（优先 `Qwen3-VL`）生成描述后再交给当前对话模型。
- **参考图数量**：按模型真实能力显示：GPT Image 最多 16 张、Grok Image 2.0 最多 5 张、Qwen Image Edit 2509 最多 3 张；支持自动比例的模型可在上传参考图后选择“保持参考图比例（自动）”。
- **输入框自适应**：生图 / 生视频提示词输入框空白时保持一行高度，随输入内容自动增高，最高显示四行，再多则在输入框内滚动；发送后缩回一行。
- **参数收纳**：生图 / 生视频参数栏可收起，默认收起并记住每个分区的状态；收起时显示当前比例、质量、张数、清晰度、时长、参考图数量等摘要，需要上传参考图或调整参数时点“展开参数”。
- **媒体历史对话**：生图和生视频各自保存多段历史；点“新对话”不会清空旧记录，顶部“历史”可切换或删除旧对话；旧版单线程历史会自动迁移为第一段对话，并即时写入本地存储。
- **消息中的参考图**：发送后的用户消息会在文字上方显示参考图缩略图（视频首帧/尾帧带标签），不再显示“附带 N 张参考图”；点击缩略图可查看原图。原图保存在 Lume 文件存储中，刷新后也能打开。
- **视频生成方式**：分为“文字”“首尾帧”“参考图”三种，互不混用。首尾帧锁定视频开头/结尾并自动采用参考帧比例；参考图只引导人物、物体或场景，不锁定首帧。Grok Imagine Video 1.5 支持最多 14 张参考图（最长 15 秒、最高 720p），经典版最多 7 张（最长 10 秒、最高 720p）；编辑视频时继承源视频比例。
- **MiniMax 官方媒体**：已接入 `MiniMax-H3-Image` / `MiniMax-H3-Image-Highspeed`（文生图、最多 16 张参考图、单次最多 10 张）和 `MiniMax-H3` / `H3-Highspeed` / `H3-Lite` / `H3-Max`（文字、首尾帧、最多 9 张参考图视频）。MiniMax 官方 `/models` 只返回语言模型，拉取模型时 Lume 会自动补入上述 H3 媒体型号并给出提示。
- **文档**：PDF、DOCX、XLSX、PPTX、TXT、Markdown、CSV、JSON 会抽取文字提供给模型。
- **音频 / 视频**：用 `ffmpeg` 提取音轨并调用已配置的语音转写模型（例如 `FunAudioLLM/SenseVoiceSmall` 或 `Qwen3-ASR`）。视频还会抽取关键帧，用视觉模型解析画面；音轨最多转写前 5 分钟。
- **视频参考**：首帧 / 尾帧使用各视频模型自己的能力；xAI `grok-imagine-video-1.5` 支持首尾帧，`grok-imagine-video` 支持继续编辑上一段视频。
- **文件导出**：对话回答可导出为 `txt`、`md`、`docx`、`xlsx`、`pptx`；AI 可按文件块格式主动交付带下载按钮的文件。
- **运行依赖**：音频 / 视频处理需要系统 `ffmpeg`、`ffprobe`；PDF 文字抽取需要 `python3` + PyMuPDF（`fitz`）。媒体与附件不依赖额外插件，也不需要共享登录凭据。
- **存储**：生成的媒体、导出文件、上传附件和抽取缓存位于数据目录的 `media/`、`files/`、`attachment-cache/` 中，权限尽量收紧。

## 部署

- 标准 Next.js 部署：`npm ci` → `npm run build` → `npm start`。
- 默认只监听 `127.0.0.1:3000`；如需从其他设备访问，请自行加认证、反向代理和 HTTPS。
- `data/` 会保存服务商配置、生成文件、附件和缓存；它们属于用户数据，不应提交到 Git，请自行备份。
- 可选依赖：音视频处理需要 `ffmpeg` / `ffprobe`；PDF 文字抽取需要 `python3` 与 PyMuPDF。

---

## 技术栈

- Next.js 15（App Router）+ React 19 + TypeScript
- Tailwind CSS 3
- API Route Handlers（Node runtime）
- SSE 流式响应
- `react-markdown` + `remark-gfm`
- `rehype-sanitize` + `rehype-highlight`（highlight.js）
- `zod` 请求校验
- `lucide-react` 图标
- 服务端文件存储：`data/providers.json`（服务商与密钥，权限 600）
- 浏览器 `localStorage`：会话与界面设置（不含 API Key）
- Web App Manifest + 192/512/maskable 图标 + Service Worker

---

## 项目结构

```text
lume-chat/
├─ app/
│  ├─ api/
│  │  ├─ chat/route.ts                  # POST /api/chat 多服务商代理与 SSE 转发
│  │  ├─ models/route.ts                # GET /api/models 按服务商分组的公开模型
│  │  ├─ providers/route.ts             # GET/POST 服务商管理
│  │  └─ providers/models/route.ts      # POST 从服务商读取模型列表
│  ├─ error.tsx
│  ├─ globals.css
│  ├─ icon.svg
│  ├─ layout.tsx
│  └─ page.tsx
├─ components/
│  ├─ ChatApp.tsx
│  ├─ Composer.tsx
│  ├─ EmptyState.tsx
│  ├─ Logo.tsx
│  ├─ Markdown.tsx
│  ├─ MessageItem.tsx
│  ├─ MessageList.tsx
│  ├─ Modal.tsx
│  ├─ ModelSelect.tsx
│  ├─ ProviderManager.tsx
│  ├─ PwaRegister.tsx
│  ├─ SettingsDialog.tsx
│  ├─ Sidebar.tsx
│  └─ TopBar.tsx
├─ lib/
│  ├─ client/
│  │  ├─ storage.ts
│  │  ├─ stream.ts
│  │  └─ use-media-query.ts
│  ├─ server/
│  │  ├─ config.ts
│  │  ├─ http.ts
│  │  ├─ providers.ts
│  │  ├─ rate-limit.ts
│  │  ├─ upstream.ts
│  │  └─ validation.ts
│  ├─ model-selection.ts
│  └─ types.ts
├─ public/
│  ├─ manifest.webmanifest
│  ├─ sw.js
│  └─ icons/
├─ docs/
├─ data/                                 # 运行时生成，已 gitignore
│  └─ providers.json
├─ .env.example
├─ package.json
├─ package-lock.json
├─ next.config.mjs
├─ postcss.config.mjs
├─ tailwind.config.ts
├─ tsconfig.json
├─ USAGE.md                              # 使用与部署教程
├─ LICENSE                               # MIT 许可证
└─ README.md
```

---

## 快速开始

要求：Node.js 20.9+，npm。

```bash
npm install
npm run dev
```

打开 <http://localhost:3000>。

生产模式：

```bash
npm run build
npm start
```

`.env.local` 现在**不是必需的**。服务商和 API Key 直接在应用里配置：

1. 打开右上角「设置」。
2. 进入「服务商」页签，点「添加」。
3. 填写名称、接口地址、接口类型、API Key。
4. 点「从接口拉取」自动获取模型，或者在「模型 ID」里每行手填一个。
5. 保存。
6. 关闭设置，在顶部模型下拉框里选择该服务商的模型。

API Key 会提交到本机服务端并保存在 `data/providers.json`（权限 600），不会写入浏览器 `localStorage`，也不会再返回给页面。已保存的密钥在编辑服务商时不会回显；留空保存会保留原密钥。

### 服务商配置示例

以下只是常见接口示例，具体可用模型请以你的账号和服务商文档为准：

| 名称（自定义） | base URL | 接口类型 |
|---|---|---|
| GPT | `https://api.openai.com/v1` | OpenAI Chat Completions 或 OpenAI Responses |
| Grok | `https://api.x.ai/v1` | OpenAI Chat Completions |
| Claude | `https://api.anthropic.com/v1` | Anthropic Messages |
| DeepSeek | `https://api.deepseek.com/v1` | OpenAI Chat Completions |
| MiniMax | `https://api.minimax.cn/v1` 或 `https://api.minimax.io/v1` | OpenAI Chat Completions |
| 中转站 | 中转站给出的 `/v1` 基地址 | 根据中转站支持的协议选择 |

说明：

- 填的是 API 根地址（通常以 `/v1` 结尾），不是完整的 `/chat/completions` 地址。
- 如果服务商不提供 `/models` 接口，「从接口拉取」会失败，此时手动填写模型 ID 即可。
- MiniMax 官方 `/models` 不包含图片/视频型号；拉取后会自动补入 H3 系列，勾选并保存即可。
- 本地不需要密钥的服务（例如本机推理服务）可以留空 API Key。
- 模型 ID 必须与服务商返回的 ID 一致。
- 如果某个服务商支持多种协议，选择其文档支持的接口类型；选错时通常会在聊天请求时报 4xx，可改成另一种类型再试。

---

## 环境变量

服务商和密钥现在由应用内管理。环境变量主要用于服务端限制，以及**可选的首次启动引导**。完整示例见 [`.env.example`](./.env.example)。

| 变量 | 说明 | 默认 / 示例 |
|---|---|---|
| `LUME_DATA_DIR` | 服务端保存 `providers.json` 的目录。 | `./data` |
| `OPENAI_API_KEY` | 可选首次引导。第一次启动时若 `providers.json` 不存在，会导入为一个服务商。 | 空 |
| `OPENAI_BASE_URL` | 同上，首次引导的接口地址。 | 空 |
| `OPENAI_API_STYLE` | 首次引导接口类型：`chat`、`responses`、`messages`。 | `chat` |
| `MODELS_JSON` | 首次引导模型列表，如 `[{"id":"model-a","label":"Model A"}]`。 | 空 |
| `DEFAULT_MODEL` | 首次引导无 `MODELS_JSON` 时的单模型回退。 | 空 |
| `DEFAULT_TEMPERATURE` | 默认温度，0–2。 | `0.7` |
| `MAX_OUTPUT_TOKENS` | 单次输出 token 上限，客户端不能覆盖。 | `2048` |
| `DEFAULT_SYSTEM_PROMPT` | 客户端未设置系统提示词时使用的默认提示词。 | 内置英文提示词 |
| `MAX_MESSAGES` | 一次请求最多消息数。 | `40` |
| `MAX_MESSAGE_CHARS` | 单条消息最大字符数。 | `12000` |
| `MAX_TOTAL_CHARS` | 所有消息合计最大字符数。 | `48000` |
| `MAX_SYSTEM_PROMPT_CHARS` | 系统提示词最大字符数。 | `4000` |
| `RATE_LIMIT_SESSION` | 每个匿名会话每个窗口的最大请求数。 | `20` |
| `RATE_LIMIT_IP` | 每个 IP 每个窗口的最大请求数。 | `40` |
| `RATE_LIMIT_WINDOW_MS` | 限流窗口毫秒数。 | `60000` |
| `UPSTREAM_TIMEOUT_MS` | 上游请求总超时（包括流式阶段）。 | `120000` |
| `ALLOWED_ORIGINS` | 额外允许跨域调用 `/api/*` 的来源，逗号分隔；不填则只允许同源。 | 空 |

首次引导说明：

- 环境变量只会在 `data/providers.json` 不存在时导入一次；导入后的服务商可在应用内编辑或删除。
- 之后修改环境变量不会覆盖应用内已保存的服务商。
- 服务商管理接口只接受同源请求，不接受 `ALLOWED_ORIGINS` 中的跨域来源。
- 生产/开发默认绑定 `127.0.0.1:3000`；不要把未加访问控制的服务直接暴露到不可信网络。

---

## 实现分阶段说明

### 第一阶段：结构、依赖、环境变量、数据模型

- 项目结构、依赖和脚本见上文与 `package.json`。
- 服务商配置由 `lib/server/providers.ts` 在服务端管理；全局限制在 `lib/server/config.ts`。
- 主要数据模型在 `lib/types.ts`：

```ts
type ProviderApiStyle = "chat" | "responses" | "messages";

interface ProviderRecord {
  id: string;
  name: string;
  baseUrl: string;
  apiStyle: ProviderApiStyle;
  hasKey: boolean;
  models: Array<{ id: string; label: string }>;
}

interface Settings {
  providerId: string;
  model: string;
  temperature?: number;
  systemPrompt: string;
  theme: "light" | "dark" | "system";
  desktopMode: boolean;
}
```

- 浏览器本地存储键：`lume.chat.v1`、`lume.settings.v1`、`lume.session.v1`、`lume.theme.v1`。API Key 不在这些键中。
- 加载时会清洗损坏/不完整的数据；关闭页面时仍在流式状态的消息会被还原为“已停止”。

### 第二阶段：后端代理和流式接口

- `POST /api/chat`：见 `app/api/chat/route.ts`。
- `GET /api/models`：见 `app/api/models/route.ts`。
- 服务商管理：`app/api/providers/route.ts`、`app/api/providers/models/route.ts`。
- 请求体校验在 `lib/server/validation.ts`，服务商存储在 `lib/server/providers.ts`。
- 流程：
  1. 浏览器向同源 `/api/chat` 发送 JSON（匿名 `sessionId`、消息、`providerId`、模型、温度、系统提示词）。
  2. 服务端校验来源、请求体、模型是否属于指定服务商、长度，再按 IP/session 限流。
  3. 服务端从 `data/providers.json` 取出对应服务商的地址、API Key 和接口类型。
  4. 按服务商类型向 `/chat/completions`、`/responses` 或 `/messages` 发起请求。
  5. 上游 SSE 被解析为文本增量，再以 Lume 自己的 SSE 协议转发给浏览器。
  6. 客户端中断请求时，服务端取消上游请求；超时和上游错误映射为安全错误消息。
- 浏览器拿不到保存后的密钥、上游返回头或原始错误体。服务端不记录请求体。

### 第三阶段：前端页面、服务商管理、消息渲染

- `components/ChatApp.tsx` 管理会话、活动服务商/模型、生成状态、停止和重试。
- `components/TopBar.tsx` 把电脑版切换和浅/深色主题分成两个独立按钮；设置里的“主题”仍可选跟随系统。
- `components/ProviderManager.tsx` 管理服务商：添加、编辑、删除、从接口拉取模型。
- `components/SettingsDialog.tsx` 分为「模型与对话」和「服务商」两个页签。
- `components/ModelSelect.tsx` 用原生 `<select>` + `<optgroup>` 按服务商分组。
- `components/Sidebar.tsx`、`MessageList.tsx`、`MessageItem.tsx` 负责会话和消息交互。
- 无登录，`sessionId` 在浏览器首次加载时生成并保存在 `localStorage`。

### 第四阶段：样式、移动端、错误处理、可访问性、PWA

- 主题变量在 `app/globals.css`；支持浅色/深色/跟随系统。
- 电脑版视图：切换 `viewport` 为 1024 宽，让桌面布局生效并由浏览器等比缩小；同时把电脑版状态写入设置，刷新时在首屏脚本中提前应用。
- 移动端：侧栏为抽屉，带遮罩；聊天采用 `h-dvh` 布局，输入区保持在底部。
- Markdown 使用 `rehype-sanitize` 后再高亮；原始 HTML 不渲染。
- 错误状态：未添加服务商、请求 4xx/429、网络失败、流中断、停止生成均可见且有重试入口。
- 可访问性：原生 `<dialog>`、`aria-live` 状态、`aria-label` 图标按钮、语义化结构、focus-visible 焦点环、减少动画偏好。
- PWA：`public/manifest.webmanifest`、`public/sw.js`、`public/icons/`、`components/PwaRegister.tsx`；支持 192/512/maskable 图标和 standalone 启动。
- 图片和图标均为 Lume 自有设计，没有使用 OpenAI 或其他官方 Logo。

### 第五阶段：README 和验收清单

即本文档和下方清单。

---

## API 约定

### `POST /api/chat`

请求：

```json
{
  "sessionId": "8f4b5f1c-8e6b-4fc5-a5a5-f3f7e5a1e9a4",
  "messages": [
    { "role": "user", "content": "你好，介绍一下你自己。" }
  ],
  "providerId": "服务商 id",
  "model": "model-a",
  "temperature": 0.7,
  "systemPrompt": "你是一位简洁、可靠的助手。"
}
```

约束：

- `messages` 至少一条，最后一条必须为 `user`
- 仅允许 `user` / `assistant` 角色
- `model` 必须属于请求指定的服务商；`providerId` 通常由页面自动提供
- 若省略 `providerId`，且该模型只存在于一个服务商下，也可以解析；有歧义时需要明确指定
- `temperature` 0–2（省略时使用服务端默认值）
- `systemPrompt` 省略或为空时使用服务端默认提示词
- 不接受 `maxTokens`、上游地址等客户端参数

流式成功响应：`200 text/event-stream`

```text
data: {"type":"delta","text":"你"}

data: {"type":"delta","text":"好"}

data: {"type":"done"}

```

### `GET /api/models`

只返回公开信息，不含 Key、base URL 或上游请求头：

```json
{
  "providers": [
    {
      "id": "provider-id",
      "name": "GPT",
      "models": [{ "id": "model-a", "label": "Model A" }]
    }
  ],
  "defaultSelection": { "providerId": "provider-id", "model": "model-a" },
  "configured": true,
  "defaults": { "temperature": 0.7, "maxTokens": 2048 },
  "limits": {
    "maxMessages": 40,
    "maxMessageChars": 12000,
    "maxTotalChars": 48000,
    "maxSystemPromptChars": 4000
  }
}
```

### 服务商管理接口

以下接口仅允许同源请求，均不返回 API Key。

**`GET /api/providers`** → `{ "providers": [ ...公开服务商信息... ] }`

**`POST /api/providers`**

保存：

```json
{
  "action": "save",
  "id": "编辑时传，新增时省略",
  "name": "Grok",
  "baseUrl": "https://api.x.ai/v1",
  "apiStyle": "chat",
  "apiKey": "你的 Key；编辑时留空表示不修改",
  "models": ["grok-model-a", "grok-model-b"]
}
```

删除：

```json
{ "action": "delete", "id": "服务商 id" }
```

**`POST /api/providers/models`**

```json
{
  "baseUrl": "https://api.x.ai/v1",
  "apiStyle": "chat",
  "apiKey": "你的 Key；编辑已有服务商时可省略，服务端使用已保存的 Key"
}
```

该接口在服务端请求 `GET {baseUrl}/models` 并返回 `{ "models": ["..."] }`。失败时会返回可读错误，模型也可以在界面手动填写。

---

## 安全与隐私

1. **密钥在服务端**：API Key 通过同源请求提交给本机服务端，保存在 `data/providers.json`（权限 600，目录权限 700）；不会返回给浏览器，也不会写入 `localStorage`。
2. **明文存储提示**：服务端文件是明文 JSON，没有额外的静态加密。请保护设备访问权限、备份和压缩包，不要把 `data/` 提交到 Git 或分享出去；`.gitignore` 已忽略该目录。
3. **本地监听**：开发和生产服务默认绑定 `127.0.0.1:3000`。如果暴露到其他网络，请自行加认证、反向代理和 HTTPS。
4. **管理接口同源**：服务商管理接口只接受同源请求，即使 `ALLOWED_ORIGINS` 允许了其他聊天来源，也不能跨域修改服务商。
5. **请求校验**：zod 校验服务商字段、模型列表和聊天请求的长度、数量、温度等。
6. **限流**：按匿名 `sessionId` 与 IP 做内存固定窗口限流；429 返回 `Retry-After`。
7. **Markdown 防 XSS**：关闭原始 HTML（`skipHtml`）、使用 `defaultUrlTransform`，并先经过 `rehype-sanitize` 再高亮。
8. **日志**：不记录请求体、Authorization 头或 API Key；只记录必要错误状态。
9. **匿名标识**：`sessionId` 是随机 UUID，仅用于限流；没有登录、邮箱或手机号。
10. **会话数据**：仅保存在当前浏览器 `localStorage`，服务器不持久化聊天内容。

生产部署注意：

- 内存限流是单进程的；多实例部署请将 `lib/server/rate-limit.ts` 替换为 Redis 等共享存储。
- `data/providers.json` 适合本机单实例使用；多副本部署需要共享的配置/密钥存储。
- 反向代理后请确保可信地写入 `X-Forwarded-For`，否则 IP 限流可能被伪造。
- 没有账号系统。不要把没有额外访问控制的实例暴露到不受信任的公网。

---

## 桌面 PWA

Lume 已提供：

- `public/manifest.webmanifest`：名称、`start_url`、standalone 模式
- 192/512 PNG 图标和 maskable 图标
- 原创 Lume 渐变图标
- `public/sw.js`：network-first 的最小 Service Worker，只用于满足安装条件，避免缓存旧界面
- `components/PwaRegister.tsx`：生产环境注册 Service Worker

安装方式（浏览器）：

1. 打开 `http://127.0.0.1:3000`
2. 浏览器菜单 →「添加到桌面」→「安装网页应用」
3. 确认名称为 Lume，桌面会出现 Lume 图标
4. 之后从图标打开是独立窗口

> Service Worker 只在生产构建（`npm run build && npm start`）中注册；`npm run dev` 下不注册。安装后如果修改了应用代码，重新构建并刷新/重新打开即可；PWA 本身不会缓存聊天接口。

安装成 PWA 后系统没有浏览器工具栏，所以应用内置了独立的“电脑版”按钮；电脑版中也可以点“退出电脑版”回到手机界面。如果桌面图标里打开的是旧页面，关闭并重新打开一次即可加载更新后的界面。

---

## 验证记录（使用本地模拟上游）

- `npm run typecheck`：通过
- `npm run build`：通过
- `npm run dev`：实际启动并发送流式聊天通过
- 模拟上游验证：
  - OpenAI Chat Completions：GPT 服务商
  - OpenAI Chat Completions：Grok 服务商
  - Anthropic Messages：Claude 服务商
  - OpenAI Responses：Responses 服务商
  - 模型列表拉取、服务商增删改、模型交叉校验
  - 429 限流、400 校验、403 跨域拒绝
  - 客户端中止后上游请求取消
  - 非流式上游响应转换为流式
- Chromium / Playwright 界面测试：
  - 应用内添加 GPT/Grok/Claude 服务商
  - 拉取模型、手动填写模型
  - 顶部模型下拉框按服务商分组
  - 通过不同服务商发送消息
  - 保存后页面和 localStorage 不出现 API Key
  - 编辑服务商时不重新输入 Key 仍可拉取模型
  - 刷新后服务商、模型分组和选中模型保留
  - 删除当前服务商后自动回退到可用模型
  - 全程浏览器控制台无运行时错误
  - 手机视口下独立电脑版按钮进入/退出桌面布局；实际布局视口 1024、侧栏固定、页面等比缩小且无横向溢出
  - 刷新后电脑版状态保留；真实桌面宽度下不显示手机版电脑按钮
  - 顶栏主题按钮直接切换浅/深色，不再经过“跟随系统”

PWA 安装、桌面图标与独立窗口另外在 Android 系统浏览器中验证过。

> 以上为本地模拟上游的验证；真实服务商的模型表现、配额、参数兼容性和内容策略以实际服务商为准。

---

## 验收清单

| 验收项 | 状态 | 说明 |
|---|---|---|
| `npm install && npm run dev` 可启动 | ✅ | 已实际运行 |
| 可在应用内配置模型服务商 | ✅ | 设置 → 服务商；无需手动改 env |
| 不限于 GPT，也支持 Grok 等其他服务商 | ✅ | OpenAI Chat Completions、Responses、Anthropic Messages 三类接口 |
| 模型下拉框按服务商分组 | ✅ | 原生 `<select>` + `<optgroup>` |
| 前端不保存、不显示已保存的 API Key | ✅ | Key 只提交到服务端，页面与 localStorage 无 Key |
| 可新建会话、发送、停止、复制、重新生成 | ✅ | 已实现并验证 |
| 刷新后会话仍在 | ✅ | localStorage，输入含防抖和 `pagehide` 保存 |
| 移动端可用 | ✅ | 抽屉侧栏、`h-dvh`、底部输入区 |
| 电脑版与浅/深色按钮独立 | ✅ | 小电脑按钮切换桌面布局；主题按钮直接切换浅/深色；设置中可选跟随系统 |
| PWA 图标可安装 | ✅ | manifest、图标、Service Worker |
| README 说明环境变量、启动、代理、安全 | ✅ | 见本文档 |

---

## 设计与限制

- 产品名称为 **Lume**，图标和视觉元素为原创，不使用任何官方 Logo 或品牌视觉。
- 会话持久化只使用浏览器本地存储；没有实现服务端会话数据库或登录。
- 视频附件目前最多转写前 5 分钟音轨，并以关键帧交给视觉模型；长视频不会逐帧分析。
- 图片能否直接输入取决于当前对话模型是否支持视觉；不支持的模型会尝试使用已配置的视觉模型兜底。
- 媒体生成、视频编辑和语音转写依赖用户配置的第三方服务商配额；本机只负责调用、校验、保存和下载。
- 每个服务商可以有不同的 base URL、Key、接口类型和模型列表；温度和最大 token 是全局服务端设置，未实现模型级独立参数。
- 服务商 API Key 本机明文存储，见安全说明；不支持服务端多副本共享配置。
- 当前服务商数据保存在 `data/providers.json`；删除该文件并重启服务可清空所有服务商配置。
- PWA 安装需要生产构建；Service Worker 只做网络优先，不缓存聊天接口。
- 电脑版通过把视口宽度设为 1024 并等比缩小来显示桌面布局；在手机上文字会变小，可以双指放大；这是“桌面版网站”式的缩放视图，不是单独的一套原生桌面客户端。
- 某些推理模型可能不接受 `temperature` / `max_tokens` 之类参数；如遇上游参数错误，请根据服务商文档调整模型或接口类型。

---

## 许可证

[MIT](./LICENSE) © 2026 Lume Chat contributors
