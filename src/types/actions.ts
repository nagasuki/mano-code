export type WorkspaceActionKind = "read_file" | "write_file" | "search_files" | "run_command";
export type WorkspaceActionStatus = "pending" | "running" | "complete" | "error" | "dismissed";

interface BaseWorkspaceAction {
  id: string;
  kind: WorkspaceActionKind;
  title: string;
  status: WorkspaceActionStatus;
  createdAt: string;
  result?: string;
  error?: string;
}

export interface ReadFileAction extends BaseWorkspaceAction {
  kind: "read_file";
  path: string;
}

export interface WriteFileAction extends BaseWorkspaceAction {
  kind: "write_file";
  path: string;
  contents: string;
}

export interface SearchFilesAction extends BaseWorkspaceAction {
  kind: "search_files";
  query: string;
  maxResults: number;
}

export interface RunCommandAction extends BaseWorkspaceAction {
  kind: "run_command";
  command: string;
}

export type WorkspaceAction =
  | ReadFileAction
  | WriteFileAction
  | SearchFilesAction
  | RunCommandAction;

export interface CommandRunResult {
  command: string;
  exitCode: number | null;
  stdout: string;
  stderr: string;
}

export interface TerminalEntry {
  id: string;
  command: string;
  createdAt: string;
  status: "running" | "complete" | "error";
  exitCode?: number | null;
  stdout?: string;
  stderr?: string;
  error?: string;
}
