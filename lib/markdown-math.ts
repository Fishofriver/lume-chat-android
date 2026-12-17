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
  if (!content.includes("\\[") && !content.includes("\\(")) return content;

  const store: string[] = [];
  let text = protect(
    content,
    /^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?^ {0,3}\1[ \t]*(?=\n|$)/gm,
    store,
  );
  text = protect(text, /`+[^`\n]*`+/g, store);
  text = protect(text, /\$\$[\s\S]*?\$\$|\$[^$\n]*\$/g, store);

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
  text = restore(text, store);
  return text;
}
