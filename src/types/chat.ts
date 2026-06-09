import type { FileAttachment } from "./context";
import type { WorkspaceAction } from "./actions";

export type ChatRole = "user" | "assistant";
export type ChatMessageStatus = "complete" | "streaming" | "error";
export type ProviderId =
  | "openai"
  | "anthropic"
  | "gemini"
  | "openrouter"
  | "deepseek"
  | "ollama"
  | "custom";

export interface TokenUsage {
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  latencyMs: number | null;
  estimated?: boolean;
}

export interface ChatMessage {
  id: string;
  role: ChatRole;
  content: string;
  createdAt: string;
  status: ChatMessageStatus;
  actions?: WorkspaceAction[];
  usage?: TokenUsage;
}

export interface ChatSession {
  id: string;
  title: string;
  workspacePath: string | null;
  provider: ProviderId;
  model: string;
  attachedFiles: FileAttachment[];
  messages: ChatMessage[];
  createdAt: string;
  updatedAt: string;
}

export interface ProviderSettings {
  provider: ProviderId;
  model: string;
}

export interface ProviderEndpointSettings {
  ollamaBaseUrl: string;
  customBaseUrl: string;
}

export interface ProviderChatMessage {
  role: ChatRole;
  content: string;
}
