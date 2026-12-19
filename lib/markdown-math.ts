const TOKEN_START = "\uE000";
const TOKEN_END = "\uE001";
const MATH_TOKEN_START = "\uE002";
const MATH_TOKEN_END = "\uE003";

function protect(
  text: string,
  pattern: RegExp,
  store: string[],
  tokenStart = TOKEN_START,
  tokenEnd = TOKEN_END,
): string {
  return text.replace(pattern, (match) => {
    const token = `${tokenStart}${store.length}${tokenEnd}`;
    store.push(match);
    return token;
  });
}

function restore(
  text: string,
  store: string[],
  tokenStart = TOKEN_START,
  tokenEnd = TOKEN_END,
): string {
  const pattern = new RegExp(
    `${tokenStart}(\\d+)${tokenEnd}`,
    "g",
  );
  return text.replace(
    pattern,
    (_match, index: string) => store[Number(index)] ?? "",
  );
}

/**
 * Models commonly use LaTeX delimiters \(...\) and \[...\]. Once Markdown
 * sees those, it consumes the backslashes as escapes, so formulas turn into
 * ordinary "(...)" or "[...]" text. Normalize them to $...$ / $$...$$ before
 * Markdown parsing. Code fences, inline code and already-dollar-delimited
 * math are protected so their contents are not rewritten.
 */
export function normalizeMathDelimiters(content: string): string {
  const needsDelimiterNormalization =
    content.includes("\\[") || content.includes("\\(");
  if (!needsDelimiterNormalization && !content.includes("$")) return content;

  const store: string[] = [];
  let text = protect(
    content,
    /^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?^ {0,3}\1[ \t]*(?=\n|$)/gm,
    store,
  );
  text = protect(text, /`+[^`\n]*`+/g, store);
  if (needsDelimiterNormalization) {
    const mathStore: string[] = [];
    text = protect(
      text,
      /\$\$[\s\S]*?\$\$|\$[^$\n]*\$/g,
      mathStore,
      MATH_TOKEN_START,
      MATH_TOKEN_END,
    );

    // Display delimiters on their own line remain display math.
    text = text.replace(
      /(^|\n)([ \t]*)\\\[([\s\S]*?)\\\][ \t]*(?=\n|$)/g,
      (_match, lead: string, indent: string, body: string) =>
        `${lead}${indent}$$\n${body.trim()}\n$$`,
    );

    // Inline occurrences still render as KaTeX math instead of disappearing
    // into plain brackets.
    text = text.replace(/\\\[([\s\S]*?)\\\]/g, (_match, body: string) =>
      `$$${body.trim()}$$`,
    );
    text = text.replace(
      /\\\(([\s\S]*?)\\\)/g,
      (_match, body: string) => `$${body.trim()}$`, // "$body$" delimiters
    );
    text = restore(text, mathStore, MATH_TOKEN_START, MATH_TOKEN_END);
  }

  text = fixStrayMathBars(text);
  text = restore(text, store);
  return text;
}

// Models occasionally leave a single, unmatched vertical bar inside a formula
// (for example `e^{i\pi} + | 1 = 0`), which KaTeX renders as a tall stray
// line. Paired bars are intentional absolute values / norms; only clean up an
// odd count. Remove the whole delimiter token so a dangling `\left`/`\bigl`
// is never left without its delimiter.
const MATH_BAR_TOKEN =
  /(\\(?:left|right|middle|bigl|bigr|Bigl|Bigr|biggl|biggr|Biggl|Biggr|big|Big|bigg|Bigg)\s*)?(?:\\[lLrR]?[Vv]ert|\\mid|\\parallel|\\\||\|)/g;

function chooseStrayBar(tokens: RegExpMatchArray[]): number {
  // Prefer a plain bar / delimiter macro that is not part of a \left...\right
  // balance pair.
  for (let index = tokens.length - 1; index >= 0; index -= 1) {
    const prefix = tokens[index][1] ?? "";
    if (!/^\\(?:left|right)\b/.test(prefix)) return index;
  }
  const left = tokens.filter((token) => /^\\left\b/.test(token[1] ?? "")).length;
  const right = tokens.filter((token) => /^\\right\b/.test(token[1] ?? "")).length;
  if (left > right) {
    for (let index = tokens.length - 1; index >= 0; index -= 1) {
      if (/^\\left\b/.test(tokens[index][1] ?? "")) return index;
    }
  }
  if (right > left) {
    for (let index = tokens.length - 1; index >= 0; index -= 1) {
      if (/^\\right\b/.test(tokens[index][1] ?? "")) return index;
    }
  }
  return tokens.length - 1;
}

function fixStrayMathBars(text: string): string {
  return text.replace(
    /\$\$[\s\S]*?\$\$|\$[^$\n]*\$/g,
    (segment) => {
      const delimiter = segment.startsWith("$$") ? "$$" : "$";
      const body = segment.slice(delimiter.length, -delimiter.length);
      const bars = Array.from(body.matchAll(MATH_BAR_TOKEN));
      if (bars.length % 2 === 0) return segment;
      const removeIndex = chooseStrayBar(bars);
      let seen = 0;
      const fixedBody = body.replace(MATH_BAR_TOKEN, (token) => {
        const index = seen;
        seen += 1;
        return index === removeIndex ? "" : token;
      });
      return `${delimiter}${fixedBody}${delimiter}`;
    },
  );
}

/**
 * CommonMark refuses to close `**` when the preceding character is CJK
 * punctuation and the following character is a CJK word character, so a
 * model reply such as `**答案：**金属杆…` leaks literal asterisks. Insert a
 * space after that closing delimiter. Code fences, inline code and math are
 * protected so their contents stay untouched.
 */
export function normalizeMarkdownContent(content: string): string {
  let text = normalizeMathDelimiters(content);
  if (!text.includes("**") && !text.includes("__")) return text;

  const store: string[] = [];
  text = protect(
    text,
    /^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?^ {0,3}\1[ \t]*(?=\n|$)/gm,
    store,
  );
  text = protect(text, /`+[^`\n]*`+/g, store);
  const mathStore: string[] = [];
  text = protect(
    text,
    /\$\$[\s\S]*?\$\$|\$[^$\n]*\$/g,
    mathStore,
    MATH_TOKEN_START,
    MATH_TOKEN_END,
  );
  text = text.split("\n").map(fixEmphasisLine).join("\n");
  text = restore(text, mathStore, MATH_TOKEN_START, MATH_TOKEN_END);
  text = restore(text, store);
  return text;
}

const PUNCTUATION_BEFORE_CLOSE = /[：；，。！？、）】》」』…—,.!?;:\-]/;
const PUNCTUATION_AFTER_CLOSE = /[：；，。！？、）】》」』…—,.!?;:\-]/;

/**
 * Repair paired emphasis markers on one line:
 * - trim inside whitespace (`** 晚归.docx**` -> `**晚归.docx**`);
 * - only insert the CJK separator after a *closing* `**`/`__`, never after an
 *   opening one (`：**重点` must stay intact unless the block is a closing
 *   marker).
 * Unpaired markers, code/math tokens and identifier underscores are left
 * untouched.
 */
function fixEmphasisLine(line: string): string {
  let result = "";
  let index = 0;

  while (index < line.length) {
    const boldStart = line.indexOf("**", index);
    const underscoreStart = line.indexOf("__", index);
    const starts = [boldStart, underscoreStart].filter((value) => value >= 0);
    if (starts.length === 0) {
      result += line.slice(index);
      break;
    }
    const start = Math.min(...starts);
    const delimiter = line.startsWith("**", start) ? "**" : "__";
    const end = line.indexOf(delimiter, start + 2);
    if (end < 0) {
      result += line.slice(index, start + 2);
      index = start + 2;
      continue;
    }

    if (delimiter === "__") {
      const before = line[start - 1] ?? "";
      const after = line[end + 2] ?? "";
      if (/[A-Za-z0-9_]/.test(before) || /[A-Za-z0-9_]/.test(after)) {
        result += line.slice(index, start + 2);
        index = start + 2;
        continue;
      }
    }

    const content = line.slice(start + 2, end).trim();
    if (!content) {
      result += line.slice(index, start + 2);
      index = start + 2;
      continue;
    }

    result += line.slice(index, start) + delimiter + content + delimiter;
    const closeBefore = line[end - 1] ?? "";
    const closeAfter = line[end + 2] ?? "";
    if (
      PUNCTUATION_BEFORE_CLOSE.test(closeBefore) &&
      closeAfter.length > 0 &&
      !/\s/.test(closeAfter) &&
      !PUNCTUATION_AFTER_CLOSE.test(closeAfter)
    ) {
      result += " ";
    }
    index = end + 2;
  }

  return result;
}
