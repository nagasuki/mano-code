import { FolderOpen, RefreshCw } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ChatPanel } from "./components/ChatPanel";
import { EditorPanel } from "./components/EditorPanel";
import { ProjectExplorer } from "./components/ProjectExplorer";
import { SettingsPage } from "./components/SettingsPage";
import { Sidebar, type AppView } from "./components/Sidebar";
import { TerminalPanel } from "./components/TerminalPanel";
import { providers } from "./providers/aiProvider";
import { deleteApiKey, hasApiKey, setApiKey } from "./tauri/providerApi";
import {
  buildWorkspaceContext,
  openProjectFolder,
  readTextFile,
  runTerminalCommand,
  searchWorkspaceFiles,
  writeTextFile,
  writeWorkspaceFile
} from "./tauri/workspaceApi";
import type { CommandRunResult, TerminalEntry, WorkspaceAction } from "./types/actions";
import type {
  ChatMessage,
  ChatSession,
  ProviderChatMessage,
  ProviderId,
  ProviderSettings,
  TokenUsage
} from "./types/chat";
import type { FileAttachment, SearchResult, WorkspaceContext } from "./types/context";
import type { FileEntry, OpenFile, RecentProject } from "./types/workspace";
import {
  parseWorkspaceActions,
  stripWorkspaceActionBlocks
} from "./utils/actionParser";
import {
  createChatSession,
  deleteChatSession,
  loadChatSessions,
  saveChatSession,
  titleFromPrompt
} from "./utils/chatSessions";
import { createId } from "./utils/id";
import { detectLanguage } from "./utils/language";
import {
  DEFAULT_MODEL_BY_PROVIDER,
  MODEL_OPTIONS_BY_PROVIDER,
  PROVIDER_IDS,
  PROVIDER_LABELS,
  baseUrlForProvider,
  loadEndpointSettings,
  loadProviderSettings,
  providerRequiresApiKey,
  providerSupportsApiKey,
  saveEndpointSettings,
  saveProviderSettings
} from "./utils/providerSettings";
import {
  loadRecentProjects,
  rememberRecentProject,
  removeRecentProject
} from "./utils/recentProjects";

function blankApiKeyStatus(): Record<ProviderId, boolean> {
  return PROVIDER_IDS.reduce(
    (status, provider) => ({
      ...status,
      [provider]: false
    }),
    {} as Record<ProviderId, boolean>
  );
}

function nameFromPath(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "");
  const pieces = trimmed.split(/[\\/]/);
  return pieces[pieces.length - 1] || trimmed;
}

function createAttachment(path: string): FileAttachment {
  return {
    path,
    name: nameFromPath(path),
    addedAt: new Date().toISOString()
  };
}

function truncateToolText(value: string, limit = 12_000): string {
  return value.length > limit ? `${value.slice(0, limit)}\n[truncated]` : value;
}

function formatSearchResultList(results: SearchResult[]): string {
  if (results.length === 0) {
    return "No files found.";
  }

  return results
    .map((result) => {
      const line = result.lineNumber ? `:${result.lineNumber}` : "";
      return `${result.path}${line} - ${result.preview}`;
    })
    .join("\n");
}

function formatCommandResult(result: CommandRunResult): string {
  const parts = [`$ ${result.command}`, `exit ${result.exitCode ?? "unknown"}`];
  if (result.stdout.trim()) {
    parts.push(`stdout:\n${result.stdout.trimEnd()}`);
  }
  if (result.stderr.trim()) {
    parts.push(`stderr:\n${result.stderr.trimEnd()}`);
  }
  return parts.join("\n\n");
}

function formatActionForTranscript(action: WorkspaceAction): string | null {
  if (action.status === "dismissed") {
    return `${action.kind}: dismissed by user (${action.title})`;
  }

  if (action.status === "error") {
    return `${action.kind}: failed (${action.title})\n${action.error ?? ""}`.trim();
  }

  if (action.status !== "complete") {
    return null;
  }

  return `${action.kind}: ${action.title}\n${action.result ?? ""}`.trim();
}

function contentWithToolResults(message: ChatMessage): string {
  const actionResults = message.actions
    ?.map(formatActionForTranscript)
    .filter((result): result is string => Boolean(result));

  if (!actionResults?.length) {
    return message.content;
  }

  return `${message.content}\n\n<tool_results>\n${actionResults.join("\n\n---\n\n")}\n</tool_results>`;
}

function estimateTokenCount(value: string): number {
  const trimmed = value.trim();
  if (!trimmed) {
    return 0;
  }

  return Math.max(1, Math.ceil(trimmed.length / 4));
}

function estimateInputTokens(instructions: string, messages: ProviderChatMessage[]): number {
  return estimateTokenCount(
    [
      instructions,
      ...messages.map((message) => `${message.role}: ${message.content}`)
    ].join("\n\n")
  );
}

function usageWithFallback(
  usage: TokenUsage,
  instructions: string,
  messages: ProviderChatMessage[],
  output: string
): TokenUsage {
  const inputTokens = usage.inputTokens ?? estimateInputTokens(instructions, messages);
  const outputTokens = usage.outputTokens ?? estimateTokenCount(output);
  const totalTokens = usage.totalTokens ?? inputTokens + outputTokens;

  return {
    inputTokens,
    outputTokens,
    totalTokens,
    latencyMs: usage.latencyMs,
    estimated:
      Boolean(usage.estimated) ||
      usage.inputTokens == null ||
      usage.outputTokens == null ||
      usage.totalTokens == null
  };
}

export default function App() {
  const [currentView, setCurrentView] = useState<AppView>("workspace");
  const [projectRoot, setProjectRoot] = useState<string | null>(null);
  const [recentProjects, setRecentProjects] = useState<RecentProject[]>([]);
  const [openFile, setOpenFile] = useState<OpenFile | null>(null);
  const [statusMessage, setStatusMessage] = useState("Ready");
  const [saving, setSaving] = useState(false);
  const [providerSettings, setProviderSettings] = useState<ProviderSettings>(() => loadProviderSettings());
  const [endpointSettings, setEndpointSettings] = useState(() => loadEndpointSettings());
  const [apiKeyStatus, setApiKeyStatus] = useState<Record<ProviderId, boolean>>(() => blankApiKeyStatus());
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [assistantActivity, setAssistantActivity] = useState<string | null>(null);
  const [terminalEntries, setTerminalEntries] = useState<TerminalEntry[]>([]);
  const [isTerminalRunning, setIsTerminalRunning] = useState(false);

  useEffect(() => {
    setRecentProjects(loadRecentProjects());
  }, []);

  useEffect(() => {
    void refreshApiKeyStatus();
  }, []);

  useEffect(() => {
    const loaded = loadChatSessions(projectRoot, providerSettings);
    setSessions(loaded);
    setActiveSessionId(loaded[0]?.id ?? null);
  }, [projectRoot, providerSettings]);

  const projectName = useMemo(() => (projectRoot ? nameFromPath(projectRoot) : "No project"), [projectRoot]);
  const activeSession = sessions.find((session) => session.id === activeSessionId) ?? sessions[0] ?? null;

  const refreshApiKeyStatus = async () => {
    const entries = await Promise.all(
      PROVIDER_IDS.map(async (provider) => {
        if (!providerSupportsApiKey(provider)) {
          return [provider, false] as const;
        }

        return [provider, await hasApiKey(provider).catch(() => false)] as const;
      })
    );
    setApiKeyStatus(Object.fromEntries(entries) as Record<ProviderId, boolean>);
  };

  const activateProject = (path: string) => {
    setProjectRoot(path);
    setRecentProjects(rememberRecentProject(path));
    setOpenFile(null);
    setCurrentView("workspace");
    setStatusMessage(`Opened ${nameFromPath(path)}`);
  };

  const handleOpenFolder = async () => {
    try {
      const selected = await openProjectFolder();
      if (selected) {
        activateProject(selected);
      }
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const handleOpenRecentProject = (path: string) => {
    activateProject(path);
  };

  const handleRemoveRecentProject = (path: string) => {
    setRecentProjects(removeRecentProject(path));
    if (projectRoot === path) {
      setProjectRoot(null);
      setOpenFile(null);
    }
  };

  const replaceSession = (updatedSession: ChatSession) => {
    saveChatSession(updatedSession);
    setSessions((current) => {
      const next = [updatedSession, ...current.filter((session) => session.id !== updatedSession.id)];
      return next.sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt));
    });
  };

  const updateSession = (sessionId: string, updater: (session: ChatSession) => ChatSession) => {
    setSessions((current) => {
      const next = current.map((session) => {
        if (session.id !== sessionId) {
          return session;
        }

        const updated = updater(session);
        saveChatSession(updated);
        return updated;
      });

      return next.sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt));
    });
  };

  const handleSaveProviderSettings = (settings: ProviderSettings) => {
    const saved = saveProviderSettings(settings);
    setProviderSettings(saved);
    setStatusMessage(`Provider saved: ${PROVIDER_LABELS[saved.provider]} / ${saved.model}`);
  };

  const handleChatProviderChange = (provider: ProviderId) => {
    handleSaveProviderSettings({
      provider,
      model: DEFAULT_MODEL_BY_PROVIDER[provider]
    });
  };

  const handleChatModelChange = (model: string) => {
    handleSaveProviderSettings({
      provider: providerSettings.provider,
      model
    });
  };

  const handleSaveEndpointSettings = (settings: typeof endpointSettings) => {
    const saved = saveEndpointSettings(settings);
    setEndpointSettings(saved);
    setStatusMessage("Provider endpoints saved");
  };

  const handleSaveApiKey = async (provider: ProviderId, apiKey: string) => {
    await setApiKey(provider, apiKey);
    await refreshApiKeyStatus();
    setStatusMessage(`${PROVIDER_LABELS[provider]} key saved`);
  };

  const handleDeleteApiKey = async (provider: ProviderId) => {
    await deleteApiKey(provider);
    await refreshApiKeyStatus();
    setStatusMessage(`${PROVIDER_LABELS[provider]} key removed`);
  };

  const handleNewSession = () => {
    const session = createChatSession(projectRoot, providerSettings);
    replaceSession(session);
    setActiveSessionId(session.id);
  };

  const handleDeleteSession = (sessionId: string) => {
    deleteChatSession(sessionId);
    const next = sessions.filter((session) => session.id !== sessionId);
    if (next.length === 0) {
      const replacement = createChatSession(projectRoot, providerSettings);
      saveChatSession(replacement);
      setSessions([replacement]);
      setActiveSessionId(replacement.id);
      return;
    }

    setSessions(next);
    setActiveSessionId(next[0].id);
  };

  const handleRenameSession = (sessionId: string, title: string) => {
    updateSession(sessionId, (session) => ({
      ...session,
      title,
      updatedAt: new Date().toISOString()
    }));
  };

  const buildInstructions = (workspaceContext: WorkspaceContext | null): string => {
    const lines = [
      "You are Mano Code, a local-first AI coding assistant.",
      "Help with software engineering tasks inside the user's local workspace.",
      "You can propose local actions, but they are never executed until the user approves them in Mano Code.",
      "Keep code suggestions concrete and scoped to the current project.",
      "Use the workspace context below as read-only reference. Some content may be truncated.",
      "",
      "When you need more context or want to make a local change, emit a fenced mano-action JSON block.",
      "Supported action shapes:",
      "{\"type\":\"read_file\",\"path\":\"src/App.tsx\"}",
      "{\"type\":\"search_files\",\"query\":\"handleSendMessage\",\"maxResults\":20}",
      "{\"type\":\"write_file\",\"path\":\"src/example.ts\",\"contents\":\"complete replacement file contents\"}",
      "{\"type\":\"run_command\",\"command\":\"npm.cmd run typecheck\"}",
      "Use relative workspace paths only. For write_file, include complete file contents, not a patch.",
      "For run_command, prefer short-lived, non-interactive commands. Do not claim an action has run until tool results are present."
    ];

    if (projectRoot) {
      lines.push(`Workspace: ${projectRoot}`);
    }

    if (openFile) {
      lines.push(`Selected editor file: ${openFile.path}`);
    }

    if (workspaceContext?.rules) {
      lines.push("", "<workspace_rules>", workspaceContext.rules.trim(), "</workspace_rules>");
    }

    if (workspaceContext?.structure.length) {
      lines.push(
        "",
        "<workspace_structure>",
        workspaceContext.structure
          .slice(0, 160)
          .map((path) => `- ${path}`)
          .join("\n"),
        "</workspace_structure>"
      );
    }

    if (workspaceContext?.files.length) {
      lines.push("", "<attached_files>");
      workspaceContext.files.forEach((file) => {
        lines.push(
          `--- ${file.path}${file.truncated ? " (truncated)" : ""} ---`,
          file.content.trimEnd()
        );
      });
      lines.push("</attached_files>");
    }

    if (workspaceContext?.warnings.length) {
      lines.push("", "<context_warnings>", workspaceContext.warnings.join("\n"), "</context_warnings>");
    }

    return lines.join("\n");
  };

  const handleAttachFile = (path: string) => {
    if (!activeSession) {
      return;
    }

    updateSession(activeSession.id, (session) => {
      if (session.attachedFiles.some((file) => file.path === path)) {
        return session;
      }

      return {
        ...session,
        attachedFiles: [...session.attachedFiles, createAttachment(path)],
        updatedAt: new Date().toISOString()
      };
    });
    setStatusMessage(`Attached ${nameFromPath(path)}`);
  };

  const handleAttachSelectedFile = () => {
    if (openFile) {
      handleAttachFile(openFile.path);
    }
  };

  const handleRemoveAttachment = (path: string) => {
    if (!activeSession) {
      return;
    }

    updateSession(activeSession.id, (session) => ({
      ...session,
      attachedFiles: session.attachedFiles.filter((file) => file.path !== path),
      updatedAt: new Date().toISOString()
    }));
    setStatusMessage(`Detached ${nameFromPath(path)}`);
  };

  const handleSearchFiles = async (query: string): Promise<SearchResult[]> => {
    if (!projectRoot) {
      return [];
    }

    setStatusMessage(`Searching for ${query}`);
    const results = await searchWorkspaceFiles(projectRoot, query, 40);
    setStatusMessage(`${results.length} search result${results.length === 1 ? "" : "s"}`);
    return results;
  };

  const updateMessageAction = (
    messageId: string,
    actionId: string,
    updater: (action: WorkspaceAction) => WorkspaceAction
  ) => {
    if (!activeSession) {
      return;
    }

    updateSession(activeSession.id, (session) => ({
      ...session,
      messages: session.messages.map((message) =>
        message.id === messageId
          ? {
              ...message,
              actions: message.actions?.map((action) => (action.id === actionId ? updater(action) : action)) ?? []
            }
          : message
      ),
      updatedAt: new Date().toISOString()
    }));
  };

  const runCommandAndRecord = async (command: string): Promise<CommandRunResult> => {
    if (!projectRoot) {
      throw new Error("Open a project before running commands.");
    }

    if (isTerminalRunning) {
      throw new Error("Another terminal command is already running.");
    }

    const entryId = createId("term");
    const createdAt = new Date().toISOString();
    setIsTerminalRunning(true);
    setTerminalEntries((entries) => [
      {
        id: entryId,
        command,
        createdAt,
        status: "running"
      },
      ...entries
    ]);

    try {
      const result = await runTerminalCommand(projectRoot, command);
      setTerminalEntries((entries) =>
        entries.map((entry) =>
          entry.id === entryId
            ? {
                ...entry,
                status: "complete",
                exitCode: result.exitCode,
                stdout: result.stdout,
                stderr: result.stderr
              }
            : entry
        )
      );
      return result;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      setTerminalEntries((entries) =>
        entries.map((entry) =>
          entry.id === entryId
            ? {
                ...entry,
                status: "error",
                error: errorMessage
              }
            : entry
        )
      );
      throw error;
    } finally {
      setIsTerminalRunning(false);
    }
  };

  const handleRunTerminalCommand = async (command: string) => {
    try {
      setStatusMessage(`Running ${command}`);
      const result = await runCommandAndRecord(command);
      setStatusMessage(`Command finished with exit ${result.exitCode ?? "unknown"}`);
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const handleDismissAction = (messageId: string, actionId: string) => {
    updateMessageAction(messageId, actionId, (action) => ({
      ...action,
      status: "dismissed",
      result: "Dismissed by user."
    }));
  };

  const handleRunAction = async (messageId: string, actionId: string) => {
    if (!projectRoot || !activeSession) {
      setStatusMessage("Open a project before running actions");
      return;
    }

    const action = activeSession.messages
      .find((message) => message.id === messageId)
      ?.actions?.find((item) => item.id === actionId);

    if (!action || action.status !== "pending") {
      return;
    }

    updateMessageAction(messageId, actionId, (item) => ({
      ...item,
      status: "running",
      error: undefined
    }));

    try {
      let result = "";

      if (action.kind === "read_file") {
        setStatusMessage(`Reading ${action.path}`);
        result = truncateToolText(await readTextFile(projectRoot, action.path));
      } else if (action.kind === "write_file") {
        setStatusMessage(`Writing ${action.path}`);
        await writeWorkspaceFile(projectRoot, action.path, action.contents, true);
        result = `Wrote ${action.path} (${action.contents.length.toLocaleString()} chars).`;
        setOpenFile((current) =>
          current?.path === action.path
            ? {
                ...current,
                content: action.contents,
                savedContent: action.contents,
                dirty: false
              }
            : current
        );
      } else if (action.kind === "search_files") {
        setStatusMessage(`Searching for ${action.query}`);
        result = formatSearchResultList(await searchWorkspaceFiles(projectRoot, action.query, action.maxResults));
      } else {
        setStatusMessage(`Running ${action.command}`);
        result = formatCommandResult(await runCommandAndRecord(action.command));
      }

      updateMessageAction(messageId, actionId, (item) => ({
        ...item,
        status: "complete",
        result
      }));
      setStatusMessage("Action complete");
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      updateMessageAction(messageId, actionId, (item) => ({
        ...item,
        status: "error",
        error: errorMessage
      }));
      setStatusMessage(errorMessage);
    }
  };

  const handleSendMessage = async (prompt: string) => {
    const baseSession = activeSession ?? createChatSession(projectRoot, providerSettings);
    const now = new Date().toISOString();
    const userMessage: ChatMessage = {
      id: createId("msg"),
      role: "user",
      content: prompt,
      createdAt: now,
      status: "complete"
    };
    const assistantMessage: ChatMessage = {
      id: createId("msg"),
      role: "assistant",
      content: "",
      createdAt: now,
      status: "streaming"
    };
    const nextTitle = baseSession.messages.length === 0 ? titleFromPrompt(prompt) : baseSession.title;
    const sessionWithMessages: ChatSession = {
      ...baseSession,
      title: nextTitle,
      provider: providerSettings.provider,
      model: providerSettings.model,
      messages: [...baseSession.messages, userMessage, assistantMessage],
      updatedAt: now
    };

    setActiveSessionId(sessionWithMessages.id);
    replaceSession(sessionWithMessages);
    setIsStreaming(true);
    setAssistantActivity("Building workspace context");
    setStatusMessage("Building workspace context");

    let streamedContent = "";
    let receivedFirstDelta = false;
    const providerMessages: ProviderChatMessage[] = [...baseSession.messages, userMessage]
      .filter((message) => message.status !== "error")
      .map((message) => ({
        role: message.role,
        content: contentWithToolResults(message)
      }));

    try {
      let workspaceContext: WorkspaceContext | null = null;
      if (projectRoot) {
        try {
          workspaceContext = await buildWorkspaceContext(
            projectRoot,
            sessionWithMessages.attachedFiles.map((file) => file.path),
            openFile?.path ?? null
          );
        } catch (error) {
          workspaceContext = {
            rules: null,
            structure: [],
            files: [],
            warnings: [error instanceof Error ? error.message : String(error)]
          };
        }
      }

      const instructions = buildInstructions(workspaceContext);
      setAssistantActivity(`Thinking with ${PROVIDER_LABELS[providerSettings.provider]} / ${providerSettings.model}`);
      setStatusMessage(`Streaming ${PROVIDER_LABELS[providerSettings.provider]} response`);
      const provider = providers[providerSettings.provider];
      const result = await provider.streamMessage({
        requestId: assistantMessage.id,
        model: providerSettings.model,
        instructions,
        baseUrl: baseUrlForProvider(providerSettings.provider, endpointSettings),
        messages: providerMessages,
        onDelta: (delta) => {
          if (!receivedFirstDelta) {
            receivedFirstDelta = true;
            setAssistantActivity("Streaming response");
          }
          streamedContent += delta;
          updateSession(sessionWithMessages.id, (session) => ({
            ...session,
            messages: session.messages.map((message) =>
              message.id === assistantMessage.id
                ? {
                    ...message,
                    content: streamedContent
                  }
                : message
            ),
            updatedAt: new Date().toISOString()
          }));
        }
      });

      const rawAssistantContent = result.content || streamedContent;
      const proposedActions = parseWorkspaceActions(rawAssistantContent);
      const displayedAssistantContent =
        stripWorkspaceActionBlocks(rawAssistantContent) ||
        (proposedActions.length ? "I prepared local actions for review." : rawAssistantContent);
      const usage = usageWithFallback(result.usage, instructions, providerMessages, rawAssistantContent);

      updateSession(sessionWithMessages.id, (session) => ({
        ...session,
        messages: session.messages.map((message) =>
          message.id === assistantMessage.id
            ? {
                ...message,
                content: displayedAssistantContent,
                status: "complete",
                actions: proposedActions,
                usage
              }
            : message
        ),
        updatedAt: new Date().toISOString()
      }));
      setStatusMessage("Response complete");
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      updateSession(sessionWithMessages.id, (session) => ({
        ...session,
        messages: session.messages.map((message) =>
          message.id === assistantMessage.id
            ? {
                ...message,
                content: errorMessage,
                status: "error"
              }
            : message
        ),
        updatedAt: new Date().toISOString()
      }));
      setStatusMessage(errorMessage);
    } finally {
      setIsStreaming(false);
      setAssistantActivity(null);
    }
  };

  const handleOpenFile = async (entry: FileEntry) => {
    if (!projectRoot || entry.isDirectory) {
      return;
    }

    try {
      setStatusMessage(`Opening ${entry.path}`);
      const content = await readTextFile(projectRoot, entry.path);
      setOpenFile({
        path: entry.path,
        name: entry.name,
        language: detectLanguage(entry.path),
        content,
        savedContent: content,
        dirty: false
      });
      setStatusMessage(`Opened ${entry.name}`);
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const handleEditorChange = (contents: string) => {
    setOpenFile((current) => {
      if (!current) {
        return current;
      }

      return {
        ...current,
        content: contents,
        dirty: contents !== current.savedContent
      };
    });
  };

  const handleSave = async () => {
    if (!projectRoot || !openFile || !openFile.dirty) {
      return;
    }

    setSaving(true);
    try {
      await writeTextFile(projectRoot, openFile.path, openFile.content);
      setOpenFile((current) =>
        current
          ? {
              ...current,
              savedContent: current.content,
              dirty: false
            }
          : current
      );
      setStatusMessage(`Saved ${openFile.name}`);
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  const renderChatPanel = () => (
    <ChatPanel
      sessions={sessions}
      activeSession={activeSession}
      isStreaming={isStreaming}
      hasApiKey={!providerRequiresApiKey(providerSettings.provider) || apiKeyStatus[providerSettings.provider]}
      providerLabel={providers[providerSettings.provider].label}
      providerSettings={providerSettings}
      providerOptions={PROVIDER_IDS}
      providerLabels={PROVIDER_LABELS}
      modelOptions={MODEL_OPTIONS_BY_PROVIDER[providerSettings.provider]}
      assistantActivity={assistantActivity}
      onChangeProvider={handleChatProviderChange}
      onChangeModel={handleChatModelChange}
      onSelectSession={setActiveSessionId}
      onNewSession={handleNewSession}
      onDeleteSession={handleDeleteSession}
      onRenameSession={handleRenameSession}
      onAttachSelectedFile={handleAttachSelectedFile}
      onAttachFile={handleAttachFile}
      onRemoveAttachment={handleRemoveAttachment}
      onSearchFiles={handleSearchFiles}
      onRunAction={(messageId, actionId) => void handleRunAction(messageId, actionId)}
      onDismissAction={handleDismissAction}
      onSendMessage={(prompt) => void handleSendMessage(prompt)}
      onOpenSettings={() => setCurrentView("settings")}
      projectRoot={projectRoot}
      selectedFilePath={openFile?.path ?? null}
    />
  );

  const renderTerminalPanel = () => (
    <TerminalPanel
      projectRoot={projectRoot}
      entries={terminalEntries}
      isRunning={isTerminalRunning}
      onRunCommand={(command) => void handleRunTerminalCommand(command)}
    />
  );

  const renderMainView = () => {
    if (currentView === "settings") {
      return (
        <SettingsPage
          providerSettings={providerSettings}
          endpointSettings={endpointSettings}
          apiKeyStatus={apiKeyStatus}
          onSaveProviderSettings={handleSaveProviderSettings}
          onSaveEndpointSettings={handleSaveEndpointSettings}
          onSaveApiKey={handleSaveApiKey}
          onDeleteApiKey={handleDeleteApiKey}
        />
      );
    }

    if (currentView === "chat") {
      return <div className="tool-page chat-page">{renderChatPanel()}</div>;
    }

    if (currentView === "terminal") {
      return <div className="tool-page terminal-page">{renderTerminalPanel()}</div>;
    }

    return (
      <div className="workspace-grid">
        <ProjectExplorer
          projectRoot={projectRoot}
          selectedPath={openFile?.path ?? null}
          onOpenFile={(entry) => void handleOpenFile(entry)}
        />
        <EditorPanel
          file={openFile}
          onChange={handleEditorChange}
          onSave={() => void handleSave()}
          onClose={() => setOpenFile(null)}
          saving={saving}
        />
        <div className="right-rail">
          {renderChatPanel()}
          {renderTerminalPanel()}
        </div>
      </div>
    );
  };

  return (
    <div className="app-shell">
      <Sidebar
        currentView={currentView}
        projectPath={projectRoot}
        recentProjects={recentProjects}
        onOpenFolder={() => void handleOpenFolder()}
        onOpenRecentProject={handleOpenRecentProject}
        onRemoveRecentProject={handleRemoveRecentProject}
        onChangeView={setCurrentView}
      />

      <main className="main-shell">
        <header className="topbar">
          <div className="project-title-group">
            <div className="project-title">{projectName}</div>
            <div className="project-path">{projectRoot ?? "Open a local project folder"}</div>
          </div>
          <div className="topbar-actions">
            <button className="toolbar-button" type="button" onClick={() => void handleOpenFolder()}>
              <FolderOpen size={15} />
              <span>Open</span>
            </button>
            <button className="toolbar-button muted" type="button" disabled>
              <RefreshCw size={15} />
              <span>Watch</span>
            </button>
          </div>
        </header>

        {renderMainView()}

        <footer className="statusbar">
          <span>{statusMessage}</span>
          <span>{projectRoot ? "Local workspace" : "No workspace"}</span>
        </footer>
      </main>
    </div>
  );
}
