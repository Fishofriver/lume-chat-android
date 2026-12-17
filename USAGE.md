# Lume 使用教程（Android 版）

Lume 是一个本地优先的 AI 工作台：支持多服务商的聊天、生图、生视频、文件理解、音视频转写和本地导出。它不是某个模型官方的客户端，也不绑定固定服务商，所有模型地址、API Key 和模型列表都由你在应用里配置。

> 相关文档：[项目 README](./README.md)、[MIT 许可证](./LICENSE)。

---

## 1. 安装

1. 获取构建好的 APK：`android/app/build/outputs/apk/debug/app-debug.apk`（也可以把仓库里说明的构建产物传给你）
2. 手机上开启“允许安装未知来源应用”，点击 APK 安装
3. 首次打开会看到 Lume 主界面；如果尚未配置服务商，会提示“还没有添加服务商”

系统要求：Android 8.0 及以上，手机可访问你选择的服务商 API。

---

## 2. 配置模型服务商

1. 点击右上角「设置」（齿轮）
2. 进入「服务商」页签 →「添加」
3. 填写：
   - 名称：自定义，例如 GPT、DeepSeek、Grok、Claude
   - 接口地址 Base URL：服务商 API 根地址，通常以 `/v1` 结尾（不是完整的 `/chat/completions` 地址）
   - 接口类型：OpenAI Chat Completions / OpenAI Responses / Anthropic Messages
   - API Key：仅保存到本机 Android Keystore 加密存储，保存后不会再显示给页面
4. 可以点「拉取可选模型」自动获取，也可以手动在「模型 ID」里每行填一个
5. 保存服务商
6. 关闭设置，在顶部模型下拉框里选择模型

常见 Base URL 示例：

| 名称 | Base URL 示例 | 接口类型 |
|---|---|---|
| OpenAI | `https://api.openai.com/v1` | OpenAI Chat Completions 或 Responses |
| DeepSeek | `https://api.deepseek.com/v1` | OpenAI Chat Completions |
| Grok | `https://api.x.ai/v1` | OpenAI Chat Completions |
| Claude | `https://api.anthropic.com/v1` | Anthropic Messages |
| MiniMax | `https://api.minimax.cn/v1` 或 `https://api.minimax.io/v1` | OpenAI Chat Completions |

说明：

- API Key 使用 Android Keystore（AES/GCM）加密后保存在应用私有存储，不会进入页面 localStorage
- 服务商不提供 `/models` 时拉取会失败，手动填写模型 ID 即可
- MiniMax 官方 `/models` 只返回语言模型，应用会自动补入已支持的 H3 图片/视频型号并提示
- 删除服务商时会同时删除对应的加密 Key；重新添加需要重新填 Key
- 更新应用（保留数据安装）不会丢失会话、服务商和密钥

---

## 3. 对话

- 顶部模型下拉框按服务商分组选择模型
- 输入消息后点发送；回复流式显示，可点“停止”中断
- 可以复制消息、代码，编辑用户消息后重新发送，或重新生成
- 左侧会话栏可新建、切换、重命名、删除会话
- 数学公式支持 KaTeX；代码块支持语法高亮和复制
- 错误状态会直接显示在消息里（例如网络失败、HTTP 401/403/429、服务商返回错误等）

---

## 4. 生图 / 生视频

### 生图

1. 点击顶部「生图」
2. 在下拉框选择图片模型（按服务商与模型能力显示）
3. 点击「展开参数」可设置比例、尺寸、质量、张数，上传参考图
4. 输入提示词发送；需要时可用当前选中的对话模型先优化提示词（也可关闭）
5. 支持继续修改上一张生成图（根据模型能力）

### 生视频

1. 点击顶部「生视频」
2. 选择视频模型
3. 展开参数选择生成方式：文字 / 首尾帧 / 参考图（上限与时长等按模型能力显示）
4. 发送后可查看进度；生成完成后视频保存在应用私有目录，并在聊天中直接播放
5. 支持基于上一段视频继续编辑（如 `grok-imagine-video`）
6. 生成结果卡片上的下载按钮可把视频保存到 `Download/Lume/`

支持模型示例包括 GPT Image、Grok Imagine、MiniMax H3 等；具体参数以界面显示为准。生图/生视频需要服务商提供对应模型与接口权限。

---

## 5. 附件与多模态

在对话输入框点回形针，通过系统文件选择器（SAF）选择文件。一次最多 8 个附件。

支持格式：

- 图片：`png` `jpg` `jpeg` `webp` `gif` `bmp`
- 文档：`pdf` `docx` `xlsx` `pptx`
- 文本：`txt` `md` `markdown` `csv` `json`
- 音频：`mp3` `wav` `m4a` `aac` `ogg` `flac`
- 视频：`mp4` `mov` `webm` `mkv` `m4v`

处理方式：

- **文档/文本**：在手机本地抽取文字（PDF 使用 pdf.js，DOCX 使用 mammoth，XLSX 使用 SheetJS，PPTX 解析 XML）
- **图片**：当前对话模型支持视觉时直接作为图片输入；否则自动调用已配置的视觉模型生成描述
- **音频**：本地解码为 WAV，调用服务商的语音转写接口；最多转写前 5 分钟
- **视频**：本地提取音轨（同上，最多 5 分钟）+ 最多 4 帧画面，调用视觉模型描述画面
- 单张图片最大 15MB；文档最大 50MB；音频/视频最大 100MB
- 图片最多 6 张参与视觉输入；文本抽取总量有上限（约 3 万字符）
- 解析失败或不支持的文件不会阻止发送，会以提示说明该附件暂无法解析
- 附件保存在应用私有目录 `files/attachments/`；消息中可查看图片预览、下载附件

建议：视觉/语音模型在你的服务商下需要自行配置对应模型 ID（如 `gpt-4o-mini`、`whisper-1` 或服务商自己的转写模型）。

---

## 6. 导出

- 每条回答下方有「导出」菜单，可选择：
  - 文本（`txt`）
  - Markdown（`md`）
  - Word（`docx`）
  - Excel（`xlsx`）
  - PowerPoint（`pptx`）
- 全部在手机本地用纯 JS 生成，不发送到服务器
- 保存位置：Android 10 及以上为系统 `Download/Lume/`；Android 8–9 为应用专属外部下载目录（界面会显示具体保存路径）
- 导出成功会提示“已保存到 下载/Lume/文件…”；失败会显示具体错误
- Excel/PPT 会按段落/表格/幻灯片组织内容；长内容会自动分页

---

## 7. 数据与重置

- 会话、聊天记录、设置：WebView localStorage（`lume.chat.v1`、`lume.session.v1`、`lume.settings.v1`、`lume.media.*` 等）
- 服务商列表与模型：localStorage（`lume.providers.v1`）；API Key 单独存于 Keystore 加密存储
- 生成的图片/视频、上传的附件：应用私有目录
- 导出文件与媒体下载：`Download/Lume/`
- 清除应用数据（系统设置 → 应用 → Lume → 存储 → 清除数据）会删除本机会话、服务商配置、密钥与私有附件，已保存到 `Download/Lume/` 的文件不受影响

---

## 8. 常见问题

**发送消息提示“无法连接模型服务”**
检查手机网络、Base URL、接口类型，以及服务商是否允许当前网络访问。

**提示 401/403**
API Key 无效、过期或没有该模型权限；回到「设置 → 服务商」重新填写 Key 或换个模型。

**提示 404**
Base URL 多了/少了 `/v1`，或接口类型与路径不匹配。Base URL 只写到 `/v1`，不要写 `/chat/completions`。

**拉取模型失败**
部分服务商不提供 `/models` 或限制访问；手动填写模型 ID 并保存即可。

**图片不显示 / 生成失败**
确认所选模型支持图片/视频能力；参考图数量、尺寸、时长不要超过界面提示的上限；服务商需开放相应接口。

**音视频转写失败**
确认已配置可用的语音转写模型 / 视觉模型，且文件编码手机支持；可换 WAV / MP3 / MP4 标准编码再试。

**PDF 解析失败**
扫描版 PDF 没有文字层，无法抽取文字；需要视觉模型处理请直接上传为图片或手动输入内容。

**导出保存到了哪里？**
Android 10+：系统文件管理器 → Download/Lume/；旧版 Android：界面提示的应用专属路径（可用文件管理器查看应用目录）。

---

## 9. 隐私与安全

- 应用不包含自建服务器，不收集数据到第三方；请求直接发往你配置的模型服务商
- API Key 使用 Android Keystore 加密；应用关闭了 Capacitor 桥接日志输出，避免 Key 写入系统日志
- 聊天记录和服务商元数据存于本机应用数据目录；应用关闭了 Android 备份（allowBackup=false）
- 允许 HTTP 明文请求以支持本机/局域网服务商（例如 Ollama 或开发 mock）；公网服务请使用 HTTPS
- Debug APK 使用 debug 签名，仅适合自用测试；请勿公开分发同一签名的自用版本
