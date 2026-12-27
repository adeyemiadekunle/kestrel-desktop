import type { ModelCatalogItem } from "../types";
import { modelName } from "./names";
import { rank } from "./suggest";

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

/** The models that Kestrel knows, and then all others that the providers themselves have. */
export function withOthers(
  known: ModelCatalogItem[],
  others: ModelCatalogItem[],
): ModelCatalogItem[] {
  const specs = new Set(known.map((model) => model.spec));
  return [...known, ...others.filter((model) => !specs.has(model.spec))];
}

/**
 * The models that can be used right away, those of one provider together. The provider with the best
 * match comes first.
 */
export function modelsToChoose(
  known: ModelCatalogItem[],
  others: Record<string, ModelCatalogItem[]>,
  query: string,
): ModelCatalogItem[] {
  const typed = query.trim();
  // Ollama has only what the user has put there.
  const more = typed ? Object.values(others).flat() : (others.ollama ?? []);
  const usable = withOthers(known, more).filter((model) => model.hasCredentials);
  const found = rank(usable, typed, (m) => [
    modelName(m.spec),
    m.spec,
    m.choice,
    providerName(m.provider),
    m.notes,
  ]);
  const [provider, ...name] = typed.split("/");
  const isWhole = /^[\w.-]+\/\S+$/.test(typed) && name.join("") !== "";
  const sameProvider = usable.find((model) => model.provider === provider);
  if (isWhole && sameProvider && !usable.some((model) => model.spec === typed)) {
    // A name that is on no list, such as that of a new model.
    found.push({ ...sameProvider, spec: typed, choice: typed, contextWindow: 0, notes: "" });
  }
  const order = [...new Set(found.map((model) => model.provider))];
  return order.flatMap((id) => found.filter((model) => model.provider === id));
}
