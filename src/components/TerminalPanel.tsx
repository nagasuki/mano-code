import { Loader2, Play, TerminalSquare } from "lucide-react";
import { useState } from "react";
import type { TerminalEntry } from "../types/actions";

interface TerminalPanelProps {
  projectRoot: string | null;
  entries: TerminalEntry[];
  isRunning: boolean;
  onRunCommand: (command: string) => void;
}

export function TerminalPanel({ projectRoot, entries, isRunning, onRunCommand }: TerminalPanelProps) {
  const [draftCommand, setDraftCommand] = useState("");

  const submitCommand = () => {
    const command = draftCommand.trim();
    if (!command || !projectRoot || isRunning) {
      return;
    }

    onRunCommand(command);
    setDraftCommand("");
  };

  return (
    <section className="terminal-panel" aria-label="Terminal panel">
      <header className="panel-header compact">
        <div>
          <div className="panel-title">Terminal</div>
          <div className="panel-subtitle">{projectRoot ? "Project root shell" : "Open a project first"}</div>
        </div>
        <button
          className="icon-button"
          type="button"
          title="Run command"
          disabled={!draftCommand.trim() || !projectRoot || isRunning}
          onClick={submitCommand}
        >
          {isRunning ? <Loader2 className="spin" size={15} /> : <Play size={15} />}
        </button>
      </header>
      <div className="terminal-surface">
        <div className="terminal-input-row">
          <TerminalSquare size={14} />
          <input
            aria-label="Terminal command"
            value={draftCommand}
            disabled={!projectRoot || isRunning}
            placeholder={projectRoot ? "npm.cmd run typecheck" : "Open a project first"}
            onChange={(event) => setDraftCommand(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                submitCommand();
              }
            }}
          />
        </div>
        {entries.length === 0 ? (
          <div className="terminal-empty">No commands run yet.</div>
        ) : (
          <div className="terminal-history">
            {entries.map((entry) => (
              <article className={`terminal-entry ${entry.status}`} key={entry.id}>
                <div className="terminal-command-line">
                  <span>$</span>
                  <code>{entry.command}</code>
                  {entry.status === "running" ? <Loader2 className="spin" size={13} /> : null}
                  {entry.status !== "running" && typeof entry.exitCode !== "undefined" ? (
                    <span className="terminal-exit">exit {entry.exitCode ?? "?"}</span>
                  ) : null}
                </div>
                {entry.stdout ? <pre>{entry.stdout}</pre> : null}
                {entry.stderr ? <pre className="stderr">{entry.stderr}</pre> : null}
                {entry.error ? <pre className="stderr">{entry.error}</pre> : null}
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
