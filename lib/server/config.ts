import "server-only";

export type ApiStyle = "chat" | "responses" | "messages";

export interface ServerConfig {
  defaultTemperature: number;
  maxOutputTokens: number;
  defaultSystemPrompt: string;
  maxMessages: number;
  maxMessageChars: number;
  maxTotalChars: number;
  maxSystemPromptChars: number;
  rateLimit: {
    session: number;
    ip: number;
    windowMs: number;
  };
  upstreamTimeoutMs: number;
  allowedOrigins: string[];
}

function readInt(value: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function readNumber(
  value: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  const parsed = Number.parseFloat(value ?? "");
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function buildConfig(): ServerConfig {
  return {
    defaultTemperature: readNumber(process.env.DEFAULT_TEMPERATURE, 0.7, 0, 2),
    maxOutputTokens: readInt(process.env.MAX_OUTPUT_TOKENS, 2048, 1, 128000),
    defaultSystemPrompt:
      process.env.DEFAULT_SYSTEM_PROMPT?.trim() ||
      "You are a helpful, thoughtful AI assistant. Answer clearly and accurately. Do not invent facts. If you are unsure, say so.",
    maxMessages: readInt(process.env.MAX_MESSAGES, 40, 1, 200),
    maxMessageChars: readInt(process.env.MAX_MESSAGE_CHARS, 12000, 100, 200000),
    maxTotalChars: readInt(process.env.MAX_TOTAL_CHARS, 48000, 100, 1000000),
    maxSystemPromptChars: readInt(process.env.MAX_SYSTEM_PROMPT_CHARS, 4000, 0, 50000),
    rateLimit: {
      session: readInt(process.env.RATE_LIMIT_SESSION, 20, 1, 10000),
      ip: readInt(process.env.RATE_LIMIT_IP, 40, 1, 100000),
      windowMs: readInt(process.env.RATE_LIMIT_WINDOW_MS, 60000, 1000, 86_400_000),
    },
    upstreamTimeoutMs: readInt(process.env.UPSTREAM_TIMEOUT_MS, 120000, 5000, 600000),
    allowedOrigins: (process.env.ALLOWED_ORIGINS || "")
      .split(",")
      .map((origin) => origin.trim().replace(/\/+$/, ""))
      .filter(Boolean),
  };
}

export const serverConfig: ServerConfig = buildConfig();
