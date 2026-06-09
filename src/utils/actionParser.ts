import type { WorkspaceAction } from "../types/actions";
import { createId } from "./id";

const FENCED_ACTION_PATTERN = /```mano-action\s*([\s\S]*?)```/gi;
const TAGGED_ACTION_PATTERN = /<mano-action(?:\s+type="[^"]+")?\s*>([\s\S]*?)<\/mano-action>/gi;

interface RawAction {
  type?: string;
  kind?: string;
  path?: string;
  query?: string;
  command?: string;
  contents?: string;
  content?: string;
  maxResults?: number;
}

type ParsedActionShape =
  | { kind: "read_file"; path: string }
  | { kind: "write_file"; path: string; contents: string }
  | { kind: "search_files"; query: string; maxResults: number }
  | { kind: "run_command"; command: string };

function titleForAction(action: ParsedActionShape): string {
  switch (action.kind) {
    case "read_file":
      return `Read ${action.path}`;
    case "write_file":
      return `Write ${action.path}`;
    case "search_files":
      return `Search "${action.query}"`;
    case "run_command":
      return action.command;
  }
}

function normalizeAction(raw: RawAction): WorkspaceAction | null {
  const kind = raw.kind ?? raw.type;
  const createdAt = new Date().toISOString();

  if (kind === "read_file" && typeof raw.path === "string" && raw.path.trim()) {
    const action = {
      kind,
      path: raw.path.trim()
    } as const;
    return {
      ...action,
      id: createId("action"),
      title: titleForAction(action),
      status: "pending",
      createdAt
    };
  }

  if (kind === "write_file" && typeof raw.path === "string" && raw.path.trim()) {
    const contents = typeof raw.contents === "string" ? raw.contents : raw.content;
    if (typeof contents !== "string") {
      return null;
    }

    const action = {
      kind,
      path: raw.path.trim(),
      contents
    } as const;
    return {
      ...action,
      id: createId("action"),
      title: titleForAction(action),
      status: "pending",
      createdAt
    };
  }

  if (kind === "search_files" && typeof raw.query === "string" && raw.query.trim()) {
    const action = {
      kind,
      query: raw.query.trim(),
      maxResults: Math.min(Math.max(Number(raw.maxResults) || 20, 1), 40)
    } as const;
    return {
      ...action,
      id: createId("action"),
      title: titleForAction(action),
      status: "pending",
      createdAt
    };
  }

  if (kind === "run_command" && typeof raw.command === "string" && raw.command.trim()) {
    const action = {
      kind,
      command: raw.command.trim()
    } as const;
    return {
      ...action,
      id: createId("action"),
      title: titleForAction(action),
      status: "pending",
      createdAt
    };
  }

  return null;
}

function parseActionBlock(block: string): WorkspaceAction[] {
  try {
    const parsed = JSON.parse(block.trim()) as RawAction | RawAction[];
    const candidates = Array.isArray(parsed) ? parsed : [parsed];
    return candidates.flatMap((candidate) => {
      const action = normalizeAction(candidate);
      return action ? [action] : [];
    });
  } catch {
    return [];
  }
}

function collectMatches(content: string, pattern: RegExp): string[] {
  const matches: string[] = [];
  for (const match of content.matchAll(pattern)) {
    if (match[1]) {
      matches.push(match[1]);
    }
  }
  return matches;
}

export function parseWorkspaceActions(content: string): WorkspaceAction[] {
  return [
    ...collectMatches(content, FENCED_ACTION_PATTERN),
    ...collectMatches(content, TAGGED_ACTION_PATTERN)
  ].flatMap(parseActionBlock);
}

export function stripWorkspaceActionBlocks(content: string): string {
  return content
    .replace(FENCED_ACTION_PATTERN, "")
    .replace(TAGGED_ACTION_PATTERN, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
