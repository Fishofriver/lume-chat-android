# Lume（Android 独立版）

Lume 是一个 **本地优先、支持多服务商的大模型聊天、生图和生视频工作台**。

本仓库是原 Lume Chat 的 Android 独立运行改造版：界面使用 Capacitor 打包进 APK，手机直接访问你配置的模型服务商，不再需要自托管服务器、Node 服务或浏览器 PWA。模型接口地址、API Key 和模型列表都由你在应用内自行配置。

> **v1.1.1（2026-12-20 正式发布）**：在 v1.1.0 基础上新增首次安装专用的 4 页新手使用说明（可跳过，后可在设置中重看）与更新后首次打开的简版更新日志，修复初始页裁切与建议卡片、图片理解路由与视觉回退、长思考/长回复上限与自动续写、生图/生视频提示词确认与多轮修改（两者开关独立并分别与设置页同步）、插件启用/停用开关、媒体库操作栏溢出与图片/视频缩略图全屏预览；版本号升至 1.1.1（versionCode 6）。完整变更、已知限制见 [CHANGELOG.md](CHANGELOG.md)，验收记录见 [docs/REGRESSION-v1.1.1.md](docs/REGRESSION-v1.1.1.md)；上一版本说明见 [docs/REGRESSION-v1.1.0.md](docs/REGRESSION-v1.1.0.md)。

> 详细操作见 **[使用教程（USAGE.md）](./USAGE.md)**。
>
> **独立产品声明**
> Lume 是独立实现，不隶属于、不受任何模型提供商赞助或认可，也不代表任何官方产品。界面、Logo 和文案均为本项目原创，没有使用第三方官方 Logo 或品牌视觉。GPT、Grok、Claude、DeepSeek 等服务商名称只用于说明可接入的兼容接口；接口地址、API Key 和模型由你在应用内自行配置。

---

## 下载 APK（v1.1.1）

- 直接下载：[Lume-Chat-v1.1.1.apk](https://github.com/Fishofriver/lume-chat-android/releases/download/v1.1.1/Lume-Chat-v1.1.1.apk)
- 发布页面：[v1.1.1 Release](https://github.com/Fishofriver/lume-chat-android/releases/tag/v1.1.1)
- 大小：6,902,837 字节（约 6.6 MB）
- SHA-256：`185876B0A9CF3E6B415B249CCA74EAC14418588FE68EA3C16F922265A9EBC6F2`
- 适用：Android 8.0 及以上（minSdk 26）；**release 构建，使用项目 release keystore 自签名（非 debug 签名，无 `debuggable`）**。
- 升级说明：与 v1.1.0、v1.0.2 使用同一 release 签名，可直接覆盖安装并保留本机数据；升级到 v1.1.1 后首次打开会弹出简版更新日志；v1.0.1 及更早版本为 debug 签名，需要先卸载旧版再安装（卸载会清除应用本地数据）。
- 版本信息：versionCode 6 / versionName 1.1.1；包含首次安装 4 页新手使用说明、更新后简版更新日志、初始页与视觉路由修复、长思考/长回复自动续写、生图/生视频多轮提示词确认、插件启用/停用、媒体库溢出修复与图片/视频全屏预览等 v1.1.1 更新（完整列表见 [CHANGELOG.md](CHANGELOG.md)，回归记录见 [docs/REGRESSION-v1.1.1.md](docs/REGRESSION-v1.1.1.md)）。
- 说明：本仓库为公开的 Android 独立版仓库，APK 可直接匿名下载；本仓库与原 Lume Chat 网页版项目（`Fishofriver/lume-chat`，现为私有仓库）相互独立。

<details>
<summary>旧版本 v1.0.1 / v1.0.0 / v0.1.0 存档</summary>

- v1.1.0（**release 签名**）直接下载：[Lume-Chat-v1.1.0.apk](https://github.com/Fishofriver/lume-chat-android/releases/download/v1.1.0/Lume-Chat-v1.1.0.apk)
- v1.1.0 发布页面：[v1.1.0 Release](https://github.com/Fishofriver/lume-chat-android/releases/tag/v1.1.0)
- v1.1.0 说明：上一稳定版，versionCode 5 / versionName 1.1.0；与 v1.1.1 使用同一 release keystore，可直接覆盖升级。

- v1.0.2（**release 签名**）直接下载：[Lume-Chat-v1.0.2.apk](https://github.com/Fishofriver/lume-chat-android/releases/download/v1.0.2/Lume-Chat-v1.0.2.apk)
- v1.0.2 发布页面：[v1.0.2 Release](https://github.com/Fishofriver/lume-chat-android/releases/tag/v1.0.2)
- v1.0.2 说明：上一稳定版，release 签名；启用公开默认插件源，修复插件框架原生版本信息并同步版本号为 versionCode 4 / versionName 1.0.2。与 v1.1.0 使用同一 release keystore，可直接覆盖升级。

- v1.0.1（**debug 签名**）直接下载：[Lume-Chat-v1.0.1-debug.apk](https://github.com/Fishofriver/lume-chat-android/releases/download/v1.0.1/Lume-Chat-v1.0.1-debug.apk)
- v1.0.1 发布页面：[v1.0.1 Release](https://github.com/Fishofriver/lume-chat-android/releases/tag/v1.0.1)
- v1.0.1 说明：debug 签名测试版；如需正式签名版请安装 v1.0.2（两个版本签名不同，无法直接覆盖）。

- v1.0.0（**debug 签名**）直接下载：[Lume-Chat-v1.0.0-debug.apk](https://github.com/Fishofriver/lume-chat-android/releases/download/v1.0.0/Lume-Chat-v1.0.0-debug.apk)
- v1.0.0 发布页面：[v1.0.0 Release](https://github.com/Fishofriver/lume-chat-android/releases/tag/v1.0.0)
- v1.0.0 大小：8,462,092 字节（约 8.1 MB）
- v1.0.0 SHA-256：`C4452F5433E476F7F26C5CCEC2F379EAE47F5462BC2E17D20E75878C325EB1BA`

- v0.1.0（**debug 签名**）直接下载：[Lume-Chat-v0.1.0-debug.apk](https://github.com/Fishofriver/lume-chat-android/releases/download/v0.1.0/Lume-Chat-v0.1.0-debug.apk)
- 发布页面：[v0.1.0 Release](https://github.com/Fishofriver/lume-chat-android/releases/tag/v0.1.0)
- 大小：8,463,275 字节（约 8.1 MB）
- SHA-256：`245DE15520AC29D4BD2D47C30AC4F2A2A4FD6E82773B42F162268245E7F52052`
- 版本信息：完成 Android 独立化改造（P0–P6），含聊天流式、生图与图片编辑/下载、视频生成/编辑/下载、多模态附件、五种格式导出、深浅主题和返回键。

</details>

---

## 功能概览

- **多服务商**：应用内添加、编辑、删除服务商，拉取模型或手动填写模型 ID；支持三种接口协议：
  - OpenAI Chat Completions
  - OpenAI Responses
  - Anthropic Messages
- **核心聊天**：流式回复（SSE 原生逐行转发）、停止生成、重新生成、编辑用户消息后重发、复制消息/代码、重试错误；长会话使用可变高度虚拟列表，仅渲染视口附近消息，滚动即可连续访问完整历史且保持阅读位置稳定
- **技能（对话级多选与沉淀）**：技能 = 提示词模板 + 可选关键词 / 默认模型 / 依赖插件；侧栏「技能」页可管理内置（翻译、润色）与自定义技能。对话页输入栏左下「技能」按钮可勾选当前对话启用的多个技能并随时取消；消息开头输入 `/技能名` 可临时指定，多个已启用技能与斜杠技能会按顺序叠加注入；消息包含技能关键词时自动触发。助手回复下方「总结为技能」会让模型把该回复总结成技能草稿，经你确认/编辑后加入技能栏并启用；模型也可通过 `save_skill` 工具请求保存技能（需在确认框确认，可修改名称/简介/关键词/提示词，同名会提示修改或取消）
- **模型与推理**：应用内统一风格的模型、参数与推理强度选择弹层（底部抽屉样式），支持在设置中选择默认模型与默认推理强度（自动 / 低 / 中 / 高）；输入栏可在附件与发送之间直接切换当前对话的模型和推理强度；仅对支持的模型发送对应协议的推理参数（Chat Completions `reasoning_effort`、Responses `reasoning.effort`、Anthropic `thinking`），不支持的模型会明确提示并保持默认行为
- **模型能力与跨模型切换**：服务商编辑页可为每个模型覆盖「视觉 / 工具 / 推理」能力（自动 / 支持 / 不支持）；DeepSeek V4 / V4.1 Flash 等模型自动识别为视觉模型，图片附件直接以图片输入而非经视觉模型转述；生成中切换模型会取消上一请求；切到不支持工具的模型时，历史工具调用会转换为普通文本说明，避免接口报错
- **本机工具调用与文件访问**：支持原生工具调用的模型可按需调用本机工具（查看/读取/搜索文本文件，写入/创建文件夹/删除/重命名/复制/移动，生成图片/视频/Word/Excel/PPT/PDF/CSV/TXT/MD 文档）；只在用户通过系统文件选择器（SAF）授权的目录内操作，按“每次询问 / 始终允许 / 禁止”的读写策略授权；模型不支持原生 tools 协议时自动降级为文本工具标记重试；工具卡片、权限弹窗、停止生成与结果预览都在对话中展示
- **对话内生成文件与媒体**：生成结果直接以图片/视频/文档卡片出现在对话里；生成的图片/视频进入全局媒体库；文档用纯 JS 在设备端生成，可选保存到已授权的目录
- **插件与虚拟运行环境**：侧栏「插件」页内置 Lume 官方插件源（`lume-chat-plugins` Release，Ed25519 签名），也支持填写自定义插件索引（自托管/局域网），可查看设备架构/存储、安装/更新/回滚/卸载插件；「虚拟运行环境」插件（PRoot + Ubuntu 24.04.5 LTS arm64/x86_64 最小 rootfs，不含 LibreOffice）可独立安装并测试；「LibreOffice / 办公文件能力」插件依赖虚拟运行环境，提供 headless Writer/Calc/Impress 文档转换、高保真 PDF 导出，以及基于 Python UNO 的受控富文档合成（docx/pdf/xlsx/csv）（两个插件可分别安装、更新、卸载）
- **对话 / 生图 / 生视频三分区**：按模型能力显示比例、尺寸、质量、清晰度、时长、张数、参考图与首尾帧参数；支持连续修改上一张图片 / 上一段视频（Grok Imagine Video）；开启「用对话模型优化提示词」后，生图、生视频、修改上一张图/上一段视频会先在页面内显示提示词确认区：可手动编辑当前提示词，也可反复输入修改意见让对话模型继续改写（以当前提示词为基础），确认前不会调用生图/生视频模型；确认后才提交最终提示词，取消则恢复原始输入。生图与生视频各自有独立的提示词优化开关：生图页勾选框与设置「模型与服务商 → 生图 / 生视频」中的「生图」开关实时同步，生视频页勾选框与其中的「生视频」开关实时同步，两者互不影响，均默认开启
- **聊天附件**：回形针菜单提供「图片」「文件」「拍照」三个入口（系统照片选择器 / SAF 文件选择器 / 系统相机），图片、PDF、DOCX、XLSX、PPTX、TXT/Markdown/CSV/JSON、音频、视频均在手机本地解析，不经过自建服务器
- **首次启动引导**：首次打开应用显示三步引导：隐私与本地优先说明、通知/电池优化/自启动等权限主动请求与状态显示、服务商配置入口；可在「设置 → 关于与更新 → 新手引导」重新查看
- **新手使用说明与更新日志**：首次安装并完成首次引导后会显示 4 页可跳过的新手使用说明（更新不会再次自动触发；设置 → 关于与更新 → 使用说明可手动重看）；每次应用版本更新后首次打开只弹出简版更新日志（跨版本合并显示，新安装不会在引导前弹出），点「开始使用」或关闭后记住已见版本
- **图片理解兜底**：当前对话模型不支持视觉时，按服务商协议从已配置模型中选择视觉模型生成图片描述（支持多候选回退与图片协议降级重试）；若确实没有可用视觉模型，会在截图/识图失败后以中文提示说明图片文件本身正常、应切换支持视觉的模型或开启模型视觉支持
- **音视频理解**：本地提取 WAV 音轨和关键帧，调用已配置的语音转写模型 / 视觉模型；音轨最多转写前 5 分钟
- **文件导出与排版**：回答可导出为 `txt` / `md` / `docx` / `xlsx` / `pptx` / `pdf` / `csv`；导出前会弹出预览与排版面板，可为 Docx / PDF / PPTX 设置标题与正文对齐（左/居中/右/两端对齐）、字体与字号，并在白纸预览中确认后保存到 `Download/Lume/`；模型「生成文档」工具也支持 `style` 排版参数（需用户明确要求）。安装 LibreOffice 插件后，PDF 优先通过 LibreOffice 高保真转换，插件未安装或转换失败时自动回退到内置 PDF 绘制（会应用对齐与字号）；模型「生成文档」工具的 `document` 参数经 LibreOffice 插件合成富文档：彩色文字、高亮、粗斜体、下划线、删除线、上下标、LaTeX 公式、表格、图片、页眉页脚与页码、目录、分页，xlsx 支持公式、单元格样式与列宽（仅支持生成与转换，不编辑已有 Office 文档）
- **文件中心**：侧栏「文件」页汇总对话生成文件、全局媒体库与用户附件；支持按名称/对话/提示词/模型搜索，按类型与来源筛选、排序，查看占用统计、预览、下载、系统分享、删除与清理未被引用的本机媒体缓存。图片/视频/音频可直接播放，PDF 用原生渲染分页预览（最多 8 页），Office 文档需在 App 内通过虚拟运行环境 + LibreOffice 插件转为 PDF 后预览，TXT/MD/CSV/JSON 等文本直接阅读；聊天中的文档/附件/生成文件卡片也可点开预览
- **诊断日志**：「设置 → 关于与更新 → 诊断日志」可导出最近 200 条前端错误、网络失败、工具失败与模型切换记录到 `Download/Lume/lume-diagnostics-*.txt`；导出前自动隐藏 API Key、令牌、密码、Authorization 与 base64 数据，仅保存在本机
- **更新、隐私与平台适配**：设置「关于与更新」检查到新版本后可应用内下载 APK（显示文件名/大小/SHA-256、进度与取消），下载后自动校验 SHA-256，通过后点「安装更新」进入系统安装器（需允许未知来源安装，应用不会静默安装）；设置「外观与界面」新增字号缩放（标准/大/特大）与隐私模式（隐藏侧栏与标题中的会话信息）；设置「权限」新增权限与隐私审计日志（导出/清空）与「撤销全部授权」（清空 SAF 目录并把读写策略恢复为每次询问）；侧栏「文件」支持预览/分享/删除/清理缓存；插件页支持本地 `.zip` 插件包安装（原生系统文件选择器直接流式读取安装，大包不经过 WebView 内存）、插件自动更新开关与插件诊断导出（含插件快照，保存到 `Download/Lume/lume-plugins-*.txt`）；支持从其他应用分享文本到 Lume 输入框及长按图标使用「新对话 / 文件 / 设置」快捷方式；401/403、404、429、超时、TLS、DNS 与断网等错误给出可操作的中文提示并写入诊断日志
- **界面与手势**：浅色 / 深色 / 跟随系统（状态栏和导航栏同步）、电脑版宽度视图、软键盘适配；全屏页与设置栏目标签平滑切换、设置顶部栏目栏与内容区均可直接横滑切换栏目、设置紫色指示块跟随手指滑动并尽量居中；主界面非边缘横滑切换模式、侧栏跟手拖拽、应用内右滑返回按页面层级逐级返回（插件/技能/设置返回侧栏），系统返回键与系统侧边手势同样逐级返回；仅电脑版允许缩放，手机版禁用缩放；图片卡片/附件/聊天图片支持全屏预览
- **Markdown 渲染增强**：模型常见的 `**答案：**中文` 等中文标点后加粗、`\left|` 等多余竖线宏会自动修复，避免 KaTeX 渲染失败或出现多余竖线
- **本机存储**：聊天与会话优先保存在 IndexedDB（`lume-chat-db / kv / conversations`），localStorage 保留副本并在不支持时兜底；服务商元数据、设置、技能等在 localStorage；API Key 用 Android Keystore（AES/GCM）加密保存
- **安全细节**：关闭 Android 备份（`allowBackup=false`）；关闭 Capacitor 桥接调试日志，避免方法参数（API Key / 附件）写入 logcat

## 与原 Web/服务端版本的主要区别

- 已删除 Next.js API 路由、`lib/server`、服务端 `data/` 存储、PWA / Service Worker 与匿名会话限流/来源校验
- **不需要** Node 服务端、`ffmpeg`、Python/PyMuPDF；附件解析与导出均在设备端完成（pdf.js、mammoth、xlsx、jszip、Android MediaCodec / MediaMetadataRetriever）
- 仅支持 **Android 8.0 及以上**（`minSdk 26`）；不支持 iOS，不提供网页版/服务端版部署
- 当前交付为 **release 构建 + release 自签名 APK**（`minifyEnabled=false`，非 `debuggable`）；签名 keystore 与 `keystore.properties` 保存在仓库外/本地且不提交，正式发布前请替换为你自己的 release keystore，并妥善备份
- 限制：本机文件读写仅限用户在「设置 → 权限」中通过 SAF 授权的目录，不申请“所有文件访问权限”；内置文档生成覆盖 txt / md / docx / xlsx / pptx / pdf / csv 的基础结构，复杂 Office 排版、富文档生成（document 参数，需办公插件 v1.1.0+ 与虚拟运行环境）与格式转换由可选的 LibreOffice 插件处理（未安装或富合成失败时不回退完整样式，仅提示安装/使用基础导出）；优先使用原生工具调用（function calling / tool use），被服务商拒绝时降级为文本工具标记重试，但模型仍可能不遵循标记格式

## 技术栈

- Next.js 15（`output: "export"` 静态导出）+ React 19 + TypeScript + Tailwind CSS
- Capacitor 9（Android 工程位于 `android/`）
- 原生 Java 插件：
  - `LumeHttpPlugin`：OkHttp 发起流式 / JSON / multipart 请求
  - `LumeSecureStoragePlugin`：Android Keystore AES/GCM 加密读写 API Key
  - `LumeFilesPlugin`：SAF 文件/目录授权、私有附件存储、授权目录内文本与目录操作、音视频抽取、媒体/导出文件保存到 Download
  - `LumeShellPlugin`：主题切换时同步系统栏背景色
  - `LumeExtensionsPlugin`：插件索引/包校验、下载、解压、安装/更新/回滚/卸载、本地插件包安装、虚拟运行环境探测与 LibreOffice 文档转换与富文档合成
  - `LumeShellPlugin`：主题/状态栏、电脑版视图、系统设置跳转、通知/电池优化、后台任务通知、应用内更新下载与校验、APK 安装引导、启动动作（分享/快捷方式）与可选朗读
- 数据目录：应用私有目录（附件 `files/attachments/up-*`、媒体与生成文件 `files/media/{img,vid,gen}-*`、插件 `files/plugins/<id>/current`）+ 系统 `Download/Lume/`（导出/下载文件）+ 用户授权的 SAF 目录（可选保存位置）

## 目录结构

```
app/                    Next.js App Router（纯静态页面，无 API 路由）
components/             聊天、生图、生视频、设置等前端组件
lib/client/             浏览器端逻辑：providers、chat、attachments、media、export 等
lib/client/tools.ts     工具定义、权限分类与工具系统提示词
lib/client/tool-executor.ts  工具执行（文件、媒体、文档生成）
lib/client/directories.ts    授权目录的本地持久化
lib/client/extensions.ts     插件索引、安装状态与虚拟运行环境调用封装
android/                Capacitor Android 工程与原生 Java 插件
android/app/src/main/jniLibs/  随 APK 打包的 PRoot 可执行文件与依赖库（arm64-v8a / x86_64）
public/                 图标、pdf.js worker
scripts/                本地 mock 服务、测试附件与插件包构建/托管脚本（仅开发用）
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
npm test               # Vitest 单元测试（10 个文件 / 77 个用例）
npm run build          # 生成静态站点到 out/
npx cap sync android   # 同步静态资源、配置到 android/
cd android
./gradlew assembleRelease
# Windows: gradlew.bat assembleRelease
```

生成的 APK 位于：`android/app/build/outputs/apk/release/app-release.apk`

release 签名配置：在 `android/keystore.properties`（已加入 `.gitignore`，不提交）中提供 `storeFile`、`storePassword`、`keyAlias`、`keyPassword`；`android/app/build.gradle` 会读取该文件配置 `signingConfigs.release`。签名文件与 `keystore.properties` 只保存在仓库外，不提交到仓库（请自行备份；丢失后无法覆盖升级已安装的 release 版）。缺少 `keystore.properties` 时只能构建 debug 包；debug 包路径为 `android/app/build/outputs/apk/debug/app-debug.apk`。

- 如只需要同步已构建的静态资源：`npx cap copy android`
- 本地缺少 `ANDROID_HOME` 时，在 `android/local.properties` 中写入 `sdk.dir=你的 Android SDK 路径`
- 需要自行指定 JDK：设置 `JAVA_HOME` 指向 JDK 21
- Gradle 可加 `--no-daemon --offline` 加快本地离线构建；首次构建需联网下载依赖

> 说明：`npm run dev` 仅用于浏览器中调试界面；聊天/媒体/原生能力依赖 Capacitor 插件，需要在 Android 应用内运行。

## 插件包构建与托管（阶段4/5）

应用内置默认公开插件源 `https://github.com/Fishofriver/lume-chat-plugins/releases/latest/download/index.json`；插件页留空即使用默认源，填写自定义地址可覆盖。索引与安装包使用 Ed25519 签名，公钥已嵌入 `LumeExtensionsPlugin.java`：

`Kq5liwoM/Z050Tyt7hVmzWpXkO/oQ5k2ynjThV+Bp/4=`

仓库外的开发目录 `.tools/stage4/` 保存了构建素材（**不要提交私钥**）：`keys/plugin-ed25519-private.pem`（签名私钥）、`ubuntu-base-24.04.5-base-arm64.tar.gz`、`ubuntu-base-24.04.5-base-amd64.tar.gz`；`.tools/stage5/` 保存 LibreOffice 插件 overlay 构建素材：`office-rootfs-arm64.tar.gz`、`office-rootfs-amd64.tar.gz`（由 `resolve.py`、`download_debs.py`、`build_overlay.py` 从 Ubuntu 包清单 `office-*.json` 生成，不重复内置 Ubuntu Base；各包 `.deb` 位于 `debs-arm64/`、`debs-amd64/`）。生成插件包与签名索引：

```bash
node scripts/build-plugins.mjs --version 1.0.1 --office-version 1.0.0 --base-url https://你的插件服务器地址/
# 产物：../.tools/stage4/dist/lume.runtime.linux-1.0.1-{arm64,x86_64}.zip、
#       lume.office.libreoffice-1.0.0-{arm64,x86_64}.zip 与 index.json
node scripts/serve-plugins.mjs   # 本地测试：http://127.0.0.1:8766/index.json（支持 Range）
```

安装到模拟器测试时执行 `adb reverse tcp:8766 tcp:8766`，在应用「插件」页填入 `http://127.0.0.1:8766/index.json`。插件包内仅包含 `plugin.json` 与 `rootfs.tar.gz`；原生端会校验索引签名、包 SHA-256 与 Ed25519 签名、设备 ABI、应用版本、大小和依赖，解压前与安装后均有空间检查。旧版本会保留在 `previous/` 以支持切换回滚。

虚拟运行环境插件 `lume.runtime.linux` 由 PRoot 5.1.107.105（Termux proot 包，GPL-2.0+）、libtalloc 2.5.0（LGPL-3.0）、libandroid-shmem 0.7 与 Ubuntu Base 24.04.5 LTS 最小 rootfs 构成。为让 Android 将 `libtalloc` 作为原生库打包，随 APK 的 `libproot.so` 的 `DT_NEEDED` 已从 `libtalloc.so.2` 改写为 `libtalloc.so`（文件长度不变）。本插件不包含 LibreOffice，也不会向对话暴露终端或任意命令入口。

办公文件插件 `lume.office.libreoffice` 包含 LibreOffice headless（Writer/Calc/Impress/Math）、Python 3 + `python3-uno`、所需字体与配置的 overlay（x86_64 安装包约 244.4 MB，arm64 约 241.1 MB，安装后约 633 MB），依赖 `lume.runtime.linux>=1.0.1`；安装时原生端会把虚拟运行环境 Base 合并到插件 rootfs 中，再以 PRoot 受控启动 `soffice --headless --convert-to` 完成文档转换，或经 `/usr/share/lume/office/compose.py` 受控脚本调用 UNO 合成富文档（仅接受固定 schema 的数据，不向模型暴露任意命令或终端）。LibreOffice 以 MPL-2.0 发布，字体（Noto CJK 为 OFL-1.1，DejaVu 为 Bitstream Vera 许可）及其他 Ubuntu 包遵循各自许可证；本仓库不分发插件二进制，需要按上述脚本在本地自行构建并配置签名/托管。由于 Android 应用沙箱中 LibreOffice 的 Debian postinst 不会执行，overlay 构建脚本会在 rootfs 中补齐 `/etc/libreoffice/registry` 下指向 `usr/lib/libreoffice/share/.registry` 的符号链接；同时为兼容 Android 的 `/proc/version` 限制，运行 PRoot 时会把应用生成的版本文件绑定到 `/proc/version`。

## 安装与签名

- 安装 release APK：`adb install -r android/app/build/outputs/apk/release/app-release.apk`，或把 APK 传送到手机后允许“安装未知应用”再安装
- 若手机上装有旧的 debug 签名版本（v1.0.1 及更早），需先卸载再安装 release 版；两个签名不同，无法覆盖安装
- Release APK 使用 `android/keystore.properties` 指向的 release keystore 签名（本机为仓库外 `.keys/lume-release.jks`）；仓库内不保存 keystore 或密码

## 安全与数据

- API Key 只保存在 Android Keystore 加密的 SharedPreferences 中，不写入 localStorage，不再由页面读取
- 会话、设置、媒体历史保存在 WebView localStorage（明文，单机使用；请保护手机与锁屏）
- 应用关闭了 Android 自动备份（`allowBackup=false`）
- 应用允许 HTTP 明文请求以支持本机/局域网自建服务商（Ollama、mock 等）；公网服务商请使用 HTTPS
- 导出文件通过系统 MediaStore 写入 `Download/Lume/`（Android 8–9 写入应用专属外部下载目录，界面会显示具体路径）

## 相关文档

- [使用教程（USAGE.md）](./USAGE.md)
- [MIT 许可证](./LICENSE)
