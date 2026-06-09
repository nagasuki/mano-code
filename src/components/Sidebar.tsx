import {
  Code2,
  FolderOpen,
  MessageSquareText,
  PanelLeft,
  Settings,
  TerminalSquare,
  X
} from "lucide-react";
import type { RecentProject } from "../types/workspace";

export type AppView = "workspace" | "chat" | "terminal" | "settings";

interface SidebarProps {
  currentView: AppView;
  projectPath: string | null;
  recentProjects: RecentProject[];
  onOpenFolder: () => void;
  onOpenRecentProject: (path: string) => void;
  onRemoveRecentProject: (path: string) => void;
  onChangeView: (view: AppView) => void;
}

export function Sidebar({
  currentView,
  projectPath,
  recentProjects,
  onOpenFolder,
  onOpenRecentProject,
  onRemoveRecentProject,
  onChangeView
}: SidebarProps) {
  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark" aria-hidden="true">
          <Code2 size={20} />
        </div>
        <div>
          <div className="brand-title">Mano Code</div>
          <div className="brand-subtitle">Local AI workspace</div>
        </div>
      </div>

      <nav className="activity-nav" aria-label="Primary">
        <button
          className={currentView === "workspace" ? "activity active" : "activity"}
          type="button"
          onClick={() => onChangeView("workspace")}
          title="Workspace"
        >
          <PanelLeft size={18} />
          <span>Workspace</span>
        </button>
        <button
          className={currentView === "chat" ? "activity active" : "activity"}
          type="button"
          onClick={() => onChangeView("chat")}
          title="Chat"
        >
          <MessageSquareText size={18} />
          <span>Chat</span>
        </button>
        <button
          className={currentView === "terminal" ? "activity active" : "activity"}
          type="button"
          onClick={() => onChangeView("terminal")}
          title="Terminal"
        >
          <TerminalSquare size={18} />
          <span>Terminal</span>
        </button>
        <button
          className={currentView === "settings" ? "activity active" : "activity"}
          type="button"
          onClick={() => onChangeView("settings")}
          title="Settings"
        >
          <Settings size={18} />
          <span>Settings</span>
        </button>
      </nav>

      <button className="open-folder-button" type="button" onClick={onOpenFolder}>
        <FolderOpen size={18} />
        <span>Open Folder</span>
      </button>

      <section className="recent-section" aria-label="Recent projects">
        <div className="section-heading">Recent</div>
        <div className="recent-list">
          {recentProjects.length === 0 ? (
            <div className="empty-note">No recent projects</div>
          ) : (
            recentProjects.map((project) => (
              <div
                className={project.path === projectPath ? "recent-project active" : "recent-project"}
                key={project.path}
              >
                <button
                  className="recent-project-main"
                  type="button"
                  onClick={() => onOpenRecentProject(project.path)}
                  title={project.path}
                >
                  <span className="recent-project-name">{project.name}</span>
                  <span className="recent-project-path">{project.path}</span>
                </button>
                <button
                  className="icon-button subtle"
                  type="button"
                  onClick={() => onRemoveRecentProject(project.path)}
                  title="Remove recent project"
                >
                  <X size={14} />
                </button>
              </div>
            ))
          )}
        </div>
      </section>
    </aside>
  );
}
