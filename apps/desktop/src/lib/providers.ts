import type { ModelCatalogItem, ProviderAuthStatus } from "../types";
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

/** What Kestrel calls the sign-in to OpenAI that is not a key. */
export const CHATGPT = "chatgpt";

/**
 * What the user can do about the access to a provider. For OpenAI, they choose between ChatGPT and
 * a key, which can both be saved. `picked` is what they have clicked on since.
 */
export function choicesOf(
  { provider, source, saved }: ProviderAuthStatus,
  picked: string | null = null,
) {
  const used = saved.find((one) => one.isUsed)?.name ?? null;
  // A key from the environment comes first, so to save another would change nothing.
  const canAdd = !source || used !== null || Boolean(providerOf(provider).command);
  const has = (name: string) => saved.some((one) => one.name === name);
  const hasChoice = provider === "openai" && canAdd;
  const chosen = hasChoice ? (picked ?? used) : null;
  return {
    /** Where the access comes from if Kestrel did not save it. */
    otherSource: used ? null : source,
    hasChoice,
    chosen,
    used,
    shown: hasChoice ? saved.filter((one) => one.name === chosen) : saved,
    canAddKey:
      canAdd && provider !== "ollama" && !has(provider) && (!hasChoice || chosen === provider),
    canSignIn:
      canAdd &&
      ((provider === "openrouter" && !has(provider)) || (chosen === CHATGPT && !has(CHATGPT))),
  };
}

export const OPENROUTER_DEFAULT_MODEL = "openrouter/nvidia/nemotron-3.5-super-vl:free";

/** Default starter model for a provider when the user connects it. */
export function providerDefaultModel(
  models: ModelCatalogItem[],
  provider: string,
): ModelCatalogItem | null {
  const ofProvider = models.filter((m) => m.provider === provider);
  if (provider === "openrouter") {
    return (
      ofProvider.find((m) => m.spec === OPENROUTER_DEFAULT_MODEL) ??
      ofProvider[0] ??
      null
    );
  }
  return ofProvider[0] ?? null;
}

/** The model for a session that has none yet: the first that can be used. */
export function defaultModelFor(models: ModelCatalogItem[]): ModelCatalogItem | null {
  const ready = models.filter((m) => m.hasCredentials);
  if (ready.length === 0) return null;
  const openrouter = providerDefaultModel(ready, "openrouter");
  if (ready.every((m) => m.provider === "openrouter") && openrouter) {
    return openrouter;
  }
  return ready[0] ?? null;
}

export function providerOf(id: string): Provider {
  return PROVIDERS[id] ?? { name: id };
}

/**
 * An error of Kestrel as the app shows it. If a key is missing, Kestrel tells what to do in a
 * terminal, which is of no use here.
 */
export function shownError(error: string): string {
  const missing = /no API key for \S+?(?: \((.*)\))?\. Run `kestrel auth login (\S+)`/s.exec(error);
  if (!missing) return error;
  const [, problem, account = ""] = missing;
  const name = providerName(account);
  if (!problem) return `There is no API key for ${name} yet. Add one in Models.`;
  if (problem.includes("macOS did not get your permission")) {
    return `Kestrel couldn't read your saved ${name} key because macOS didn't get your permission. Send the message again and choose Always Allow.`;
  }
  return `Kestrel couldn't read your saved ${name} key: ${problem.replace(/^could not read the saved key from /, "")}`;
}

export function providerName(id: string): string {
  return providerOf(id).name;
}

/** The models that Kestrel offers, and then those that the providers have got since. */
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
