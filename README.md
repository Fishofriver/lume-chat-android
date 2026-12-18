# Lume（Android 独立版）

Lume 是一个 **本地优先、支持多服务商的大模型聊天、生图和生视频工作台**。

本仓库是原 Lume Chat 的 Android 独立运行改造版：界面使用 Capacitor 打包进 APK，手机直接访问你配置的模型服务商，不再需要自托管服务器、Node 服务或浏览器 PWA。模型接口地址、API Key 和模型列表都由你在应用内自行配置。

> 详细操作见 **[使用教程（USAGE.md）](./USAGE.md)**。
>
> **独立产品声明**
> Lume 是独立实现，不隶属于、不受任何模型提供商赞助或认可，也不代表任何官方产品。界面、Logo 和文案均为本项目原创，没有使用第三方官方 Logo 或品牌视觉。GPT、Grok、Claude、DeepSeek 等服务商名称只用于说明可接入的兼容接口；接口地址、API Key 和模型由你在应用内自行配置。

---

## 下载 APK（v0.1.0 存档版）

- 直接下载：[Lume-Chat-v0.1.0-debug.apk](https://github.com/Fishofriver/lume-chat-android/releases/download/v0.1.0/Lume-Chat-v0.1.0-debug.apk)
- 发布页面：[v0.1.0 Release](https://github.com/Fishofriver/lume-chat-android/releases/tag/v0.1.0)
- 大小：8,463,275 字节（约 8.1 MB）
- SHA-256：`245DE15520AC29D4BD2D47C30AC4F2A2A4FD6E82773B42F162268245E7F52052`
- 适用：Android 8.0 及以上；**debug 签名**，仅供本地安装测试与存档，正式发布前需替换为 release 签名。
- 说明：本仓库为私有存档仓库，APK 下载链接需要登录有权限的 GitHub 账号；本仓库与公开的 `Fishofriver/lume-chat` 相互独立。
- 版本信息：v0.1.0 基于原 Lume Chat 完成 Android 独立化改造（P0–P6），已在模拟器上回归聊天流式、停止/重试/离线错误、生图与图片编辑/下载、视频生成/编辑/下载、图片/文档/音频/视频附件、五种格式导出、深浅主题和返回键；尚未在真实手机型号上完成系统级兼容测试。

> 当前 `main` 分支正在开发 v1.0.0（已完成阶段 1 界面体验修复、阶段 2 统一会话/媒体库/全屏设置与技能、阶段 3 本机工具调用/权限/文件与媒体输出；阶段 4–6 尚未开始），版本号已为 `1.0.0`，但尚未发布正式 Release。需要尝鲜可自行按下方步骤构建 debug APK。

---

## 功能概览

- **多服务商**：应用内添加、编辑、删除服务商，拉取模型或手动填写模型 ID；支持三种接口协议：
  - OpenAI Chat Completions
  - OpenAI Responses
  - Anthropic Messages
- **核心聊天**：流式回复（SSE 原生逐行转发）、停止生成、重新生成、编辑用户消息后重发、复制消息/代码、重试错误
- **本机工具调用与文件访问**：支持原生工具调用的模型可按需调用本机工具（查看/读取/搜索文本文件，写入/创建文件夹/删除/重命名/复制/移动，生成图片/视频/Word/Excel/PPT/PDF/CSV/TXT/MD 文档）；只在用户通过系统文件选择器（SAF）授权的目录内操作，按“每次询问 / 始终允许 / 禁止”的读写策略授权；模型不支持原生 tools 协议时自动降级为文本工具标记重试；工具卡片、权限弹窗、停止生成与结果预览都在对话中展示
- **对话内生成文件与媒体**：生成结果直接以图片/视频/文档卡片出现在对话里；生成的图片/视频进入全局媒体库；文档用纯 JS 在设备端生成，可选保存到已授权的目录
- **对话 / 生图 / 生视频三分区**：按模型能力显示比例、尺寸、质量、清晰度、时长、张数、参考图与首尾帧参数；支持连续修改上一张图片 / 上一段视频（Grok Imagine Video）
- **聊天附件**：图片、PDF、DOCX、XLSX、PPTX、TXT/Markdown/CSV/JSON、音频、视频；全部在手机本地解析，不经过自建服务器
- **图片理解兜底**：当前对话模型不支持视觉时，自动调用已配置的视觉模型生成图片描述
- **音视频理解**：本地提取 WAV 音轨和关键帧，调用已配置的语音转写模型 / 视觉模型；音轨最多转写前 5 分钟
- **文件导出**：回答可导出为 `txt` / `md` / `docx` / `xlsx` / `pptx` / `pdf` / `csv`，Android 10 及以上保存到 `Download/Lume/`
- **界面**：浅色 / 深色 / 跟随系统（状态栏和导航栏同步）、电脑版宽度视图、软键盘适配、返回键逐层关闭弹层
- **本机存储**：聊天与会话在 WebView localStorage；服务商元数据在 localStorage；API Key 用 Android Keystore（AES/GCM）加密保存
- **安全细节**：关闭 Android 备份（`allowBackup=false`）；关闭 Capacitor 桥接调试日志，避免方法参数（API Key / 附件）写入 logcat

## 与原 Web/服务端版本的主要区别

- 已删除 Next.js API 路由、`lib/server`、服务端 `data/` 存储、PWA / Service Worker 与匿名会话限流/来源校验
- **不需要** Node 服务端、`ffmpeg`、Python/PyMuPDF；附件解析与导出均在设备端完成（pdf.js、mammoth、xlsx、jszip、Android MediaCodec / MediaMetadataRetriever）
- 仅支持 **Android 8.0 及以上**（`minSdk 26`）；不支持 iOS，不提供网页版/服务端版部署
- 当前交付为 **debug 签名 APK**；正式发布前需要配置你自己的 release keystore
- 限制：本机文件读写仅限用户在「设置 → 权限」中通过 SAF 授权的目录，不申请“所有文件访问权限”；本地文档生成覆盖 txt / md / docx / xlsx / pptx / pdf / csv 的基础结构，复杂 Office 排版与格式转换将在后续阶段的 LibreOffice 插件中处理；优先使用原生工具调用（function calling / tool use），被服务商拒绝时降级为文本工具标记重试，但模型仍可能不遵循标记格式

## 技术栈

- Next.js 15（`output: "export"` 静态导出）+ React 19 + TypeScript + Tailwind CSS
- Capacitor 9（Android 工程位于 `android/`）
- 原生 Java 插件：
  - `LumeHttpPlugin`：OkHttp 发起流式 / JSON / multipart 请求
  - `LumeSecureStoragePlugin`：Android Keystore AES/GCM 加密读写 API Key
  - `LumeFilesPlugin`：SAF 文件/目录授权、私有附件存储、授权目录内文本与目录操作、音视频抽取、媒体/导出文件保存到 Download
  - `LumeShellPlugin`：主题切换时同步系统栏背景色
- 数据目录：应用私有目录（附件 `files/attachments/up-*`、媒体与生成文件 `files/media/{img,vid,gen}-*`）+ 系统 `Download/Lume/`（导出/下载文件）+ 用户授权的 SAF 目录（可选保存位置）

## 目录结构

```
app/                    Next.js App Router（纯静态页面，无 API 路由）
components/             聊天、生图、生视频、设置等前端组件
lib/client/             浏览器端逻辑：providers、chat、attachments、media、export 等
lib/client/tools.ts     工具定义、权限分类与工具系统提示词
lib/client/tool-executor.ts  工具执行（文件、媒体、文档生成）
lib/client/directories.ts    授权目录的本地持久化
android/                Capacitor Android 工程与原生 Java 插件
public/                 图标、pdf.js worker
scripts/                本地 mock 服务与测试附件生成脚本（仅开发用）
docs/                   界面预览图
```

## 从源码构建 APK

环境要求：

- Node.js **20.9 或更高版本**
- JDK **21**（Capacitor 9 / 当前 Android Gradle 配置）
- Android SDK（平台 37，本机目录为 `platforms/android-37.0`，以及 `build-tools`，与原项目 `android/variables.gradle` 的 `compileSdk 37` 一致）
- 可选：Android Studio（用于查看 SDK 路径或真机调试）

构建步骤：

```bash
npm ci
npm run typecheck
npm run build          # 生成静态站点到 out/
npx cap sync android   # 同步静态资源、配置到 android/
cd android
./gradlew assembleDebug
# Windows: gradlew.bat assembleDebug
```

生成的 APK 位于：`android/app/build/outputs/apk/debug/app-debug.apk`

- 如只需要同步已构建的静态资源：`npx cap copy android`
- 本地缺少 `ANDROID_HOME` 时，在 `android/local.properties` 中写入 `sdk.dir=你的 Android SDK 路径`
- 需要自行指定 JDK：设置 `JAVA_HOME` 指向 JDK 21
- Gradle 可加 `--no-daemon --offline` 加快本地离线构建；首次构建需联网下载依赖

> 说明：`npm run dev` 仅用于浏览器中调试界面；聊天/媒体/原生能力依赖 Capacitor 插件，需要在 Android 应用内运行。

## 安装与签名

- 安装 debug APK：`adb install -r android/app/build/outputs/apk/debug/app-debug.apk`，或把 APK 传送到手机后允许“安装未知应用”再安装
- Debug APK 使用本机自动生成的 debug keystore 签名，适合自用测试，不适合直接上架
- 正式发布流程：生成自己的 keystore → 在 `android/app/build.gradle` 配置 `signingConfigs` → `./gradlew assembleRelease`（当前仓库未包含 release 签名配置）

## 安全与数据

- API Key 只保存在 Android Keystore 加密的 SharedPreferences 中，不写入 localStorage，不再由页面读取
- 会话、设置、媒体历史保存在 WebView localStorage（明文，单机使用；请保护手机与锁屏）
- 应用关闭了 Android 自动备份（`allowBackup=false`）
- 应用允许 HTTP 明文请求以支持本机/局域网自建服务商（Ollama、mock 等）；公网服务商请使用 HTTPS
- 导出文件通过系统 MediaStore 写入 `Download/Lume/`（Android 8–9 写入应用专属外部下载目录，界面会显示具体路径）

## 相关文档

- [使用教程（USAGE.md）](./USAGE.md)
- [MIT 许可证](./LICENSE)
