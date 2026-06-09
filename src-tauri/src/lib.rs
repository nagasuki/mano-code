use futures_util::StreamExt;
use keyring::Entry;
use serde::Deserialize;
use serde::Serialize;
use serde_json::Value;
use std::{
  collections::VecDeque,
  fs,
  io::Read,
  path::{Component, Path, PathBuf},
  process::Command,
  time::Instant,
  time::UNIX_EPOCH,
};
use tauri::{AppHandle, Emitter};

const MAX_READ_BYTES: u64 = 2 * 1024 * 1024;
const MAX_SEARCH_FILE_BYTES: u64 = 512 * 1024;
const MAX_CONTEXT_FILE_BYTES: u64 = 256 * 1024;
const MAX_COMMAND_OUTPUT_BYTES: usize = 64 * 1024;
const DEFAULT_MAX_CONTEXT_BYTES: usize = 64 * 1024;
const DEFAULT_MAX_CONTEXT_FILES: usize = 8;
const MAX_STRUCTURE_ENTRIES: usize = 240;
const MAX_SEARCH_VISITED_FILES: usize = 8_000;
const IGNORED_DIRECTORIES: &[&str] = &[
  "node_modules",
  "Library",
  "Temp",
  "obj",
  "bin",
  ".git",
  ".vs",
  "dist",
  "target",
  "build",
  "coverage",
  ".next",
  "out",
];
const KEYCHAIN_SERVICE: &str = "dev.mano.code";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FileEntry {
  name: String,
  path: String,
  is_directory: bool,
  size: Option<u64>,
  modified: Option<u64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SearchResult {
  name: String,
  path: String,
  line_number: Option<usize>,
  preview: String,
  score: u32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct WorkspaceContextRequest {
  root: String,
  attached_files: Vec<String>,
  selected_file: Option<String>,
  max_context_bytes: Option<usize>,
  max_files: Option<usize>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct WorkspaceContextFile {
  path: String,
  content: String,
  truncated: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct WorkspaceContext {
  rules: Option<String>,
  structure: Vec<String>,
  files: Vec<WorkspaceContextFile>,
  warnings: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CommandRunResult {
  command: String,
  exit_code: Option<i32>,
  stdout: String,
  stderr: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct OpenAiStreamRequest {
  request_id: String,
  model: String,
  instructions: String,
  messages: Vec<ChatInputMessage>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ChatCompletionProviderRequest {
  provider: String,
  base_url: String,
  request_id: String,
  model: String,
  instructions: String,
  messages: Vec<ChatInputMessage>,
}

#[derive(Deserialize)]
struct ChatInputMessage {
  role: String,
  content: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct StreamDeltaPayload {
  request_id: String,
  delta: String,
}

#[derive(Default)]
struct UsageTotals {
  input_tokens: Option<u64>,
  output_tokens: Option<u64>,
  total_tokens: Option<u64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct OpenAiStreamSummary {
  output_text: String,
  input_tokens: Option<u64>,
  output_tokens: Option<u64>,
  total_tokens: Option<u64>,
  latency_ms: u128,
}

fn is_ignored_directory(name: &str) -> bool {
  IGNORED_DIRECTORIES
    .iter()
    .any(|ignored| name.eq_ignore_ascii_case(ignored))
}

fn is_ignored_component(path: &Path) -> bool {
  path.components().any(|component| match component {
    Component::Normal(part) => is_ignored_directory(&part.to_string_lossy()),
    _ => false,
  })
}

fn canonical_root(root: &str) -> Result<PathBuf, String> {
  let root_path = PathBuf::from(root);
  let canonical = root_path
    .canonicalize()
    .map_err(|error| format!("Unable to open project root: {error}"))?;

  if !canonical.is_dir() {
    return Err("Project root is not a directory.".to_string());
  }

  Ok(canonical)
}

fn validate_relative_path(relative_path: &str) -> Result<(), String> {
  let relative = Path::new(relative_path);
  if relative.is_absolute() {
    return Err("Absolute paths are not allowed inside workspace commands.".to_string());
  }

  for component in relative.components() {
    if matches!(component, Component::ParentDir | Component::RootDir | Component::Prefix(_)) {
      return Err("Path traversal is not allowed inside workspace commands.".to_string());
    }
  }

  Ok(())
}

fn resolve_existing_path(root: &str, relative_path: &str) -> Result<(PathBuf, PathBuf), String> {
  validate_relative_path(relative_path)?;
  let root = canonical_root(root)?;
  let candidate = if relative_path.trim().is_empty() {
    root.clone()
  } else {
    root.join(relative_path)
  };

  let target = candidate
    .canonicalize()
    .map_err(|error| format!("Unable to resolve workspace path: {error}"))?;

  if !target.starts_with(&root) {
    return Err("Resolved path is outside the workspace.".to_string());
  }

  Ok((root, target))
}

fn resolve_optional_workspace_path(root: &Path, relative_path: &str) -> Result<PathBuf, String> {
  validate_relative_path(relative_path)?;
  Ok(if relative_path.trim().is_empty() {
    root.to_path_buf()
  } else {
    root.join(relative_path)
  })
}

fn resolve_write_target(root: &str, relative_path: &str, create_parent_dirs: bool) -> Result<(PathBuf, PathBuf), String> {
  validate_relative_path(relative_path)?;
  if relative_path.trim().is_empty() {
    return Err("A file path is required.".to_string());
  }

  if is_ignored_component(Path::new(relative_path)) {
    return Err("Writes to ignored/generated folders are blocked.".to_string());
  }

  let root = canonical_root(root)?;
  let candidate = root.join(relative_path);

  if let Ok(target) = candidate.canonicalize() {
    if !target.starts_with(&root) {
      return Err("Resolved path is outside the workspace.".to_string());
    }

    let metadata = fs::metadata(&target).map_err(|error| format!("Unable to read file metadata: {error}"))?;
    if !metadata.is_file() {
      return Err("Selected workspace path is not a file.".to_string());
    }

    return Ok((root, target));
  }

  let parent = candidate
    .parent()
    .ok_or_else(|| "Unable to resolve file parent directory.".to_string())?;

  if create_parent_dirs {
    fs::create_dir_all(parent).map_err(|error| format!("Unable to create parent directories: {error}"))?;
  }

  let parent = parent
    .canonicalize()
    .map_err(|error| format!("Unable to resolve file parent directory: {error}"))?;

  if !parent.starts_with(&root) {
    return Err("Resolved path is outside the workspace.".to_string());
  }

  Ok((root, candidate))
}

fn relative_string(root: &Path, path: &Path) -> Result<String, String> {
  let relative = path
    .strip_prefix(root)
    .map_err(|error| format!("Unable to normalize file path: {error}"))?;

  let parts = relative
    .components()
    .filter_map(|component| match component {
      Component::Normal(part) => Some(part.to_string_lossy().to_string()),
      _ => None,
    })
    .collect::<Vec<_>>();

  Ok(parts.join("/"))
}

fn modified_timestamp(metadata: &fs::Metadata) -> Option<u64> {
  metadata
    .modified()
    .ok()
    .and_then(|modified| modified.duration_since(UNIX_EPOCH).ok())
    .map(|duration| duration.as_secs())
}

fn read_utf8_file_limited(path: &Path, max_bytes: u64) -> Result<(String, bool), String> {
  let metadata = fs::metadata(path).map_err(|error| format!("Unable to read file metadata: {error}"))?;
  if !metadata.is_file() {
    return Err("Selected workspace path is not a file.".to_string());
  }

  let file = fs::File::open(path).map_err(|error| format!("Unable to read file: {error}"))?;
  let mut bytes = Vec::new();
  let mut limited_reader = file.take(max_bytes.saturating_add(1));
  limited_reader
    .read_to_end(&mut bytes)
    .map_err(|error| format!("Unable to read file: {error}"))?;

  let truncated = metadata.len() > max_bytes || bytes.len() as u64 > max_bytes;
  if bytes.len() as u64 > max_bytes {
    bytes.truncate(max_bytes as usize);
  }

  if truncated {
    while std::str::from_utf8(&bytes).is_err() {
      if bytes.is_empty() {
        return Err("File is not valid UTF-8 text.".to_string());
      }
      bytes.pop();
    }
  }

  String::from_utf8(bytes)
    .map(|content| (content, truncated))
    .map_err(|_| "File is not valid UTF-8 text.".to_string())
}

fn push_search_result(
  results: &mut Vec<SearchResult>,
  root: &Path,
  path: &Path,
  line_number: Option<usize>,
  preview: String,
  score: u32,
) -> Result<(), String> {
  let name = path
    .file_name()
    .map(|name| name.to_string_lossy().to_string())
    .unwrap_or_else(|| relative_string(root, path).unwrap_or_default());
  results.push(SearchResult {
    name,
    path: relative_string(root, path)?,
    line_number,
    preview,
    score,
  });

  Ok(())
}

fn walk_workspace_files(root: &Path, limit: usize) -> Result<Vec<PathBuf>, String> {
  let mut files = Vec::new();
  let mut queue = VecDeque::from([root.to_path_buf()]);

  while let Some(directory) = queue.pop_front() {
    if files.len() >= limit {
      break;
    }

    let entries = match fs::read_dir(&directory) {
      Ok(entries) => entries,
      Err(_) => continue,
    };

    for entry in entries {
      let Ok(entry) = entry else {
        continue;
      };
      let path = entry.path();
      let Ok(file_type) = entry.file_type() else {
        continue;
      };

      if file_type.is_symlink() {
        continue;
      }

      if file_type.is_dir() {
        let name = entry.file_name().to_string_lossy().to_string();
        if !is_ignored_directory(&name) {
          queue.push_back(path);
        }
      } else if file_type.is_file() {
        files.push(path);
        if files.len() >= limit {
          break;
        }
      }
    }
  }

  Ok(files)
}

fn limited_output(bytes: &[u8]) -> String {
  let truncated = bytes.len() > MAX_COMMAND_OUTPUT_BYTES;
  let slice = if truncated {
    &bytes[..MAX_COMMAND_OUTPUT_BYTES]
  } else {
    bytes
  };
  let mut output = String::from_utf8_lossy(slice).to_string();
  if truncated {
    output.push_str("\n[output truncated]");
  }
  output
}

#[tauri::command]
fn list_directory(root: String, relative_path: String) -> Result<Vec<FileEntry>, String> {
  let (root, target) = resolve_existing_path(&root, &relative_path)?;
  if !target.is_dir() {
    return Err("Selected workspace path is not a directory.".to_string());
  }

  let mut entries = Vec::new();
  for entry in fs::read_dir(&target).map_err(|error| format!("Unable to read directory: {error}"))? {
    let entry = entry.map_err(|error| format!("Unable to read directory entry: {error}"))?;
    let path = entry.path();
    let name = entry.file_name().to_string_lossy().to_string();
    let metadata = entry
      .metadata()
      .map_err(|error| format!("Unable to read file metadata: {error}"))?;
    let is_directory = metadata.is_dir();

    if is_directory && is_ignored_directory(&name) {
      continue;
    }

    entries.push(FileEntry {
      name,
      path: relative_string(&root, &path)?,
      is_directory,
      size: if metadata.is_file() {
        Some(metadata.len())
      } else {
        None
      },
      modified: modified_timestamp(&metadata),
    });
  }

  entries.sort_by(|left, right| {
    right
      .is_directory
      .cmp(&left.is_directory)
      .then_with(|| left.name.to_lowercase().cmp(&right.name.to_lowercase()))
  });

  Ok(entries)
}

#[tauri::command]
fn read_text_file(root: String, relative_path: String) -> Result<String, String> {
  let (_, target) = resolve_existing_path(&root, &relative_path)?;
  let metadata = fs::metadata(&target).map_err(|error| format!("Unable to read file metadata: {error}"))?;

  if !metadata.is_file() {
    return Err("Selected workspace path is not a file.".to_string());
  }

  if metadata.len() > MAX_READ_BYTES {
    return Err("File is larger than the current editor read limit.".to_string());
  }

  let bytes = fs::read(&target).map_err(|error| format!("Unable to read file: {error}"))?;
  String::from_utf8(bytes).map_err(|_| "File is not valid UTF-8 text.".to_string())
}

#[tauri::command]
fn write_text_file(root: String, relative_path: String, contents: String) -> Result<(), String> {
  let (_, target) = resolve_existing_path(&root, &relative_path)?;
  let metadata = fs::metadata(&target).map_err(|error| format!("Unable to read file metadata: {error}"))?;

  if !metadata.is_file() {
    return Err("Selected workspace path is not a file.".to_string());
  }

  fs::write(&target, contents).map_err(|error| format!("Unable to write file: {error}"))
}

#[tauri::command]
fn write_workspace_file(
  root: String,
  relative_path: String,
  contents: String,
  create_parent_dirs: Option<bool>,
) -> Result<(), String> {
  let (_, target) = resolve_write_target(&root, &relative_path, create_parent_dirs.unwrap_or(true))?;
  fs::write(&target, contents).map_err(|error| format!("Unable to write file: {error}"))
}

#[tauri::command]
async fn run_terminal_command(root: String, command: String) -> Result<CommandRunResult, String> {
  let root = canonical_root(&root)?;
  let command = command.trim().to_string();
  if command.is_empty() {
    return Err("Command cannot be empty.".to_string());
  }

  tauri::async_runtime::spawn_blocking(move || {
    #[cfg(target_os = "windows")]
    let output = Command::new("powershell.exe")
      .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", &command])
      .current_dir(root)
      .output()
      .map_err(|error| format!("Unable to run command: {error}"))?;

    #[cfg(not(target_os = "windows"))]
    let output = Command::new("sh")
      .args(["-lc", &command])
      .current_dir(root)
      .output()
      .map_err(|error| format!("Unable to run command: {error}"))?;

    Ok(CommandRunResult {
      command,
      exit_code: output.status.code(),
      stdout: limited_output(&output.stdout),
      stderr: limited_output(&output.stderr),
    })
  })
  .await
  .map_err(|error| format!("Command task failed: {error}"))?
}

#[tauri::command]
fn search_files(root: String, query: String, max_results: Option<usize>) -> Result<Vec<SearchResult>, String> {
  let root = canonical_root(&root)?;
  let query = query.trim().to_lowercase();
  if query.is_empty() {
    return Ok(Vec::new());
  }

  let max_results = max_results.unwrap_or(40).clamp(1, 100);
  let mut results = Vec::new();
  let files = walk_workspace_files(&root, MAX_SEARCH_VISITED_FILES)?;

  for path in files {
    if results.len() >= max_results * 3 {
      break;
    }

    let relative = relative_string(&root, &path)?;
    let relative_lower = relative.to_lowercase();
    if relative_lower.contains(&query) {
      push_search_result(&mut results, &root, &path, None, relative.clone(), 30)?;
    }

    let Ok(metadata) = fs::metadata(&path) else {
      continue;
    };

    if metadata.len() > MAX_SEARCH_FILE_BYTES {
      continue;
    }

    let Ok((content, _)) = read_utf8_file_limited(&path, MAX_SEARCH_FILE_BYTES) else {
      continue;
    };

    for (index, line) in content.lines().enumerate() {
      if line.to_lowercase().contains(&query) {
        push_search_result(
          &mut results,
          &root,
          &path,
          Some(index + 1),
          line.trim().chars().take(220).collect(),
          50,
        )?;
        break;
      }
    }
  }

  results.sort_by(|left, right| {
    right
      .score
      .cmp(&left.score)
      .then_with(|| left.path.to_lowercase().cmp(&right.path.to_lowercase()))
  });
  results.truncate(max_results);
  Ok(results)
}

#[tauri::command]
fn build_workspace_context(request: WorkspaceContextRequest) -> Result<WorkspaceContext, String> {
  let root = canonical_root(&request.root)?;
  let max_context_bytes = request
    .max_context_bytes
    .unwrap_or(DEFAULT_MAX_CONTEXT_BYTES)
    .clamp(8 * 1024, 256 * 1024);
  let max_files = request.max_files.unwrap_or(DEFAULT_MAX_CONTEXT_FILES).clamp(1, 20);
  let mut warnings = Vec::new();
  let mut files = Vec::new();
  let mut remaining_bytes = max_context_bytes;

  let rules_path = root.join(".mano").join("rules.md");
  let rules = if rules_path.exists() {
    match read_utf8_file_limited(&rules_path, 32 * 1024) {
      Ok((content, truncated)) => {
        if truncated {
          warnings.push(".mano/rules.md was truncated for context.".to_string());
        }
        Some(content)
      }
      Err(error) => {
        warnings.push(format!("Unable to read .mano/rules.md: {error}"));
        None
      }
    }
  } else {
    None
  };

  let mut requested_files = request.attached_files;
  if let Some(selected_file) = request.selected_file {
    if !requested_files.iter().any(|path| path == &selected_file) {
      requested_files.push(selected_file);
    }
  }
  requested_files.sort();
  requested_files.dedup();

  for relative_path in requested_files.into_iter().take(max_files) {
    if remaining_bytes == 0 {
      warnings.push("Context byte budget reached before all attached files were included.".to_string());
      break;
    }

    if is_ignored_component(Path::new(&relative_path)) {
      warnings.push(format!("{relative_path} is ignored and was not included."));
      continue;
    }

    let candidate = resolve_optional_workspace_path(&root, &relative_path)?;
    let target = match candidate.canonicalize() {
      Ok(target) if target.starts_with(&root) => target,
      Ok(_) => {
        warnings.push(format!("{relative_path} resolves outside the workspace."));
        continue;
      }
      Err(error) => {
        warnings.push(format!("Unable to resolve {relative_path}: {error}"));
        continue;
      }
    };

    let max_file_bytes = (MAX_CONTEXT_FILE_BYTES as usize).min(remaining_bytes) as u64;
    match read_utf8_file_limited(&target, max_file_bytes) {
      Ok((content, truncated)) => {
        remaining_bytes = remaining_bytes.saturating_sub(content.len());
        files.push(WorkspaceContextFile {
          path: relative_string(&root, &target)?,
          content,
          truncated,
        });
      }
      Err(error) => warnings.push(format!("Unable to include {relative_path}: {error}")),
    }
  }

  let structure = walk_workspace_files(&root, MAX_STRUCTURE_ENTRIES)?
    .into_iter()
    .filter_map(|path| relative_string(&root, &path).ok())
    .take(MAX_STRUCTURE_ENTRIES)
    .collect();

  Ok(WorkspaceContext {
    rules,
    structure,
    files,
    warnings,
  })
}

fn keychain_entry(provider: &str) -> Result<Entry, String> {
  Entry::new(KEYCHAIN_SERVICE, provider).map_err(|error| format!("Unable to access OS keychain: {error}"))
}

fn read_api_key(provider: &str) -> Result<String, String> {
  keychain_entry(provider)?
    .get_password()
    .map_err(|error| format!("No API key available for {provider}: {error}"))
}

fn read_optional_api_key(provider: &str) -> Result<Option<String>, String> {
  match keychain_entry(provider)?.get_password() {
    Ok(value) if value.trim().is_empty() => Ok(None),
    Ok(value) => Ok(Some(value)),
    Err(keyring::Error::NoEntry) => Ok(None),
    Err(error) => Err(format!("Unable to read API key for {provider}: {error}")),
  }
}

#[tauri::command]
fn set_api_key(provider: String, api_key: String) -> Result<(), String> {
  if api_key.trim().is_empty() {
    return Err("API key cannot be empty.".to_string());
  }

  keychain_entry(&provider)?
    .set_password(api_key.trim())
    .map_err(|error| format!("Unable to store API key: {error}"))
}

#[tauri::command]
fn delete_api_key(provider: String) -> Result<(), String> {
  match keychain_entry(&provider)?.delete_password() {
    Ok(()) => Ok(()),
    Err(keyring::Error::NoEntry) => Ok(()),
    Err(error) => Err(format!("Unable to remove API key: {error}")),
  }
}

#[tauri::command]
fn has_api_key(provider: String) -> Result<bool, String> {
  match keychain_entry(&provider)?.get_password() {
    Ok(value) => Ok(!value.trim().is_empty()),
    Err(keyring::Error::NoEntry) => Ok(false),
    Err(error) => Err(format!("Unable to read API key status: {error}")),
  }
}

fn transcript_from_messages(messages: &[ChatInputMessage]) -> String {
  messages
    .iter()
    .map(|message| {
      let role = if message.role.eq_ignore_ascii_case("assistant") {
        "Assistant"
      } else {
        "User"
      };
      format!("{role}: {}", message.content.trim())
    })
    .collect::<Vec<_>>()
    .join("\n\n")
}

fn parse_usage(value: &Value, usage: &mut UsageTotals) {
  let Some(usage_value) = value.pointer("/response/usage") else {
    return;
  };

  usage.input_tokens = usage_value
    .get("input_tokens")
    .and_then(Value::as_u64)
    .or(usage.input_tokens);
  usage.output_tokens = usage_value
    .get("output_tokens")
    .and_then(Value::as_u64)
    .or(usage.output_tokens);
  usage.total_tokens = usage_value
    .get("total_tokens")
    .and_then(Value::as_u64)
    .or(usage.total_tokens);
}

fn error_message_from_event(value: &Value) -> Option<String> {
  value
    .pointer("/error/message")
    .and_then(Value::as_str)
    .or_else(|| value.pointer("/response/error/message").and_then(Value::as_str))
    .map(ToOwned::to_owned)
}

fn error_message_from_chat_completion_event(value: &Value) -> Option<String> {
  value
    .pointer("/error/message")
    .and_then(Value::as_str)
    .map(ToOwned::to_owned)
}

fn process_sse_event(
  app: &AppHandle,
  request_id: &str,
  event: &str,
  output: &mut String,
  usage: &mut UsageTotals,
) -> Result<(), String> {
  let data = event
    .lines()
    .filter_map(|line| line.strip_prefix("data:").map(str::trim_start))
    .collect::<Vec<_>>()
    .join("\n");

  if data.trim().is_empty() || data.trim() == "[DONE]" {
    return Ok(());
  }

  let value: Value = serde_json::from_str(&data).map_err(|error| format!("Invalid OpenAI stream event: {error}"))?;
  let event_type = value.get("type").and_then(Value::as_str).unwrap_or_default();

  match event_type {
    "response.output_text.delta" => {
      if let Some(delta) = value.get("delta").and_then(Value::as_str) {
        output.push_str(delta);
        app
          .emit(
            "chat_stream_delta",
            StreamDeltaPayload {
              request_id: request_id.to_string(),
              delta: delta.to_string(),
            },
          )
          .map_err(|error| format!("Unable to emit stream delta: {error}"))?;
      }
    }
    "response.completed" => parse_usage(&value, usage),
    "response.failed" | "error" => {
      if let Some(message) = error_message_from_event(&value) {
        return Err(message);
      }
    }
    _ => {}
  }

  Ok(())
}

fn parse_chat_completion_usage(value: &Value, usage: &mut UsageTotals) {
  let Some(usage_value) = value.get("usage") else {
    return;
  };

  usage.input_tokens = usage_value
    .get("prompt_tokens")
    .and_then(Value::as_u64)
    .or(usage.input_tokens);
  usage.output_tokens = usage_value
    .get("completion_tokens")
    .and_then(Value::as_u64)
    .or(usage.output_tokens);
  usage.total_tokens = usage_value
    .get("total_tokens")
    .and_then(Value::as_u64)
    .or(usage.total_tokens);
}

fn update_total_tokens(usage: &mut UsageTotals) {
  if usage.total_tokens.is_none() {
    if let (Some(input_tokens), Some(output_tokens)) = (usage.input_tokens, usage.output_tokens) {
      usage.total_tokens = Some(input_tokens + output_tokens);
    }
  }
}

fn process_chat_completion_sse_event(
  app: &AppHandle,
  request_id: &str,
  event: &str,
  output: &mut String,
  usage: &mut UsageTotals,
) -> Result<(), String> {
  let data = event
    .lines()
    .filter_map(|line| line.strip_prefix("data:").map(str::trim_start))
    .collect::<Vec<_>>()
    .join("\n");

  if data.trim().is_empty() || data.trim() == "[DONE]" {
    return Ok(());
  }

  let value: Value = serde_json::from_str(&data).map_err(|error| format!("Invalid chat stream event: {error}"))?;

  if let Some(message) = error_message_from_chat_completion_event(&value) {
    return Err(message);
  }

  parse_chat_completion_usage(&value, usage);

  if let Some(delta) = value
    .pointer("/choices/0/delta/content")
    .and_then(Value::as_str)
  {
    if !delta.is_empty() {
      output.push_str(delta);
      app
        .emit(
          "chat_stream_delta",
          StreamDeltaPayload {
            request_id: request_id.to_string(),
            delta: delta.to_string(),
          },
        )
        .map_err(|error| format!("Unable to emit stream delta: {error}"))?;
    }
  }

  Ok(())
}

fn parse_anthropic_usage(value: &Value, usage: &mut UsageTotals) {
  if let Some(input_tokens) = value
    .pointer("/message/usage/input_tokens")
    .and_then(Value::as_u64)
  {
    usage.input_tokens = Some(input_tokens);
  }

  if let Some(output_tokens) = value
    .pointer("/message/usage/output_tokens")
    .and_then(Value::as_u64)
    .or_else(|| value.pointer("/usage/output_tokens").and_then(Value::as_u64))
  {
    usage.output_tokens = Some(output_tokens);
  }

  update_total_tokens(usage);
}

fn process_anthropic_sse_event(
  app: &AppHandle,
  request_id: &str,
  event: &str,
  output: &mut String,
  usage: &mut UsageTotals,
) -> Result<(), String> {
  let data = event
    .lines()
    .filter_map(|line| line.strip_prefix("data:").map(str::trim_start))
    .collect::<Vec<_>>()
    .join("\n");

  if data.trim().is_empty() {
    return Ok(());
  }

  let value: Value = serde_json::from_str(&data).map_err(|error| format!("Invalid Anthropic stream event: {error}"))?;
  let event_type = value.get("type").and_then(Value::as_str).unwrap_or_default();

  if event_type == "error" {
    if let Some(message) = value.pointer("/error/message").and_then(Value::as_str) {
      return Err(message.to_string());
    }
  }

  parse_anthropic_usage(&value, usage);

  if event_type == "content_block_delta" {
    if let Some(delta) = value
      .pointer("/delta/text")
      .and_then(Value::as_str)
    {
      if !delta.is_empty() {
        output.push_str(delta);
        app
          .emit(
            "chat_stream_delta",
            StreamDeltaPayload {
              request_id: request_id.to_string(),
              delta: delta.to_string(),
            },
          )
          .map_err(|error| format!("Unable to emit stream delta: {error}"))?;
      }
    }
  }

  Ok(())
}

fn chat_messages_with_system(instructions: &str, messages: &[ChatInputMessage]) -> Vec<Value> {
  let mut next = vec![serde_json::json!({
    "role": "system",
    "content": instructions
  })];

  next.extend(messages.iter().map(|message| {
    let role = if message.role.eq_ignore_ascii_case("assistant") {
      "assistant"
    } else {
      "user"
    };

    serde_json::json!({
      "role": role,
      "content": message.content.as_str()
    })
  }));

  next
}

fn chat_completions_url(base_url: &str) -> Result<String, String> {
  let trimmed = base_url.trim().trim_end_matches('/');
  if trimmed.is_empty() {
    return Err("Provider base URL cannot be empty.".to_string());
  }

  if trimmed.ends_with("/chat/completions") {
    Ok(trimmed.to_string())
  } else {
    Ok(format!("{trimmed}/chat/completions"))
  }
}

async fn run_chat_completion_stream(
  app: AppHandle,
  request_id: String,
  provider: String,
  base_url: String,
  model: String,
  instructions: String,
  messages: Vec<ChatInputMessage>,
) -> Result<OpenAiStreamSummary, String> {
  let api_key = match provider.as_str() {
    "ollama" => None,
    "custom" => read_optional_api_key("custom")?,
    other => Some(read_api_key(other)?),
  };
  let started_at = Instant::now();
  let client = reqwest::Client::new();
  let payload = serde_json::json!({
    "model": model,
    "messages": chat_messages_with_system(&instructions, &messages),
    "stream": true
  });
  let mut request_builder = client
    .post(chat_completions_url(&base_url)?)
    .json(&payload);

  if let Some(api_key) = api_key {
    request_builder = request_builder.bearer_auth(api_key);
  }

  let response = request_builder
    .send()
    .await
    .map_err(|error| format!("{} request failed: {error}", provider))?;

  let status = response.status();
  if !status.is_success() {
    let body = response.text().await.unwrap_or_default();
    return Err(format!("{} request failed ({status}): {body}", provider));
  }

  let mut stream = response.bytes_stream();
  let mut buffer = String::new();
  let mut output = String::new();
  let mut usage = UsageTotals::default();

  while let Some(chunk) = stream.next().await {
    let chunk = chunk.map_err(|error| format!("{} stream failed: {error}", provider))?;
    buffer.push_str(&String::from_utf8_lossy(&chunk).replace("\r\n", "\n"));

    while let Some(index) = buffer.find("\n\n") {
      let event = buffer[..index].to_string();
      buffer = buffer[index + 2..].to_string();
      process_chat_completion_sse_event(&app, &request_id, &event, &mut output, &mut usage)?;
    }
  }

  if !buffer.trim().is_empty() {
    process_chat_completion_sse_event(&app, &request_id, &buffer, &mut output, &mut usage)?;
  }

  Ok(OpenAiStreamSummary {
    output_text: output,
    input_tokens: usage.input_tokens,
    output_tokens: usage.output_tokens,
    total_tokens: usage.total_tokens,
    latency_ms: started_at.elapsed().as_millis(),
  })
}

#[tauri::command]
async fn stream_openai_response(
  app: AppHandle,
  request: OpenAiStreamRequest,
) -> Result<OpenAiStreamSummary, String> {
  let api_key = read_api_key("openai")?;
  let started_at = Instant::now();
  let client = reqwest::Client::new();
  let payload = serde_json::json!({
    "model": request.model,
    "instructions": request.instructions,
    "input": transcript_from_messages(&request.messages),
    "stream": true
  });

  let response = client
    .post("https://api.openai.com/v1/responses")
    .bearer_auth(api_key)
    .json(&payload)
    .send()
    .await
    .map_err(|error| format!("OpenAI request failed: {error}"))?;

  let status = response.status();
  if !status.is_success() {
    let body = response.text().await.unwrap_or_default();
    return Err(format!("OpenAI request failed ({status}): {body}"));
  }

  let mut stream = response.bytes_stream();
  let mut buffer = String::new();
  let mut output = String::new();
  let mut usage = UsageTotals::default();

  while let Some(chunk) = stream.next().await {
    let chunk = chunk.map_err(|error| format!("OpenAI stream failed: {error}"))?;
    buffer.push_str(&String::from_utf8_lossy(&chunk).replace("\r\n", "\n"));

    while let Some(index) = buffer.find("\n\n") {
      let event = buffer[..index].to_string();
      buffer = buffer[index + 2..].to_string();
      process_sse_event(&app, &request.request_id, &event, &mut output, &mut usage)?;
    }
  }

  if !buffer.trim().is_empty() {
    process_sse_event(&app, &request.request_id, &buffer, &mut output, &mut usage)?;
  }

  Ok(OpenAiStreamSummary {
    output_text: output,
    input_tokens: usage.input_tokens,
    output_tokens: usage.output_tokens,
    total_tokens: usage.total_tokens,
    latency_ms: started_at.elapsed().as_millis(),
  })
}

#[tauri::command]
async fn stream_deepseek_response(
  app: AppHandle,
  request: OpenAiStreamRequest,
) -> Result<OpenAiStreamSummary, String> {
  let api_key = read_api_key("deepseek")?;
  let started_at = Instant::now();
  let client = reqwest::Client::new();
  let mut messages = vec![serde_json::json!({
    "role": "system",
    "content": request.instructions
  })];

  messages.extend(request.messages.iter().map(|message| {
    let role = if message.role.eq_ignore_ascii_case("assistant") {
      "assistant"
    } else {
      "user"
    };

    serde_json::json!({
      "role": role,
      "content": message.content.as_str()
    })
  }));

  let payload = serde_json::json!({
    "model": request.model,
    "messages": messages,
    "stream": true,
    "stream_options": {
      "include_usage": true
    }
  });

  let response = client
    .post("https://api.deepseek.com/chat/completions")
    .bearer_auth(api_key)
    .json(&payload)
    .send()
    .await
    .map_err(|error| format!("DeepSeek request failed: {error}"))?;

  let status = response.status();
  if !status.is_success() {
    let body = response.text().await.unwrap_or_default();
    return Err(format!("DeepSeek request failed ({status}): {body}"));
  }

  let mut stream = response.bytes_stream();
  let mut buffer = String::new();
  let mut output = String::new();
  let mut usage = UsageTotals::default();

  while let Some(chunk) = stream.next().await {
    let chunk = chunk.map_err(|error| format!("DeepSeek stream failed: {error}"))?;
    buffer.push_str(&String::from_utf8_lossy(&chunk).replace("\r\n", "\n"));

    while let Some(index) = buffer.find("\n\n") {
      let event = buffer[..index].to_string();
      buffer = buffer[index + 2..].to_string();
      process_chat_completion_sse_event(&app, &request.request_id, &event, &mut output, &mut usage)?;
    }
  }

  if !buffer.trim().is_empty() {
    process_chat_completion_sse_event(&app, &request.request_id, &buffer, &mut output, &mut usage)?;
  }

  Ok(OpenAiStreamSummary {
    output_text: output,
    input_tokens: usage.input_tokens,
    output_tokens: usage.output_tokens,
    total_tokens: usage.total_tokens,
    latency_ms: started_at.elapsed().as_millis(),
  })
}

#[tauri::command]
async fn stream_chat_completion_provider(
  app: AppHandle,
  request: ChatCompletionProviderRequest,
) -> Result<OpenAiStreamSummary, String> {
  run_chat_completion_stream(
    app,
    request.request_id,
    request.provider,
    request.base_url,
    request.model,
    request.instructions,
    request.messages,
  )
  .await
}

#[tauri::command]
async fn stream_anthropic_response(
  app: AppHandle,
  request: OpenAiStreamRequest,
) -> Result<OpenAiStreamSummary, String> {
  let api_key = read_api_key("anthropic")?;
  let started_at = Instant::now();
  let client = reqwest::Client::new();
  let messages = request
    .messages
    .iter()
    .map(|message| {
      let role = if message.role.eq_ignore_ascii_case("assistant") {
        "assistant"
      } else {
        "user"
      };

      serde_json::json!({
        "role": role,
        "content": message.content.as_str()
      })
    })
    .collect::<Vec<_>>();
  let payload = serde_json::json!({
    "model": request.model,
    "max_tokens": 4096,
    "system": request.instructions,
    "messages": messages,
    "stream": true
  });

  let response = client
    .post("https://api.anthropic.com/v1/messages")
    .header("anthropic-version", "2023-06-01")
    .header("x-api-key", api_key)
    .json(&payload)
    .send()
    .await
    .map_err(|error| format!("Anthropic request failed: {error}"))?;

  let status = response.status();
  if !status.is_success() {
    let body = response.text().await.unwrap_or_default();
    return Err(format!("Anthropic request failed ({status}): {body}"));
  }

  let mut stream = response.bytes_stream();
  let mut buffer = String::new();
  let mut output = String::new();
  let mut usage = UsageTotals::default();

  while let Some(chunk) = stream.next().await {
    let chunk = chunk.map_err(|error| format!("Anthropic stream failed: {error}"))?;
    buffer.push_str(&String::from_utf8_lossy(&chunk).replace("\r\n", "\n"));

    while let Some(index) = buffer.find("\n\n") {
      let event = buffer[..index].to_string();
      buffer = buffer[index + 2..].to_string();
      process_anthropic_sse_event(&app, &request.request_id, &event, &mut output, &mut usage)?;
    }
  }

  if !buffer.trim().is_empty() {
    process_anthropic_sse_event(&app, &request.request_id, &buffer, &mut output, &mut usage)?;
  }

  Ok(OpenAiStreamSummary {
    output_text: output,
    input_tokens: usage.input_tokens,
    output_tokens: usage.output_tokens,
    total_tokens: usage.total_tokens,
    latency_ms: started_at.elapsed().as_millis(),
  })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .plugin(tauri_plugin_dialog::init())
    .invoke_handler(tauri::generate_handler![
      build_workspace_context,
      delete_api_key,
      has_api_key,
      list_directory,
      read_text_file,
      run_terminal_command,
      search_files,
      set_api_key,
      stream_anthropic_response,
      stream_chat_completion_provider,
      stream_deepseek_response,
      stream_openai_response,
      write_text_file,
      write_workspace_file
    ])
    .run(tauri::generate_context!())
    .expect("error while running Mano Code");
}
