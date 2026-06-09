import { Save, XCircle } from "lucide-react";
import type { OpenFile } from "../types/workspace";
import { MonacoFileEditor } from "./MonacoFileEditor";

interface EditorPanelProps {
  file: OpenFile | null;
  onChange: (contents: string) => void;
  onSave: () => void;
  onClose: () => void;
  saving: boolean;
}

export function EditorPanel({ file, onChange, onSave, onClose, saving }: EditorPanelProps) {
  return (
    <section className="editor-panel" aria-label="Editor">
      <header className="editor-header">
        {file ? (
          <>
            <div className="editor-file-meta">
              <div className="editor-file-name">{file.name}</div>
              <div className="editor-file-path">{file.path}</div>
            </div>
            <div className="editor-actions">
              {file.dirty ? <span className="dirty-pill">Unsaved</span> : <span className="clean-pill">Saved</span>}
              <button className="toolbar-button" type="button" onClick={onSave} disabled={!file.dirty || saving}>
                <Save size={15} />
                <span>{saving ? "Saving" : "Save"}</span>
              </button>
              <button className="icon-button" type="button" onClick={onClose} title="Close file">
                <XCircle size={16} />
              </button>
            </div>
          </>
        ) : (
          <div className="editor-file-meta">
            <div className="editor-file-name">No file selected</div>
            <div className="editor-file-path">Choose a file from the explorer</div>
          </div>
        )}
      </header>

      <div className="editor-body">
        {file ? (
          <MonacoFileEditor
            path={file.path}
            language={file.language}
            value={file.content}
            onChange={onChange}
            onSaveRequested={onSave}
          />
        ) : (
          <div className="editor-empty">
            <div className="editor-empty-title">Open a project file</div>
            <div className="editor-empty-subtitle">The workspace editor will appear here.</div>
          </div>
        )}
      </div>
    </section>
  );
}
