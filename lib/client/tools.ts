import type { AuthorizedDirectory } from "@/lib/types";
import type { UpstreamTool } from "@/lib/client/upstream";

export type ToolPermissionCategory = "read" | "write" | "none";

export interface ToolPermissionNeed {
  category: "read" | "write";
  directory: string;
  label: string;
}

export const TOOL_NAMES = {
  listDirectory: "list_directory",
  readTextFile: "read_text_file",
  searchFiles: "search_files",
  writeTextFile: "write_text_file",
  createDirectory: "create_directory",
  deletePath: "delete_path",
  renamePath: "rename_path",
  movePath: "move_path",
  copyPath: "copy_path",
  generateImage: "generate_image",
  generateVideo: "generate_video",
  createDocument: "create_document",
  saveSkill: "save_skill",
} as const;

const TOOLS: UpstreamTool[] = [
  {
    name: TOOL_NAMES.listDirectory,
    description:
      "列出已授权目录中某个文件夹的内容（文件名、类型、大小）。只读。",
    parameters: {
      type: "object",
      properties: {
        directory: {
          type: "string",
          description: "已授权目录的名称或 uri，来自系统提示中的授权目录列表。",
        },
        path: {
          type: "string",
          description: "目录内的相对路径，留空表示授权目录根目录。",
        },
      },
      required: ["directory"],
    },
  },
  {
    name: TOOL_NAMES.readTextFile,
    description:
      "读取已授权目录中的文本文件（txt、md、csv、json、代码等 UTF-8 文本）。只读，大文件会被截断。",
    parameters: {
      type: "object",
      properties: {
        directory: { type: "string", description: "已授权目录的名称或 uri。" },
        path: { type: "string", description: "文件在授权目录内的相对路径。" },
        maxBytes: {
          type: "number",
          description: "最多读取的字节数，默认 262144，最大 2097152。",
        },
      },
      required: ["directory", "path"],
    },
  },
  {
    name: TOOL_NAMES.searchFiles,
    description:
      "在已授权目录中按文件名递归搜索（忽略大小写）。只读。",
    parameters: {
      type: "object",
      properties: {
        directory: { type: "string", description: "已授权目录的名称或 uri。" },
        query: { type: "string", description: "文件名包含的文字，留空列出前若干项。" },
        maxResults: { type: "number", description: "最多返回条数，默认 30，最大 100。" },
      },
      required: ["directory", "query"],
    },
  },
  {
    name: TOOL_NAMES.writeTextFile,
    description:
      "在已授权目录中写入或覆盖一个 UTF-8 文本文件；父目录必须已存在。需要写权限。",
    parameters: {
      type: "object",
      properties: {
        directory: { type: "string", description: "已授权目录的名称或 uri。" },
        path: { type: "string", description: "目标文件在授权目录内的相对路径。" },
        content: { type: "string", description: "要写入的完整文本内容。" },
      },
      required: ["directory", "path", "content"],
    },
  },
  {
    name: TOOL_NAMES.createDirectory,
    description: "在已授权目录中创建文件夹（父目录必须已存在）。需要写权限。",
    parameters: {
      type: "object",
      properties: {
        directory: { type: "string", description: "已授权目录的名称或 uri。" },
        path: { type: "string", description: "要创建的文件夹相对路径。" },
      },
      required: ["directory", "path"],
    },
  },
  {
    name: TOOL_NAMES.deletePath,
    description: "删除已授权目录中的文件或文件夹（文件夹会递归删除）。需要写权限，请谨慎使用。",
    parameters: {
      type: "object",
      properties: {
        directory: { type: "string", description: "已授权目录的名称或 uri。" },
        path: { type: "string", description: "要删除的相对路径，不能是授权目录根目录。" },
      },
      required: ["directory", "path"],
    },
  },
  {
    name: TOOL_NAMES.renamePath,
    description: "重命名已授权目录中的文件或文件夹（同一父目录内）。需要写权限。",
    parameters: {
      type: "object",
      properties: {
        directory: { type: "string", description: "已授权目录的名称或 uri。" },
        path: { type: "string", description: "要重命名的相对路径。" },
        newName: { type: "string", description: "新名称（只能包含名称，不能包含斜杠）。" },
      },
      required: ["directory", "path", "newName"],
    },
  },
  {
    name: TOOL_NAMES.movePath,
    description:
      "把已授权目录中的文件移动到同一授权目录内的另一个位置（可同时改名）。需要写权限；只能移动文件，暂不支持移动文件夹。",
    parameters: {
      type: "object",
      properties: {
        directory: { type: "string", description: "已授权目录的名称或 uri。" },
        path: { type: "string", description: "源文件在授权目录内的相对路径。" },
        target: { type: "string", description: "目标文件在授权目录内的相对路径，例如 archive/note.txt。" },
      },
      required: ["directory", "path", "target"],
    },
  },
  {
    name: TOOL_NAMES.copyPath,
    description:
      "把已授权目录中的文件复制到同一授权目录内的另一个位置。需要写权限；只能复制文件，暂不支持复制文件夹。",
    parameters: {
      type: "object",
      properties: {
        directory: { type: "string", description: "已授权目录的名称或 uri。" },
        path: { type: "string", description: "源文件在授权目录内的相对路径。" },
        target: { type: "string", description: "目标文件在授权目录内的相对路径。" },
      },
      required: ["directory", "path", "target"],
    },
  },
  {
    name: TOOL_NAMES.generateImage,
    description:
      "使用 Lume 中配置的图片模型生成一张图片（与生图页面相同的模型配置）。生成结果会显示在对话中。可选保存到已授权目录。",
    parameters: {
      type: "object",
      properties: {
        prompt: { type: "string", description: "详细的画面描述。" },
        aspect: {
          type: "string",
          description: "可选画幅比例，如 1:1、3:4、4:3、16:9。",
        },
        save_directory: {
          type: "string",
          description: "可选：生成后保存到哪个已授权目录（名称或 uri）。",
        },
        save_path: {
          type: "string",
          description: "可选：保存到授权目录内的相对文件路径，默认使用生成的文件名。",
        },
      },
      required: ["prompt"],
    },
  },
  {
    name: TOOL_NAMES.generateVideo,
    description:
      "使用 Lume 中配置的视频模型生成一段视频（与生视频页面相同的模型配置）。耗时可能较长；结果会显示在对话中。可选保存到已授权目录。",
    parameters: {
      type: "object",
      properties: {
        prompt: { type: "string", description: "镜头、动作与氛围的描述。" },
        aspect: { type: "string", description: "可选画幅比例。" },
        duration: { type: "number", description: "可选时长（秒）。" },
        resolution: { type: "string", description: "可选分辨率。" },
        save_directory: {
          type: "string",
          description: "可选：生成后保存到哪个已授权目录（名称或 uri）。",
        },
        save_path: {
          type: "string",
          description: "可选：保存到授权目录内的相对文件路径。",
        },
      },
      required: ["prompt"],
    },
  },
  {
    name: TOOL_NAMES.createDocument,
    description:
      "根据内容在本机生成办公/文档文件（docx、xlsx、pptx、pdf、csv、md、txt），并作为文件卡片显示在对话中。docx 适合完整排版文档，xlsx/csv 适合表格（sheets），pptx 适合演示文稿（slides），pdf 适合打印/分享的正文排版，md/txt 适合纯文本。若用户要求彩色文字、文字高亮、粗斜体、上下标、复杂公式、表格、图片、页眉页脚页码或目录等富排版，请使用 document 对象（仅 docx/pdf/xlsx/csv，由本机 LibreOffice 插件合成，要求已安装办公文件插件）。生成结果可另存到已授权目录。",
    parameters: {
      type: "object",
      properties: {
        format: {
          type: "string",
          enum: ["docx", "xlsx", "pptx", "pdf", "csv", "md", "txt"],
          description: "要生成的文件格式。",
        },
        file_name: { type: "string", description: "可选输出文件名（含扩展名）。" },
        title: { type: "string", description: "可选文档标题。" },
        content: {
          type: "string",
          description: "文档正文（txt/md/docx 使用 Markdown/纯文本）；使用 document 时不需要填写。",
        },
        document: {
          type: "object",
          description:
            "可选：LibreOffice 富文档规范（docx/pdf/xlsx/csv 生效）。kind=writer 时用 blocks 数组：paragraph{text 或 runs, align, indent}/heading{level,text}/list{ordered,items}/formula{formula 或 math（LaTeX 或 LibreOffice Math 语法）, align, size}/table{headers,rows,header_background,cell_align}/image{data（base64 或 data URL）,mime,width,height（cm）,alt}/toc{title,levels}/page_break；runs 为 {text,bold,italic,underline,strike,superscript,subscript,font,size,color,highlight,link} 数组；paragraph、heading、list 项（字符串或 {text} 对象）以及 table 的表头/单元格也可直接在对象上写 color/text_color、highlight、bold、italic、underline、strike、font/font_family、size/font_size_pt 等文字样式（会作用于其中全部文字，等价于写 runs；runs 内字段优先）。style 支持 font_family、font_size_pt、title_font_size_pt、color、body_align、line_spacing；page 支持 size(A4/A3/A5/Letter/Legal)、orientation、margin{left,right,top,bottom}、background、header/footer{text,runs,align,pageNumber,pageCount}；properties 支持 title/author/subject/description。xlsx/csv 用 kind=calc 与 sheets[{name,rows,header?}]，单元格可为文本/数字/布尔或 {value|text,formula（=开头）,bold,italic,color,background,size,align}。",
          properties: {
            kind: { type: "string", enum: ["writer", "calc"] },
            title: { type: "string" },
            blocks: {
              type: "array",
              items: { type: "object" },
            },
            sheets: {
              type: "array",
              items: { type: "object" },
            },
            style: { type: "object" },
            page: { type: "object" },
            properties: { type: "object" },
          },
        },
        sheets: {
          type: "array",
          description: "xlsx 的简单工作表列表：每个表包含 name 与 rows（二维数组）；富表格请用 document。",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              rows: { type: "array" },
            },
          },
        },
        slides: {
          type: "array",
          description: "pptx 的幻灯片列表：每页包含 title、bullets、content。",
          items: {
            type: "object",
            properties: {
              title: { type: "string" },
              bullets: { type: "string" },
              content: { type: "string" },
            },
          },
        },
        style: {
          type: "object",
          description:
            "可选：文档排版样式（docx/pptx/pdf 生效）。用户明确要求对齐、字体或字号时设置；例如诗歌正文居中、宋体小四。",
          properties: {
            title_align: {
              type: "string",
              enum: ["left", "center", "right"],
              description: "标题对齐方式。",
            },
            body_align: {
              type: "string",
              enum: ["left", "center", "right", "justify"],
              description: "正文对齐方式；docx 支持 justify，pdf 仅 left/center/right。",
            },
            font_family: {
              type: "string",
              description: "正文字体名称，如「宋体」「Times New Roman」。",
            },
            font_size_pt: {
              type: "number",
              description: "正文字号（磅/pt），范围 8–24，小四为 12。",
            },
            title_font_size_pt: {
              type: "number",
              description: "标题字号（磅/pt），范围 10–48。",
            },
          },
        },
        save_directory: {
          type: "string",
          description: "可选：生成后保存到哪个已授权目录（名称或 uri）。",
        },
        save_path: {
          type: "string",
          description: "可选：保存到授权目录内的相对文件路径。",
        },
      },
      required: ["format"],
    },
  },
  {
    name: TOOL_NAMES.saveSkill,
    description:
      "把用户要沉淀的可复用方法整理成一个技能（名称、简介、触发关键词、提示词）。该工具会弹出可编辑确认框，用户确认后才保存到技能库并启用。仅在用户明确要求把某种方法、流程或经验保存为技能时调用；如果只是普通问答，不要主动调用。",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "技能名称，简短、不含斜杠或空格，最多 40 字。" },
        description: { type: "string", description: "一句话说明技能的用途，最多 200 字。" },
        keywords: {
          type: "array",
          items: { type: "string" },
          description: "触发关键词，最多 20 个；用户消息包含关键词时会自动附加此技能。",
        },
        prompt: {
          type: "string",
          description: "可复用的技能提示词（告诉模型以后遇到这类任务应如何做），不要包含本次对话的具体内容。",
        },
      },
      required: ["name", "prompt"],
    },
  },
];

export function getToolDefinitions(): UpstreamTool[] {
  return TOOLS;
}

export function isToolName(name: string): boolean {
  return TOOLS.some((tool) => tool.name === name);
}

export function permissionCategoryOf(toolName: string): ToolPermissionCategory {
  switch (toolName) {
    case TOOL_NAMES.listDirectory:
    case TOOL_NAMES.readTextFile:
    case TOOL_NAMES.searchFiles:
      return "read";
    case TOOL_NAMES.writeTextFile:
    case TOOL_NAMES.createDirectory:
    case TOOL_NAMES.deletePath:
    case TOOL_NAMES.renamePath:
    case TOOL_NAMES.movePath:
    case TOOL_NAMES.copyPath:
      return "write";
    default:
      return "none";
  }
}

export function parseToolArguments(raw: string): Record<string, unknown> {
  if (!raw || !raw.trim()) return {};
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("工具参数必须是 JSON 对象");
  }
  return parsed as Record<string, unknown>;
}

function stringArg(
  args: Record<string, unknown>,
  key: string,
  required = false,
): string | undefined {
  const value = args[key];
  if (value === undefined || value === null) {
    if (required) throw new Error(`缺少参数 ${key}`);
    return undefined;
  }
  if (typeof value !== "string") {
    if (typeof value === "number" || typeof value === "boolean") {
      return String(value);
    }
    throw new Error(`参数 ${key} 必须是字符串`);
  }
  return value;
}

export interface ToolCallView {
  title: string;
  detail: string;
}

const TOOL_TITLES: Record<string, string> = {
  [TOOL_NAMES.listDirectory]: "查看目录",
  [TOOL_NAMES.readTextFile]: "读取文件",
  [TOOL_NAMES.searchFiles]: "搜索文件",
  [TOOL_NAMES.writeTextFile]: "写入文件",
  [TOOL_NAMES.createDirectory]: "创建文件夹",
  [TOOL_NAMES.deletePath]: "删除文件",
  [TOOL_NAMES.renamePath]: "重命名",
  [TOOL_NAMES.movePath]: "移动文件",
  [TOOL_NAMES.copyPath]: "复制文件",
  [TOOL_NAMES.generateImage]: "生成图片",
  [TOOL_NAMES.generateVideo]: "生成视频",
  [TOOL_NAMES.createDocument]: "生成文档",
  [TOOL_NAMES.saveSkill]: "保存技能",
};

export function describeToolCall(
  toolName: string,
  args: Record<string, unknown>,
): ToolCallView {
  const title = TOOL_TITLES[toolName] ?? toolName;
  const directory = stringArg(args, "directory") ?? stringArg(args, "save_directory");
  const path = stringArg(args, "path") ?? stringArg(args, "save_path");
  const prompt = stringArg(args, "prompt");
  const format = stringArg(args, "format");
  const name = stringArg(args, "name");
  let detail = "";
  if (toolName === TOOL_NAMES.saveSkill) detail = name ?? prompt ?? "";
  else if (prompt) detail = prompt;
  else if (path) detail = directory ? `${directory}/${path}` : path;
  else if (directory) detail = directory;
  else if (format) detail = format.toUpperCase();
  if (detail.length > 120) detail = `${detail.slice(0, 120)}…`;
  return { title, detail };
}

export function getToolPermissionNeeds(
  toolName: string,
  args: Record<string, unknown>,
): ToolPermissionNeed[] {
  const category = permissionCategoryOf(toolName);
  const needs: ToolPermissionNeed[] = [];
  const label = describeToolCall(toolName, args).title;
  if (category === "read" || category === "write") {
    const directory = stringArg(args, "directory");
    if (directory) {
      needs.push({ category, directory, label });
    }
  }
  if (category === "none") {
    const saveDirectory = stringArg(args, "save_directory");
    if (saveDirectory) {
      needs.push({ category: "write", directory: saveDirectory, label: `${label}并保存` });
    }
  }
  return needs;
}

export function buildToolSystemPrompt(directories: AuthorizedDirectory[]): string {
  const lines: string[] = [];
  lines.push("## 本机能力与工具调用");
  lines.push(
    "你可以按需调用本机工具来读取/修改用户授权目录中的文本文件、生成图片/视频、以及在本机创建 Word/Excel/PPT/PDF/CSV/Markdown/纯文本文档。",
  );
  lines.push(
    "只有在确实需要访问本机文件、生成媒体或文档时才调用工具；普通问答和代码回答不需要调用工具。工具调用会显示给用户并需要用户授权，被拒绝时请尊重用户并继续正常回答。",
  );
  lines.push(
    "文件路径一律使用授权目录内的相对路径，不要使用 / 开头或 ..；不要假设目录外的文件可访问。图片/视频生成使用 Lume 中已配置的媒体模型；生成的媒体和文档会自动显示在对话中并可下载。",
  );
  lines.push(
    "调用 create_document 时，如果用户明确要求对齐方式（如居中/右对齐）、字体或字号，请在 style 中填写 title_align/body_align/font_family/font_size_pt/title_font_size_pt；docx/pptx/pdf 支持样式，其他格式会忽略。用户未指定样式时不要臆测具体字体或字号。",
    "调用 create_document 时，如果用户要求彩色文字、文字高亮、粗斜体、下划线、删除线、上下标、复杂公式、表格、图片、页眉页脚页码或目录等富排版，请使用 document（docx/pdf/xlsx/csv，经本机 LibreOffice 插件合成）：paragraph/heading 可写 text 或 runs（每个 run 支持 text/bold/italic/underline/strike/superscript/subscript/font/size/color/highlight/link；也可以直接在 paragraph、heading、list 项（字符串或 {text} 对象）或 table 的单元格对象上写 color（文字颜色，如 \"#0563C1\" 或 \"blue\"）、highlight、bold 等文字样式，会应用到其中全部文字），公式用 formula（LaTeX 兼容语法），表格用 table{headers,rows}，图片用 image{data,width,height}（宽高单位 cm），目录用 toc，另可设置 page 的 size/orientation/margin/header/footer 和 style 的 font_family/font_size_pt/title_font_size_pt/body_align/line_spacing。document 需要用户已安装「办公文件（LibreOffice）」插件；插件未安装时不要调用 document，可改用 content + style 的简单导出。",
  );
  lines.push(
    "当用户明确要求把某种方法、流程或经验保存成可复用的技能时，调用 save_skill 工具提交名称、关键词和提示词，由用户在确认框里检查并保存；不要在用户未要求时主动创建技能。",
  );
  if (directories.length > 0) {
    lines.push("已授权目录（directory 参数请使用名称或 uri）：");
    for (const dir of directories) {
      lines.push(`- ${dir.name}（${dir.uri}）`);
    }
  } else {
    lines.push(
      "当前还没有已授权目录。如果用户要求读取或修改本地文件，请提示用户先到「设置 → 权限与目录」添加授权目录；不要编造文件读写结果。",
    );
  }
  return lines.join("\n");
}

/** Instruction used when a model rejects native tool calling (HTTP 400/404). */
export function buildFallbackToolInstruction(directories: AuthorizedDirectory[], available: readonly string[] = Object.values(TOOL_NAMES)): string {
  const base = buildToolSystemPrompt(directories);
  return [
    base,
    "",
    "当前模型不支持原生 tools 协议时，请用以下标记块调用工具（不要放进代码块）。每次需要工具时输出一个或多个标记块，然后停止；收到工具结果后继续完成回答：",
    "<lume-tool>{\"name\":\"工具名\",\"arguments\":{...}}</lume-tool>",
    "可用工具名：" + available.join("、") + "。arguments 必须是合法的 JSON 对象，字段与工具定义一致。",
    "例如：<lume-tool>{\"name\":\"list_directory\",\"arguments\":{\"directory\":\"我的文档\"}}</lume-tool>。",
    "不要向用户展示或解释这些标记块；只有确实需要时调用。",
  ].join("\n");
}

export interface ParsedFallbackToolCall {
  id: string;
  name: string;
  arguments: string;
}

/**
 * Parse <lume-tool>{...}</lume-tool> blocks from plain assistant text and
 * strip them from the visible content. Returns null when no block exists.
 */
export function extractFallbackToolCalls(content: string): {
  text: string;
  calls: ParsedFallbackToolCall[];
} | null {
  const pattern = /<lume-tool>([\s\S]*?)<\/lume-tool>/gi;
  const calls: ParsedFallbackToolCall[] = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(content)) !== null) {
    const raw = match[1].trim();
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) continue;
      const record = parsed as { name?: unknown; arguments?: unknown };
      if (typeof record.name !== "string" || !isToolName(record.name)) continue;
      let argsValue: unknown = record.arguments;
      if (typeof argsValue === "string") {
        try {
          argsValue = JSON.parse(argsValue);
        } catch {
          continue;
        }
      }
      if (!argsValue || typeof argsValue !== "object" || Array.isArray(argsValue)) continue;
      calls.push({
        id: `fallback-${Date.now()}-${calls.length}`,
        name: record.name,
        arguments: JSON.stringify(argsValue),
      });
    } catch {
      /* Ignore malformed markers; keep the text intact for the model to fix. */
    }
  }
  if (calls.length === 0) return null;
  return {
    text: content.replace(pattern, "").replace(/\n{3,}/g, "\n\n").trim(),
    calls,
  };
}
