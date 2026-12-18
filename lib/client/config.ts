export const CLIENT_CONFIG = {
  defaultTemperature: 0.7,
  maxOutputTokens: 2048,
  defaultSystemPrompt:
    "You are a helpful, thoughtful AI assistant. Answer clearly and accurately. Do not invent facts. If you are unsure, say so.",
  maxMessages: 40,
  maxMessageChars: 12000,
  maxTotalChars: 48000,
  maxSystemPromptChars: 4000,
  chatIdleTimeoutMs: 120000,
  imageTimeoutMs: 600000,
  modelFetchTimeoutMs: 30000,
} as const;
