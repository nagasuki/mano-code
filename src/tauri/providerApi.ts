import { invoke } from "@tauri-apps/api/core";

export interface OpenAiStreamRequest {
  requestId: string;
  model: string;
  instructions: string;
  messages: Array<{
    role: "user" | "assistant";
    content: string;
  }>;
}

export interface OpenAiStreamSummary {
  outputText: string;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  latencyMs: number;
}

export interface ChatCompletionStreamRequest extends OpenAiStreamRequest {
  provider: string;
  baseUrl: string;
}

export function setApiKey(provider: string, apiKey: string): Promise<void> {
  return invoke<void>("set_api_key", { provider, apiKey });
}

export function deleteApiKey(provider: string): Promise<void> {
  return invoke<void>("delete_api_key", { provider });
}

export function hasApiKey(provider: string): Promise<boolean> {
  return invoke<boolean>("has_api_key", { provider });
}

export function streamOpenAiResponse(request: OpenAiStreamRequest): Promise<OpenAiStreamSummary> {
  return invoke<OpenAiStreamSummary>("stream_openai_response", { request });
}

export function streamDeepSeekResponse(request: OpenAiStreamRequest): Promise<OpenAiStreamSummary> {
  return invoke<OpenAiStreamSummary>("stream_deepseek_response", { request });
}

export function streamAnthropicResponse(request: OpenAiStreamRequest): Promise<OpenAiStreamSummary> {
  return invoke<OpenAiStreamSummary>("stream_anthropic_response", { request });
}

export function streamChatCompletionProvider(
  request: ChatCompletionStreamRequest
): Promise<OpenAiStreamSummary> {
  return invoke<OpenAiStreamSummary>("stream_chat_completion_provider", { request });
}
