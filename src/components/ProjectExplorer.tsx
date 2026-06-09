import { ChevronRight, FileCode2, Folder, FolderOpen, RefreshCw } from "lucide-react";
import type { CSSProperties } from "react";
import { useCallback, useEffect, useState } from "react";
import { listDirectory } from "../tauri/workspaceApi";
import type { FileEntry } from "../types/workspace";

interface TreeNode extends FileEntry {
  children?: TreeNode[];
  expanded?: boolean;
  loading?: boolean;
  error?: string | null;
}

interface ProjectExplorerProps {
  projectRoot: string | null;
  selectedPath: string | null;
  onOpenFile: (entry: FileEntry) => void;
}

function updateNode(nodes: TreeNode[], path: string, updater: (node: TreeNode) => TreeNode): TreeNode[] {
  return nodes.map((node) => {
    if (node.path === path) {
      return updater(node);
    }

    if (node.children) {
      return { ...node, children: updateNode(node.children, path, updater) };
    }

    return node;
  });
}

function toTreeNodes(entries: FileEntry[]): TreeNode[] {
  return entries.map((entry) => ({ ...entry }));
}

export function ProjectExplorer({ projectRoot, selectedPath, onOpenFile }: ProjectExplorerProps) {
  const [nodes, setNodes] = useState<TreeNode[]>([]);
  const [loadingRoot, setLoadingRoot] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadRoot = useCallback(async () => {
    if (!projectRoot) {
      setNodes([]);
      return;
    }

    setLoadingRoot(true);
    setError(null);
    try {
      const entries = await listDirectory(projectRoot);
      setNodes(toTreeNodes(entries));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : String(loadError));
    } finally {
      setLoadingRoot(false);
    }
  }, [projectRoot]);

  useEffect(() => {
    void loadRoot();
  }, [loadRoot]);

  const toggleFolder = async (node: TreeNode) => {
    if (!projectRoot || !node.isDirectory) {
      return;
    }

    if (node.expanded) {
      setNodes((current) => updateNode(current, node.path, (target) => ({ ...target, expanded: false })));
      return;
    }

    setNodes((current) =>
      updateNode(current, node.path, (target) => ({
        ...target,
        expanded: true,
        loading: target.children ? false : true,
        error: null
      }))
    );

    if (node.children) {
      return;
    }

    try {
      const entries = await listDirectory(projectRoot, node.path);
      setNodes((current) =>
        updateNode(current, node.path, (target) => ({
          ...target,
          children: toTreeNodes(entries),
          loading: false
        }))
      );
    } catch (loadError) {
      setNodes((current) =>
        updateNode(current, node.path, (target) => ({
          ...target,
          loading: false,
          error: loadError instanceof Error ? loadError.message : String(loadError)
        }))
      );
    }
  };

  const renderNode = (node: TreeNode, depth: number) => {
    const selected = selectedPath === node.path;
    const indent = { "--depth": depth } as CSSProperties;

    return (
      <div key={node.path || node.name}>
        <button
          className={selected ? "tree-row selected" : "tree-row"}
          style={indent}
          type="button"
          onClick={() => (node.isDirectory ? void toggleFolder(node) : onOpenFile(node))}
          title={node.path || node.name}
        >
          <ChevronRight
            className={node.expanded ? "tree-chevron expanded" : "tree-chevron"}
            size={14}
            aria-hidden="true"
          />
          {node.isDirectory ? (
            node.expanded ? (
              <FolderOpen className="tree-icon folder-icon" size={16} />
            ) : (
              <Folder className="tree-icon folder-icon" size={16} />
            )
          ) : (
            <FileCode2 className="tree-icon file-icon" size={15} />
          )}
          <span className="tree-label">{node.name}</span>
        </button>
        {node.loading ? <div className="tree-status" style={indent}>Loading...</div> : null}
        {node.error ? <div className="tree-error" style={indent}>{node.error}</div> : null}
        {node.expanded && node.children?.map((child) => renderNode(child, depth + 1))}
      </div>
    );
  };

  return (
    <section className="project-explorer" aria-label="Project explorer">
      <header className="panel-header">
        <div>
          <div className="panel-title">Explorer</div>
          <div className="panel-subtitle">{projectRoot ? "Project files" : "No folder"}</div>
        </div>
        <button className="icon-button" type="button" onClick={() => void loadRoot()} title="Refresh">
          <RefreshCw size={15} />
        </button>
      </header>

      <div className="tree-container">
        {!projectRoot ? <div className="empty-panel">Open a folder to begin.</div> : null}
        {loadingRoot ? <div className="empty-panel">Loading project...</div> : null}
        {error ? <div className="empty-panel error">{error}</div> : null}
        {!loadingRoot && !error && nodes.map((node) => renderNode(node, 0))}
      </div>
    </section>
  );
}
