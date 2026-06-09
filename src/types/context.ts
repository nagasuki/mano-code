export interface FileAttachment {
  path: string;
  name: string;
  addedAt: string;
}

export interface SearchResult {
  name: string;
  path: string;
  lineNumber: number | null;
  preview: string;
  score: number;
}

export interface WorkspaceContextFile {
  path: string;
  content: string;
  truncated: boolean;
}

export interface WorkspaceContext {
  rules: string | null;
  structure: string[];
  files: WorkspaceContextFile[];
  warnings: string[];
}
