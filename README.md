# Mano Code

Mano Code is a local-first desktop AI coding workspace. The current foundation focuses on opening a local project folder, browsing files safely, editing text files, and chatting with a multi-provider coding assistant using the user's own API keys.

## v0.1 Implemented

- Tauri v2 desktop shell with React, TypeScript, and Vite.
- Main coding workspace layout with sidebar, project explorer, editor, chat panel, terminal panel, status bar, and settings page.
- Folder picker through the Tauri dialog plugin.
- Recent projects stored locally in browser storage.
- Lazy project explorer backed by Rust workspace commands.
- Ignore rules for large or generated folders: `node_modules`, `Library`, `Temp`, `obj`, `bin`, `.git`, `.vs`, `dist`, `target`, `build`, `coverage`, `.next`, and `out`.
- Monaco editor for text files, including save support for user-initiated edits.
- Safe Rust path resolution that blocks absolute paths and `..` traversal.

## v0.2 Implemented

- Provider settings for OpenAI and DeepSeek model selection.
- DeepSeek provider selection with `deepseek-v4-pro` and `deepseek-v4-flash` model support.
- OpenAI Responses API streaming through the Rust backend.
- DeepSeek Chat Completions streaming through the Rust backend.
- API key storage through the OS keychain using the Rust `keyring` crate.
- Persistent chat sessions scoped to the active workspace.
- New, rename, delete, and continue chat sessions.
- Streaming assistant messages with token usage metadata when returned by the provider.
- Provider abstraction in TypeScript so v0.3 providers can share the same chat contract.

## v0.3 Implemented

- Anthropic Messages API streaming.
- Google Gemini OpenAI-compatible Chat Completions streaming.
- OpenRouter OpenAI-compatible Chat Completions streaming.
- Ollama local OpenAI-compatible Chat Completions streaming.
- Custom OpenAI-compatible endpoint support.
- Provider-specific keychain entries for OpenAI, Anthropic, Gemini, OpenRouter, DeepSeek, and custom endpoints.
- Configurable Ollama and custom endpoint base URLs.

## v0.4 Implemented

- Workspace file search from the chat panel.
- Attach the selected editor file to a chat session.
- Attach files from search results and remove attached files from the active session.
- Workspace context builder that includes attached files, the selected editor file, a bounded file map, and context warnings.
- Automatic `.mano/rules.md` inclusion when that file exists in the project root.
- Context safety limits for ignored folders, path traversal, file count, file size, and total context bytes.

## v0.5 Implemented

- Assistant action proposals through `mano-action` JSON blocks.
- Approval cards for local read, search, write, and command actions.
- User approval required before assistant-proposed file writes or terminal commands execute.
- Action results are persisted on chat messages and fed back into later assistant turns.
- `write_workspace_file` backend command for approved create/update file actions.
- `run_terminal_command` backend command for approved short-lived project root commands.
- Terminal panel with command input, running state, stdout/stderr history, and exit codes.
- Full-page Chat and Terminal views, with the combined right rail kept only on the Workspace view.
- Quick provider and ready-model selectors in both the full-page Chat view and Workspace right rail.
- Visible assistant activity status while context is prepared, the provider is thinking, and response text is streaming.
- Per-assistant-message token usage display for input, output, total, latency, and estimated fallback counts when a provider omits usage.
- Basic Windows app icon so Tauri can compile Windows resources.

## Run

Install dependencies:

```bash
npm install
```

On Windows PowerShell, use `npm.cmd` if script execution policy blocks `npm.ps1`:

```powershell
npm.cmd install
npm.cmd run dev
```

Run the desktop app:

```bash
npm run dev
```

Run the web frontend only:

```bash
npm run dev:web
```

Tauri requires Rust and Cargo on `PATH`. If Rust is missing, install it from <https://rustup.rs/>.

## v0.6 Next

- Diff-first file writes instead of complete-file replacements.
- Command cancellation and timeout controls.
- Refresh project explorer after approved writes.
- Richer tool result follow-up prompts.
