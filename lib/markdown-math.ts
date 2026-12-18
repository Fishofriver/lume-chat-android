const TOKEN_START = "\uE000";
const TOKEN_END = "\uE001";

function protect(
  text: string,
  pattern: RegExp,
  store: string[],
): string {
  return text.replace(pattern, (match) => {
    const token = `${TOKEN_START}${store.length}${TOKEN_END}`;
    store.push(match);
    return token;
  });
}

function restore(text: string, store: string[]): string {
  return text.replace(
    /\uE000(\d+)\uE001/g,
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
    text = protect(text, /\$\$[\s\S]*?\$\$|\$[^$\n]*\$/g, mathStore);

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
    text = restore(text, mathStore);
  }

  text = fixStrayMathBars(text);
  text = restore(text, store);
  return text;
}

// Models occasionally leave a single, unmatched vertical bar inside a formula
// (for example `e^{i\pi} + | 1 = 0`), which KaTeX renders as a tall stray
// line. Paired bars are intentional absolute values / norms; only clean up an
// odd count. `\left|` and `\right|` become empty delimiters instead of being
// dropped outright, so the surrounding formula still parses.
const MATH_BAR_TOKEN =
  /\\left\||\\right\||\\middle\||\\big\||\\Big\||\\bigg\||\\Bigg\||\\vert|\\lvert|\\rvert|\\mid|(?<!\\)\|/g;

function fixStrayMathBars(text: string): string {
  return text.replace(
    /\$\$[\s\S]*?\$\$|\$[^$\n]*\$/g,
    (segment) => {
      const delimiter = segment.startsWith("$$") ? "$$" : "$";
      const body = segment.slice(delimiter.length, -delimiter.length);
      const bars = body.match(MATH_BAR_TOKEN);
      if (!bars || bars.length % 2 === 0) return segment;
      const fixedBody = body.replace(MATH_BAR_TOKEN, (token) => {
        if (token === "\\left|") return "\\left.";
        if (token === "\\right|") return "\\right.";
        return "";
      });
      return `${delimiter}${fixedBody}${delimiter}`;
    },
  );
}
