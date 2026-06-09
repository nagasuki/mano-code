export interface FileEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number | null;
  modified: number | null;
}

export interface OpenFile {
  path: string;
  name: string;
  language: string;
  content: string;
  savedContent: string;
  dirty: boolean;
}

export interface RecentProject {
  path: string;
  name: string;
  lastOpenedAt: string;
}
