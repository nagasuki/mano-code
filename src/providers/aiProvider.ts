import { listen } from "@tauri-apps/api/event";
import type { ProviderChatMessage, ProviderId, TokenUsage } from "../types/chat";
import {
  streamAnthropicResponse,
  streamChatCompletionProvider,
  streamDeepSeekResponse,
  streamOpenAiResponse
} from "../tauri/providerApi";

export interface StreamMessageInput {
  requestId: string;
  model: string;
  instructions: string;
  messages: ProviderChatMessage[];
  baseUrl?: string | null;
  onDelta: (delta: string) => void;
}

export interface StreamMessageResult {
  content: string;
  usage: TokenUsage;
}

export interface AiProvider {
  id: ProviderId;
  label: string;
  sendMessage(input: Omit<StreamMessageInput, "onDelta">): Promise<StreamMessageResult>;
  streamMessage(input: StreamMessageInput): Promise<StreamMessageResult>;
  countTokens?(messages: ProviderChatMessage[]): Promise<number | null>;
  getModels?(): Promise<string[]>;
  estimateCost?(usage: TokenUsage, model: string): number | null;
}

interface StreamDeltaEvent {
  requestId: string;
  delta: string;
}

class OpenAiResponsesProvider implements AiProvider {
  id = "openai" as const;
  label = "OpenAI";

  async sendMessage(input: Omit<StreamMessageInput, "onDelta">): Promise<StreamMessageResult> {
    let content = "";
    return this.streamMessage({
      ...input,
      onDelta: (delta) => {
        content += delta;
      }
    }).then((result) => ({
      content: result.content || content,
      usage: result.usage
    }));
  }

  async streamMessage(input: StreamMessageInput): Promise<StreamMessageResult> {
    const unlisten = await listen<StreamDeltaEvent>("chat_stream_delta", (event) => {
      if (event.payload.requestId === input.requestId) {
        input.onDelta(event.payload.delta);
      }
    });

    try {
      const summary = await streamOpenAiResponse({
        requestId: input.requestId,
        model: input.model,
        instructions: input.instructions,
        messages: input.messages
      });

      return {
        content: summary.outputText,
        usage: {
          inputTokens: summary.inputTokens,
          outputTokens: summary.outputTokens,
          totalTokens: summary.totalTokens,
          latencyMs: summary.latencyMs
        }
      };
    } finally {
      unlisten();
    }
  }

  async countTokens(): Promise<number | null> {
    return null;
  }

  async getModels(): Promise<string[]> {
    return ["gpt-5.2", "gpt-5", "gpt-4.1"];
  }

  estimateCost(): number | null {
    return null;
  }
}

export const openAiProvider = new OpenAiResponsesProvider();

class DeepSeekChatProvider implements AiProvider {
  id = "deepseek" as const;
  label = "DeepSeek";

  async sendMessage(input: Omit<StreamMessageInput, "onDelta">): Promise<StreamMessageResult> {
    let content = "";
    return this.streamMessage({
      ...input,
      onDelta: (delta) => {
        content += delta;
      }
    }).then((result) => ({
      content: result.content || content,
      usage: result.usage
    }));
  }

  async streamMessage(input: StreamMessageInput): Promise<StreamMessageResult> {
    const unlisten = await listen<StreamDeltaEvent>("chat_stream_delta", (event) => {
      if (event.payload.requestId === input.requestId) {
        input.onDelta(event.payload.delta);
      }
    });

    try {
      const summary = await streamDeepSeekResponse({
        requestId: input.requestId,
        model: input.model,
        instructions: input.instructions,
        messages: input.messages
      });

      return {
        content: summary.outputText,
        usage: {
          inputTokens: summary.inputTokens,
          outputTokens: summary.outputTokens,
          totalTokens: summary.totalTokens,
          latencyMs: summary.latencyMs
        }
      };
    } finally {
      unlisten();
    }
  }

  async countTokens(): Promise<number | null> {
    return null;
  }

  async getModels(): Promise<string[]> {
    return ["deepseek-v4-pro", "deepseek-v4-flash"];
  }

  estimateCost(): number | null {
    return null;
  }
}

export const deepSeekProvider = new DeepSeekChatProvider();

class AnthropicMessagesProvider implements AiProvider {
  id = "anthropic" as const;
  label = "Anthropic";

  async sendMessage(input: Omit<StreamMessageInput, "onDelta">): Promise<StreamMessageResult> {
    let content = "";
    return this.streamMessage({
      ...input,
      onDelta: (delta) => {
        content += delta;
      }
    }).then((result) => ({
      content: result.content || content,
      usage: result.usage
    }));
  }

  async streamMessage(input: StreamMessageInput): Promise<StreamMessageResult> {
    const unlisten = await listen<StreamDeltaEvent>("chat_stream_delta", (event) => {
      if (event.payload.requestId === input.requestId) {
        input.onDelta(event.payload.delta);
      }
    });

    try {
      const summary = await streamAnthropicResponse({
        requestId: input.requestId,
        model: input.model,
        instructions: input.instructions,
        messages: input.messages
      });

      return {
        content: summary.outputText,
        usage: {
          inputTokens: summary.inputTokens,
          outputTokens: summary.outputTokens,
          totalTokens: summary.totalTokens,
          latencyMs: summary.latencyMs
        }
      };
    } finally {
      unlisten();
    }
  }

  async getModels(): Promise<string[]> {
    return ["claude-sonnet-4-6", "claude-opus-4-7", "claude-haiku-4-5-20251001"];
  }

  estimateCost(): number | null {
    return null;
  }
}

class CompatibleChatProvider implements AiProvider {
  id: ProviderId;
  label: string;
  private models: string[];

  constructor(id: ProviderId, label: string, models: string[]) {
    this.id = id;
    this.label = label;
    this.models = models;
  }

  async sendMessage(input: Omit<StreamMessageInput, "onDelta">): Promise<StreamMessageResult> {
    let content = "";
    return this.streamMessage({
      ...input,
      onDelta: (delta) => {
        content += delta;
      }
    }).then((result) => ({
      content: result.content || content,
      usage: result.usage
    }));
  }

  async streamMessage(input: StreamMessageInput): Promise<StreamMessageResult> {
    if (!input.baseUrl) {
      throw new Error(`${this.label} requires a base URL.`);
    }

    const unlisten = await listen<StreamDeltaEvent>("chat_stream_delta", (event) => {
      if (event.payload.requestId === input.requestId) {
        input.onDelta(event.payload.delta);
      }
    });

    try {
      const summary = await streamChatCompletionProvider({
        provider: this.id,
        baseUrl: input.baseUrl,
        requestId: input.requestId,
        model: input.model,
        instructions: input.instructions,
        messages: input.messages
      });

      return {
        content: summary.outputText,
        usage: {
          inputTokens: summary.inputTokens,
          outputTokens: summary.outputTokens,
          totalTokens: summary.totalTokens,
          latencyMs: summary.latencyMs
        }
      };
    } finally {
      unlisten();
    }
  }

  async getModels(): Promise<string[]> {
    return this.models;
  }

  estimateCost(): number | null {
    return null;
  }
}

export const anthropicProvider = new AnthropicMessagesProvider();
export const geminiProvider = new CompatibleChatProvider("gemini", "Google Gemini", [
  "gemini-3.5-flash",
  "gemini-3.5-pro",
  "gemini-2.5-flash"
]);
export const openRouterProvider = new CompatibleChatProvider("openrouter", "OpenRouter", [
  "openai/gpt-5",
  "anthropic/claude-sonnet-4",
  "google/gemini-2.5-pro",
  "deepseek/deepseek-v4-pro"
]);
export const ollamaProvider = new CompatibleChatProvider("ollama", "Ollama", [
  "gpt-oss:20b",
  "llama3.2",
  "qwen3"
]);
export const customProvider = new CompatibleChatProvider("custom", "Custom endpoint", ["model-name"]);

export const providers: Record<ProviderId, AiProvider> = {
  openai: openAiProvider,
  anthropic: anthropicProvider,
  gemini: geminiProvider,
  openrouter: openRouterProvider,
  deepseek: deepSeekProvider,
  ollama: ollamaProvider,
  custom: customProvider
};
