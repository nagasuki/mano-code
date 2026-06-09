import {
  Bot,
  Check,
  Edit3,
  FileText,
  Loader2,
  MessageSquarePlus,
  Paperclip,
  Pencil,
  Plus,
  Play,
  Search,
  Send,
  SlidersHorizontal,
  TerminalSquare,
  Trash2,
  X
} from "lucide-react";
import { useEffect, useState } from "react";
import type { WorkspaceAction } from "../types/actions";
import type { ChatSession, ProviderId, ProviderSettings, TokenUsage } from "../types/chat";
import type { SearchResult } from "../types/context";

interface ChatPanelProps {
  sessions: ChatSession[];
  activeSession: ChatSession | null;
  isStreaming: boolean;
  hasApiKey: boolean;
  providerLabel: string;
  providerSettings: ProviderSettings;
  providerOptions: ProviderId[];
  providerLabels: Record<ProviderId, string>;
  modelOptions: string[];
  assistantActivity: string | null;
  projectRoot: string | null;
  selectedFilePath: string | null;
  onChangeProvider: (provider: ProviderId) => void;
  onChangeModel: (model: string) => void;
  onSelectSession: (sessionId: string) => void;
  onNewSession: () => void;
  onDeleteSession: (sessionId: string) => void;
  onRenameSession: (sessionId: string, title: string) => void;
  onAttachSelectedFile: () => void;
  onAttachFile: (path: string) => void;
  onRemoveAttachment: (path: string) => void;
  onSearchFiles: (query: string) => Promise<SearchResult[]>;
  onRunAction: (messageId: string, actionId: string) => void;
  onDismissAction: (messageId: string, actionId: string) => void;
  onSendMessage: (prompt: string) => void;
  onOpenSettings: () => void;
}

function formatTokenCount(value: number | null | undefined): string {
  return typeof value === "number" ? value.toLocaleString() : "n/a";
}

function UsageLine({ usage }: { usage?: TokenUsage }) {
  if (!usage) {
    return null;
  }

  return (
    <div className="usage-line">
      <span>Input {formatTokenCount(usage.inputTokens)}</span>
      <span>Output {formatTokenCount(usage.outputTokens)}</span>
      <span>Total {formatTokenCount(usage.totalTokens)}</span>
      {usage.latencyMs ? <span>{(usage.latencyMs / 1000).toFixed(1)}s</span> : null}
      {usage.estimated ? <span>estimated</span> : null}
    </div>
  );
}

function ActionIcon({ action }: { action: WorkspaceAction }) {
  if (action.kind === "read_file") {
    return <FileText size={14} />;
  }

  if (action.kind === "write_file") {
    return <Pencil size={14} />;
  }

  if (action.kind === "search_files") {
    return <Search size={14} />;
  }

  return <TerminalSquare size={14} />;
}

function actionDetail(action: WorkspaceAction): string {
  switch (action.kind) {
    case "read_file":
      return action.path;
    case "write_file":
      return `${action.path} (${action.contents.length.toLocaleString()} chars)`;
    case "search_files":
      return `${action.query} (${action.maxResults} max)`;
    case "run_command":
      return action.command;
  }
}

function WorkspaceActionCard({
  action,
  messageId,
  onRunAction,
  onDismissAction
}: {
  action: WorkspaceAction;
  messageId: string;
  onRunAction: (messageId: string, actionId: string) => void;
  onDismissAction: (messageId: string, actionId: string) => void;
}) {
  return (
    <div className={`workspace-action-card ${action.status}`}>
      <div className="workspace-action-head">
        <div className="workspace-action-kind">
          <ActionIcon action={action} />
          <span>{action.kind.replace("_", " ")}</span>
        </div>
        <span className="workspace-action-status">{action.status}</span>
      </div>
      <div className="workspace-action-title" title={actionDetail(action)}>
        {action.title}
      </div>
      {action.kind === "write_file" ? (
        <pre className="workspace-action-preview">{action.contents.slice(0, 800)}</pre>
      ) : null}
      {action.result ? <pre className="workspace-action-result">{action.result}</pre> : null}
      {action.error ? <pre className="workspace-action-error">{action.error}</pre> : null}
      {action.status === "pending" ? (
        <div className="workspace-action-controls">
          <button className="action-approve" type="button" onClick={() => onRunAction(messageId, action.id)}>
            <Play size={13} />
            <span>Approve</span>
          </button>
          <button className="action-dismiss" type="button" onClick={() => onDismissAction(messageId, action.id)}>
            <X size={13} />
            <span>Dismiss</span>
          </button>
        </div>
      ) : null}
      {action.status === "running" ? (
        <div className="workspace-action-running">
          <Loader2 className="spin" size={13} />
          <span>Running</span>
        </div>
      ) : null}
    </div>
  );
}

export function ChatPanel({
  sessions,
  activeSession,
  isStreaming,
  hasApiKey,
  providerLabel,
  providerSettings,
  providerOptions,
  providerLabels,
  modelOptions,
  assistantActivity,
  projectRoot,
  selectedFilePath,
  onChangeProvider,
  onChangeModel,
  onSelectSession,
  onNewSession,
  onDeleteSession,
  onRenameSession,
  onAttachSelectedFile,
  onAttachFile,
  onRemoveAttachment,
  onSearchFiles,
  onRunAction,
  onDismissAction,
  onSendMessage,
  onOpenSettings
}: ChatPanelProps) {
  const [prompt, setPrompt] = useState("");
  const [isRenaming, setIsRenaming] = useState(false);
  const [draftTitle, setDraftTitle] = useState(activeSession?.title ?? "");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const availableModelOptions = modelOptions.includes(providerSettings.model)
    ? modelOptions
    : [providerSettings.model, ...modelOptions].filter(Boolean);

  useEffect(() => {
    setDraftTitle(activeSession?.title ?? "");
    setIsRenaming(false);
  }, [activeSession?.id, activeSession?.title]);

  useEffect(() => {
    setSearchQuery("");
    setSearchResults([]);
    setSearchError(null);
  }, [projectRoot]);

  const submitPrompt = () => {
    const trimmed = prompt.trim();
    if (!trimmed || isStreaming || !hasApiKey) {
      return;
    }

    onSendMessage(trimmed);
    setPrompt("");
  };

  const saveTitle = () => {
    if (!activeSession) {
      return;
    }

    onRenameSession(activeSession.id, draftTitle.trim() || "New session");
    setIsRenaming(false);
  };

  const runSearch = async () => {
    const query = searchQuery.trim();
    if (!query || !projectRoot) {
      setSearchResults([]);
      return;
    }

    setSearching(true);
    setSearchError(null);
    try {
      setSearchResults(await onSearchFiles(query));
    } catch (error) {
      setSearchError(error instanceof Error ? error.message : String(error));
    } finally {
      setSearching(false);
    }
  };

  return (
    <section className="assistant-panel" aria-label="Chat panel">
      <header className="panel-header compact">
        {isRenaming ? (
          <div className="rename-row">
            <input
              aria-label="Session title"
              value={draftTitle}
              onChange={(event) => setDraftTitle(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  saveTitle();
                }
                if (event.key === "Escape") {
                  setIsRenaming(false);
                }
              }}
            />
            <button className="icon-button" type="button" onClick={saveTitle} title="Save title">
              <Check size={15} />
            </button>
            <button className="icon-button" type="button" onClick={() => setIsRenaming(false)} title="Cancel">
              <X size={15} />
            </button>
          </div>
        ) : (
          <>
            <div>
              <div className="panel-title">{activeSession?.title ?? "Chat"}</div>
              <div className="panel-subtitle">
                {activeSession ? `${activeSession.provider} / ${activeSession.model}` : "No session"}
              </div>
            </div>
            <div className="chat-header-actions">
              <button className="icon-button" type="button" onClick={onNewSession} title="New session">
                <MessageSquarePlus size={15} />
              </button>
              <button
                className="icon-button"
                type="button"
                onClick={() => setIsRenaming(true)}
                title="Rename session"
                disabled={!activeSession}
              >
                <Edit3 size={15} />
              </button>
              <button
                className="icon-button"
                type="button"
                onClick={() => activeSession && onDeleteSession(activeSession.id)}
                title="Delete session"
                disabled={!activeSession}
              >
                <Trash2 size={15} />
              </button>
            </div>
          </>
        )}
      </header>

      <div className="session-strip">
        <select
          aria-label="Chat sessions"
          value={activeSession?.id ?? ""}
          onChange={(event) => onSelectSession(event.target.value)}
        >
          {sessions.map((session) => (
            <option key={session.id} value={session.id}>
              {session.title}
            </option>
          ))}
        </select>
        <button
          className="icon-button"
          type="button"
          title="Attach selected editor file"
          disabled={!selectedFilePath}
          onClick={onAttachSelectedFile}
        >
          <Paperclip size={15} />
        </button>
      </div>

      <div className="model-strip">
        <div className="model-strip-icon" title="Provider and model">
          <SlidersHorizontal size={14} />
        </div>
        <select
          aria-label="Provider"
          value={providerSettings.provider}
          disabled={isStreaming}
          onChange={(event) => onChangeProvider(event.target.value as ProviderId)}
        >
          {providerOptions.map((providerId) => (
            <option value={providerId} key={providerId}>
              {providerLabels[providerId]}
            </option>
          ))}
        </select>
        <select
          aria-label="Model"
          value={providerSettings.model}
          disabled={isStreaming}
          onChange={(event) => onChangeModel(event.target.value)}
        >
          {availableModelOptions.map((modelId) => (
            <option value={modelId} key={modelId}>
              {modelId}
            </option>
          ))}
        </select>
      </div>

      <div className="context-panel">
        <div className="attachment-list">
          {activeSession?.attachedFiles.length ? (
            activeSession.attachedFiles.map((file) => (
              <div className="attachment-chip" key={file.path} title={file.path}>
                <span>{file.name}</span>
                <button type="button" onClick={() => onRemoveAttachment(file.path)} title="Remove attachment">
                  <X size={12} />
                </button>
              </div>
            ))
          ) : (
            <div className="context-empty">No files attached</div>
          )}
        </div>
        <div className="file-search-row">
          <Search size={14} />
          <input
            aria-label="Search workspace files"
            value={searchQuery}
            disabled={!projectRoot}
            placeholder={projectRoot ? "Search files" : "Open a project first"}
            onChange={(event) => setSearchQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                void runSearch();
              }
            }}
          />
          <button
            className="icon-button"
            type="button"
            onClick={() => void runSearch()}
            disabled={!searchQuery.trim() || !projectRoot}
            title="Search files"
          >
            {searching ? <Loader2 className="spin" size={14} /> : <Search size={14} />}
          </button>
        </div>
        {searchError ? <div className="context-error">{searchError}</div> : null}
        {searchResults.length ? (
          <div className="search-result-list">
            {searchResults.slice(0, 6).map((result) => (
              <button
                className="search-result-row"
                type="button"
                key={`${result.path}:${result.lineNumber ?? 0}`}
                onClick={() => onAttachFile(result.path)}
                title="Attach file"
              >
                <span className="search-result-main" title={result.path}>
                  {result.path}
                </span>
                <span className="search-result-preview">
                  {result.lineNumber ? `L${result.lineNumber}: ` : ""}
                  {result.preview}
                </span>
                <span className="search-result-add">
                  <Plus size={13} />
                </span>
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div className="message-list">
        {isStreaming ? (
          <div className="thinking-strip" aria-live="polite">
            <Loader2 className="spin" size={14} />
            <span>{assistantActivity ?? "Thinking"}</span>
          </div>
        ) : null}
        {!activeSession || activeSession.messages.length === 0 ? (
          <div className="chat-placeholder">
            <Bot size={22} />
            <span>No messages yet.</span>
          </div>
        ) : (
          activeSession.messages.map((message) => (
            <article className={`chat-message ${message.role}`} key={message.id}>
              <div className="message-meta">
                <span>{message.role === "user" ? "You" : "Mano"}</span>
                {message.status === "streaming" ? <Loader2 className="spin" size={13} /> : null}
              </div>
              <div className="message-content">
                {message.status === "streaming" && !message.content
                  ? assistantActivity ?? "Thinking..."
                  : message.content || "..."}
              </div>
              {message.actions?.length ? (
                <div className="workspace-action-list">
                  {message.actions.map((action) => (
                    <WorkspaceActionCard
                      action={action}
                      key={action.id}
                      messageId={message.id}
                      onRunAction={onRunAction}
                      onDismissAction={onDismissAction}
                    />
                  ))}
                </div>
              ) : null}
              <UsageLine usage={message.usage} />
            </article>
          ))
        )}
      </div>

      <div className="chat-input-shell">
        {!hasApiKey ? (
          <button className="key-warning" type="button" onClick={onOpenSettings}>
            Add {providerLabel} API key
          </button>
        ) : null}
        <textarea
          aria-label="Chat input"
          value={prompt}
          disabled={isStreaming || !hasApiKey}
          placeholder={hasApiKey ? "Ask Mano..." : `${providerLabel} key required`}
          onChange={(event) => setPrompt(event.target.value)}
          onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
              submitPrompt();
            }
          }}
        />
        <button
          className="send-button"
          type="button"
          onClick={submitPrompt}
          disabled={!prompt.trim() || isStreaming || !hasApiKey}
        >
          {isStreaming ? <Loader2 className="spin" size={15} /> : <Send size={15} />}
          <span>{isStreaming ? "Streaming" : "Send"}</span>
        </button>
      </div>
    </section>
  );
}
