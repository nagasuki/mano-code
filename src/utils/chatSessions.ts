import type { ChatSession, ProviderSettings } from "../types/chat";
import { createId } from "./id";

const STORAGE_KEY = "mano-code.chat-sessions.v1";

function readAllSessions(): ChatSession[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return [];
    }

    const parsed = JSON.parse(raw) as ChatSession[];
    if (!Array.isArray(parsed)) {
      return [];
    }

    return parsed
      .filter((session) => typeof session.id === "string")
      .map((session) => ({
        ...session,
        attachedFiles: Array.isArray(session.attachedFiles) ? session.attachedFiles : [],
        messages: Array.isArray(session.messages)
          ? session.messages.map((message) => ({
              ...message,
              actions: Array.isArray(message.actions) ? message.actions : []
            }))
          : []
      }));
  } catch {
    return [];
  }
}

function writeAllSessions(sessions: ChatSession[]) {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions));
}

export function createChatSession(
  workspacePath: string | null,
  providerSettings: ProviderSettings
): ChatSession {
  const now = new Date().toISOString();
  return {
    id: createId("session"),
    title: "New session",
    workspacePath,
    provider: providerSettings.provider,
    model: providerSettings.model,
    attachedFiles: [],
    messages: [],
    createdAt: now,
    updatedAt: now
  };
}

export function loadChatSessions(
  workspacePath: string | null,
  providerSettings: ProviderSettings
): ChatSession[] {
  const sessions = readAllSessions()
    .filter((session) => session.workspacePath === workspacePath)
    .sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt));

  if (sessions.length > 0) {
    return sessions;
  }

  const created = createChatSession(workspacePath, providerSettings);
  saveChatSession(created);
  return [created];
}

export function saveChatSession(session: ChatSession): void {
  const existing = readAllSessions().filter((item) => item.id !== session.id);
  writeAllSessions([session, ...existing]);
}

export function deleteChatSession(sessionId: string): void {
  writeAllSessions(readAllSessions().filter((session) => session.id !== sessionId));
}

export function titleFromPrompt(prompt: string): string {
  const singleLine = prompt.replace(/\s+/g, " ").trim();
  if (!singleLine) {
    return "New session";
  }

  return singleLine.length > 42 ? `${singleLine.slice(0, 42)}...` : singleLine;
}
