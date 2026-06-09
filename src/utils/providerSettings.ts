import type { ProviderEndpointSettings, ProviderId, ProviderSettings } from "../types/chat";

const STORAGE_KEY = "mano-code.provider-settings.v1";
const ENDPOINT_STORAGE_KEY = "mano-code.provider-endpoints.v1";

export const PROVIDER_IDS: ProviderId[] = [
  "openai",
  "anthropic",
  "gemini",
  "openrouter",
  "deepseek",
  "ollama",
  "custom"
];

export const PROVIDER_LABELS: Record<ProviderId, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  gemini: "Google Gemini",
  openrouter: "OpenRouter",
  deepseek: "DeepSeek",
  ollama: "Ollama",
  custom: "Custom endpoint"
};

export const DEFAULT_PROVIDER_SETTINGS: ProviderSettings = {
  provider: "openai",
  model: "gpt-5.2"
};

export const DEFAULT_MODEL_BY_PROVIDER: Record<ProviderId, string> = {
  openai: "gpt-5.2",
  anthropic: "claude-sonnet-4-6",
  gemini: "gemini-3.5-flash",
  openrouter: "openai/gpt-5",
  deepseek: "deepseek-v4-pro",
  ollama: "gpt-oss:20b",
  custom: "model-name"
};

export const MODEL_OPTIONS_BY_PROVIDER: Record<ProviderId, string[]> = {
  openai: ["gpt-5.2", "gpt-5", "gpt-4.1"],
  anthropic: ["claude-sonnet-4-6", "claude-opus-4-7", "claude-haiku-4-5-20251001"],
  gemini: ["gemini-3.5-flash", "gemini-3.5-pro", "gemini-2.5-flash"],
  openrouter: [
    "openai/gpt-5",
    "anthropic/claude-sonnet-4",
    "google/gemini-2.5-pro",
    "deepseek/deepseek-v4-pro"
  ],
  deepseek: ["deepseek-v4-pro", "deepseek-v4-flash"],
  ollama: ["gpt-oss:20b", "llama3.2", "qwen3"],
  custom: ["model-name"]
};

export const DEFAULT_ENDPOINT_SETTINGS: ProviderEndpointSettings = {
  ollamaBaseUrl: "http://localhost:11434/v1",
  customBaseUrl: "http://localhost:8000/v1"
};

export function loadProviderSettings(): ProviderSettings {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return DEFAULT_PROVIDER_SETTINGS;
    }

    const parsed = JSON.parse(raw) as ProviderSettings;
    if (!PROVIDER_IDS.includes(parsed.provider) || typeof parsed.model !== "string") {
      return DEFAULT_PROVIDER_SETTINGS;
    }

    return {
      provider: parsed.provider,
      model: parsed.model.trim() || DEFAULT_MODEL_BY_PROVIDER[parsed.provider]
    };
  } catch {
    return DEFAULT_PROVIDER_SETTINGS;
  }
}

export function saveProviderSettings(settings: ProviderSettings): ProviderSettings {
  const provider = PROVIDER_IDS.includes(settings.provider) ? settings.provider : DEFAULT_PROVIDER_SETTINGS.provider;
  const next: ProviderSettings = {
    provider,
    model: settings.model.trim() || DEFAULT_MODEL_BY_PROVIDER[provider]
  };

  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function loadEndpointSettings(): ProviderEndpointSettings {
  try {
    const raw = window.localStorage.getItem(ENDPOINT_STORAGE_KEY);
    if (!raw) {
      return DEFAULT_ENDPOINT_SETTINGS;
    }

    const parsed = JSON.parse(raw) as ProviderEndpointSettings;
    return {
      ollamaBaseUrl: parsed.ollamaBaseUrl?.trim() || DEFAULT_ENDPOINT_SETTINGS.ollamaBaseUrl,
      customBaseUrl: parsed.customBaseUrl?.trim() || DEFAULT_ENDPOINT_SETTINGS.customBaseUrl
    };
  } catch {
    return DEFAULT_ENDPOINT_SETTINGS;
  }
}

export function saveEndpointSettings(settings: ProviderEndpointSettings): ProviderEndpointSettings {
  const next: ProviderEndpointSettings = {
    ollamaBaseUrl: settings.ollamaBaseUrl.trim() || DEFAULT_ENDPOINT_SETTINGS.ollamaBaseUrl,
    customBaseUrl: settings.customBaseUrl.trim() || DEFAULT_ENDPOINT_SETTINGS.customBaseUrl
  };

  window.localStorage.setItem(ENDPOINT_STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function providerRequiresApiKey(provider: ProviderId): boolean {
  return provider !== "ollama" && provider !== "custom";
}

export function providerSupportsApiKey(provider: ProviderId): boolean {
  return provider !== "ollama";
}

export function baseUrlForProvider(provider: ProviderId, settings: ProviderEndpointSettings): string | null {
  switch (provider) {
    case "deepseek":
      return "https://api.deepseek.com";
    case "gemini":
      return "https://generativelanguage.googleapis.com/v1beta/openai";
    case "openrouter":
      return "https://openrouter.ai/api/v1";
    case "ollama":
      return settings.ollamaBaseUrl;
    case "custom":
      return settings.customBaseUrl;
    default:
      return null;
  }
}
