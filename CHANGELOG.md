# Changelog

## 1.1.4 — 2026-11-09

### Fixed
- **High:** Spontaneous "canceled" error without user cancellation. Root cause: `Agent.chat()` shared one `AbortController` across all `while (true)` loop iterations, and the timeout handler called `abort()` before `reject()`, letting axios/streamHelper's "canceled" error win `Promise.race` over the descriptive timeout error. Fix: create a per-request `AbortController` inside `request()` (so one iteration's abort doesn't poison the next), reject the descriptive timeout error **before** calling `abort()` (so it wins the race), and expose the current controller to `cancel()` for user-initiated ESC cancellation (Agent.ts).

## 1.1.3 — 2026-11-09

### Added
- **`/timeout [<ms>]` command:** view or set the total request timeout in milliseconds (default 120000 / 2 minutes, minimum 1000). Stored in `config.requestTimeout` and used by `Agent.chat()` as the flat total-request ceiling for `axios.post()` calls to both providers (handlers.ts, CommandRouter.ts, types.ts, ConfigManager.ts, Agent.ts).

### Fixed
- **Critical:** Chat no longer gets stuck at "sending request" forever. Added a flat total request timeout (`timeout: 120000`) to `axios.post()` in both `GoogleAIProvider.request()` and `OpenAICompatProvider.chat()`, plus a total-request watchdog in `Agent.chat()` that calls `abortController.abort()` after 120 seconds and throws a clear error message ("Request timed out after 120s. The provider did not respond in time..."). Previously `axios.post()` had no timeout, so a silent provider would leave the spinner spinning indefinitely (GoogleAIProvider.ts, OpenAICompatProvider.ts, Agent.ts).

## 1.1.2 — 2026-11-09

### Changed
- **Project feature:** `openProject()` now performs lightweight top-level exploration only (one level deep) via `exploreTopLevel()` instead of the heavy recursive `refreshStructure()` that mapped the entire project tree in real time. The AI sees the project root once at chat start — directories and files at the top level — without a full recursive walk (REPL.ts, ProjectStore.ts).
- **Project write isolation:** `write_file` and `delete_file` are now confined to the active project subtree via `isPathWithinProject()`. Reading or copying files outside the project is allowed; writing or deleting outside the project root is blocked (FileSystemTools.ts, paths.ts).
- **`ToolExecutionContext`** now carries an optional `projectRoot` field. `Agent.chat()` accepts a `projectRoot` parameter and forwards it to tools so write ops are confined to the project subtree (types.ts, Agent.ts).
- **`ProjectStore.create()`** no longer calls `refreshStructure()` at creation time, avoiding a heavy recursive walk. Structure is explored lazily on first open via `exploreTopLevel()` (ProjectStore.ts).
- Version bumped to `1.1.2` (banner.ts, package.json).

### Added
- **`/timeout [<ms>]` command:** view or set the total request timeout in milliseconds (default 120000, minimum 1000). Stored in `config.requestTimeout` and used by `Agent.chat()` as the flat total-request ceiling for `axios.post()` calls to both providers (handlers.ts, CommandRouter.ts, types.ts, ConfigManager.ts, Agent.ts).

### Fixed
- **Critical:** Chat no longer gets stuck at "sending request" forever. Added a flat total request timeout (`timeout: 120000`) to `axios.post()` in both `GoogleAIProvider.request()` and `OpenAICompatProvider.chat()`, plus a total-request watchdog in `Agent.chat()` that calls `abortController.abort()` after 120 seconds and throws a clear error message ("Request timed out after 120s. The provider did not respond in time..."). Previously `axios.post()` had no timeout, so a silent provider would leave the spinner spinning indefinitely (GoogleAIProvider.ts, OpenAICompatProvider.ts, Agent.ts).

## 1.1.0 — 2026-11-09

### Fixed
- **Critical:** `resetContext()` now flushes the current conversation to disk before clearing the in-memory agent context, so `/clear` no longer discards previously saved messages (REPL.ts). Previously `this.conversation.messages = []` was set without flushing, and a subsequent `exit()` would overwrite the disk file with an empty array, permanently losing conversation history.
- **Critical:** `sendToAgent()` now calls `flushConversation()` at the end of every `try/finally` block, so every user/AI message exchange is persisted to disk immediately instead of only at session boundaries (REPL.ts). A crash can now lose at most one message instead of the entire history since the last flush.
- **Critical:** Tool-call loop guard and per-request budget now immediately stop remaining batch tool-calls when safety is active (Agent.ts). Previously `continue` only skipped one iteration, allowing the remaining batch to still execute and exceed quota.
- **Medium:** `effectiveModel()` no longer forces the custom provider's `defaultModel` when the user explicitly picks the default base model (`gemini-3.5-flash`). `defaultModel` is only applied when `!cfg.model` (Agent.ts).
- **Medium:** `handleProvider` no longer overwrites the user's model with the custom provider's `defaultModel` when a model is already set (handlers.ts).
- **Medium:** `exitTakeover()` no longer overwrites the input-line prompt with manual `process.stdout.write` before `rl.prompt()`, preventing display duplication/corruption (REPL.ts).
- **High:** `/api-key` now saves the API key to the correct provider according to `activeProvider`: `google-ai-studio` → `google.apiKey`, `openai-compatible` → `openaiCompatible.apiKey`, and custom provider → the active `customProviders[].apiKey` entry. Previously custom provider was always handled by the `else` branch that overwrote `google.apiKey`, so the custom provider key was not saved and requests failed (handlers.ts).
- **Medium:** `VectorMemoryStore.add()` now persists to the JSON mirror first, then adds to VectoriaDB. JSON is the source of truth; VectoriaDB is an optimization layer. If VectoriaDB fails, the entry is still saved on disk, preventing inconsistency between vector backend and keyword mirror (VectorMemoryStore.ts).
- **Medium:** `MemoryStore.clear()` now only deletes files matching the UUID pattern (`*.json` with valid UUID name), preventing accidental deletion of non-memory JSON files in the same directory (MemoryStore.ts).
- **Medium:** `ConversationStore.delete()` now returns `boolean` indicating whether the file was actually deleted. The `/delete conversation` command prints "Conversation deleted." on success or "Delete failed." on failure, instead of always claiming success (ConversationStore.ts, handlers.ts).
- **Low:** `runUpdate()` now captures npm output (`stdio: ['ignore', 'pipe', 'pipe']` with `encoding: 'utf8'`) and displays `stderr`/`stdout` with AXION context when installation fails, plus a confirmation message on success (index.ts). Previously npm output was streamed directly without AXION diagnostics.
- **Low:** `ConversationStore` now validates message content size (max 1 MiB per message) in both `appendMessage()` and `write()`, preventing denial-of-service via oversized messages (ConversationStore.ts).
- **Low:** `ConversationStore.backup()` now includes a timestamp in the backup filename (`<id>.backup.<timestamp>.json`), preventing an existing backup from being silently overwritten when backing up the same conversation twice (ConversationStore.ts).

## 1.0.2 — 2026-11-09

### Added
- Unlimited-by-default tool-call execution (`maxToolCallsPerRequest: 0`) with an optional per-request budget configurable through `/tool-limit`.
- Repeated-call loop guard: an identical tool name + normalized arguments signature is executed at most twice per request; the third request is blocked and AXION is asked for a final response without tools.
- Explicit workspace context tools: `get_workspace_tree` for directory structure and `read_files` for selected files or all text files within a configurable output-byte budget.
- Multiline custom-instructions editor: Enter inserts a newline; Ctrl+X starts confirmation; Y saves; N/Esc cancels; Ctrl+A clears the editor. Non-TTY input uses `:save` / `:cancel`.
- Runtime English / Bahasa Indonesia localization for command prompts, menu choices, and command feedback, with locale dictionary parity checks.
- Custom-model provider association by registered provider ID, including custom providers.
- Capability-aware hard-rule system prompt describing available tools, file-context request flow, terminal approval guardrails, and verification expectations.

### Fixed and improved
- Removed the hard-coded tool-iteration cutoff that could stop an otherwise valid multi-step workflow.
- Removed automatic workspace tree injection from the system prompt; workspace file contents are only sent after explicit tool requests.
- Resolved final-path symlinks before access-scope checks and blocked unresolved symlink targets to prevent workspace-scope escapes.
- Kept creation of new files in nested directories working when intermediate directories do not yet exist.
- Prevented custom models from silently changing provider context; unregistered provider associations are rejected during config normalization.
- Updated the privacy summary to reflect the explicit file-context model.
- Corrected the npm latest-version metadata URL to use the actual `@axion-neuralis` package scope.
- Redacted sensitive shell-command output before placing it into model conversation history.
- Updated `/language` to refresh the REPL prompt immediately after switching locales.

### Documentation and release
- Updated README, audit notes, version manifests, user notes, and package metadata to version `1.0.2`.
- Added `TASK_LIST.md` and `TASK_CHECKLIST.md` to track the requested work and its local verification status.

## 1.0.0 — Final npmjs Release

- Initial public package release metadata and npmjs installation/update flow.
- Interactive terminal AI agent with Google AI Studio and OpenAI-compatible providers.
- Tool calling, web search and page extraction, local conversations, summarized long-term memory, permissions, custom providers, and update checks.
