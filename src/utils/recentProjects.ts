import type { RecentProject } from "../types/workspace";

const STORAGE_KEY = "mano-code.recent-projects";
const MAX_RECENT_PROJECTS = 8;

function projectNameFromPath(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "");
  const parts = trimmed.split(/[\\/]/);
  return parts[parts.length - 1] || trimmed;
}

export function loadRecentProjects(): RecentProject[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return [];
    }

    const parsed = JSON.parse(raw) as RecentProject[];
    if (!Array.isArray(parsed)) {
      return [];
    }

    return parsed.filter((project) => typeof project.path === "string");
  } catch {
    return [];
  }
}

export function rememberRecentProject(path: string): RecentProject[] {
  const project: RecentProject = {
    path,
    name: projectNameFromPath(path),
    lastOpenedAt: new Date().toISOString()
  };

  const existing = loadRecentProjects().filter((item) => item.path !== path);
  const next = [project, ...existing].slice(0, MAX_RECENT_PROJECTS);
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function removeRecentProject(path: string): RecentProject[] {
  const next = loadRecentProjects().filter((item) => item.path !== path);
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}
