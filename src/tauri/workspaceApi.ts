import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import type { CommandRunResult } from "../types/actions";
import type { SearchResult, WorkspaceContext } from "../types/context";
import type { FileEntry } from "../types/workspace";

export async function openProjectFolder(): Promise<string | null> {
  const selected = await open({
    directory: true,
    multiple: false,
    title: "Open Project Folder"
  });

  return typeof selected === "string" ? selected : null;
}

export function listDirectory(root: string, relativePath = ""): Promise<FileEntry[]> {
  return invoke<FileEntry[]>("list_directory", { root, relativePath });
}

export function readTextFile(root: string, relativePath: string): Promise<string> {
  return invoke<string>("read_text_file", { root, relativePath });
}

export function writeTextFile(
  root: string,
  relativePath: string,
  contents: string
): Promise<void> {
  return invoke<void>("write_text_file", { root, relativePath, contents });
}

export function writeWorkspaceFile(
  root: string,
  relativePath: string,
  contents: string,
  createParentDirs = true
): Promise<void> {
  return invoke<void>("write_workspace_file", {
    root,
    relativePath,
    contents,
    createParentDirs
  });
}

export function runTerminalCommand(
  root: string,
  command: string
): Promise<CommandRunResult> {
  return invoke<CommandRunResult>("run_terminal_command", { root, command });
}

export function searchWorkspaceFiles(
  root: string,
  query: string,
  maxResults = 40
): Promise<SearchResult[]> {
  return invoke<SearchResult[]>("search_files", { root, query, maxResults });
}

export function buildWorkspaceContext(
  root: string,
  attachedFiles: string[],
  selectedFile: string | null,
  maxContextBytes = 64 * 1024,
  maxFiles = 8
): Promise<WorkspaceContext> {
  return invoke<WorkspaceContext>("build_workspace_context", {
    request: {
      root,
      attachedFiles,
      selectedFile,
      maxContextBytes,
      maxFiles
    }
  });
}
