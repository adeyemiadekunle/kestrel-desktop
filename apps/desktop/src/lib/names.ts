import type { PermissionMode, SessionSnapshot } from "../types";

export const MODES: Array<{ value: PermissionMode; label: string }> = [
  { value: "interactive", label: "Ask before changes" },
  { value: "workspace-write", label: "Edit files freely" },
  { value: "read-only", label: "Only read" },
];

const PROVIDERS: Record<string, string> = {
  anthropic: "Anthropic (Claude)",
  openai: "OpenAI (GPT)",
  gemini: "Google (Gemini)",
  xai: "xAI (Grok)",
  deepseek: "DeepSeek",
  nvidia: "NVIDIA",
  openrouter: "OpenRouter",
  mistral: "Mistral",
  meta: "Meta (Llama)",
  groq: "Groq",
  azure: "Microsoft Azure",
  bedrock: "Amazon Bedrock",
  vertex: "Google Vertex AI",
};

export function providerName(id: string): string {
  return PROVIDERS[id] ?? id;
}

/** The part of a model's name that tells it from others: `openai/gpt-6.2` is `gpt-6.2`. */
export function modelName(spec: string): string {
  return spec.slice(spec.indexOf("/") + 1) || spec;
}

export function contextLeft({ usedTokens, contextWindow }: SessionSnapshot): number {
  const used = usedTokens / Math.max(contextWindow, 1);
  return Math.max(0, Math.min(100, Math.round((1 - used) * 100)));
}

/** Whether more tries will not help, as the company wants a key first. */
export function isAboutKeys(error: string): boolean {
  return /\bAPI[ _]?key|credential|\b401\b|unauthorized|not signed in/i.test(error);
}

export const isMac = typeof navigator !== "undefined" && /Mac/.test(navigator.userAgent);
/** The key that shortcuts start with. */
export const MOD = isMac ? "⌘" : "Ctrl+";

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
