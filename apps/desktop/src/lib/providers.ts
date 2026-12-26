import type { ModelCatalogItem } from "../types";

interface Provider {
  name: string;
  /** Where the user makes a key, or gets the program. */
  page?: string;
  place?: { label: string; example: string };
  /** The command that signs in without a key. */
  command?: string;
}

const PROVIDERS: Record<string, Provider> = {
  anthropic: { name: "Anthropic", page: "https://platform.claude.com/keys/api-keys" },
  openai: { name: "OpenAI", page: "https://platform.openai.com/api-keys" },
  gemini: { name: "Google Gemini", page: "https://aistudio.google.com/apikey" },
  grok: { name: "xAI", page: "https://console.x.ai/team/default/api-keys" },
  deepseek: { name: "DeepSeek", page: "https://platform.deepseek.com/api_keys" },
  meta: { name: "Meta", page: "https://dev.meta.ai/" },
  nvidia: { name: "NVIDIA", page: "https://build.nvidia.com/" },
  openrouter: { name: "OpenRouter", page: "https://openrouter.ai/settings/keys" },
  bedrock: {
    name: "Amazon Bedrock",
    place: { label: "Region", example: "us-east-1" },
    command: "aws sso login",
  },
  vertex: {
    name: "Google Vertex AI",
    place: { label: "Project ID", example: "my-project" },
    command: "gcloud auth login",
  },
  azure: {
    name: "Microsoft Azure",
    place: { label: "Endpoint", example: "https://my-resource.openai.azure.com" },
    command: "az login",
  },
  ollama: {
    name: "Ollama",
    page: "https://ollama.com/download",
    place: { label: "Address", example: "http://127.0.0.1:11434" },
  },
  compatible: { name: "Other server" },
};

export function providerOf(id: string): Provider {
  return PROVIDERS[id] ?? { name: id };
}

export function providerName(id: string): string {
  return providerOf(id).name;
}

/** The models of a provider: those that Kestrel recommends, and then all others that it has. */
export function modelsOf(
  provider: string,
  known: ModelCatalogItem[],
  live: ModelCatalogItem[],
  query: string,
): ModelCatalogItem[] {
  const own = known.filter((model) => model.provider === provider);
  const specs = new Set(own.map((model) => model.spec));
  const all = [...own, ...live.filter((model) => !specs.has(model.spec))];
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const name = providerName(provider).toLowerCase();
  return all.filter((model) => {
    const text = `${name} ${model.spec} ${model.choice} ${model.notes}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}
