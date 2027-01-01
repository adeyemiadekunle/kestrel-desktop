//! What the interface gets to see. Everything here is sent as JSON.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceSummary {
    pub path: String,
    pub name: String,
    pub branch: Option<String>,
    pub sessions: Vec<SessionListItem>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionListItem {
    pub id: String,
    pub title: String,
    pub model: String,
    pub turns: usize,
    pub is_copy: bool,
    pub is_pinned: bool,
    /// Seconds since 1970, of the last change.
    pub modified_at: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderSummary {
    pub path: String,
    /// Whether the user added it to this session alone, and not in the settings.
    pub of_session: bool,
}

/// A message that waits until the running turn is over.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QueuedMessage {
    pub id: u64,
    pub text: String,
    pub image_count: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSnapshot {
    pub session_id: String,
    /// Grows with every snapshot. The answer to a command and an event can overtake each other.
    pub revision: u64,
    pub workspace: String,
    /// The parent project folder where session history is stored (differs from `workspace` for worktrees).
    pub history_root: String,
    /// Isolated worktree ID (`wt-...`) when running in a Git worktree.
    pub worktree_id: Option<String>,
    /// Isolated worktree branch name (`kestrel/...`) when running in a Git worktree.
    pub worktree_branch: Option<String>,
    pub title: Option<String>,
    pub model: String,
    /// Whether the user has yet to choose a model.
    pub needs_model: bool,
    /// The model from the next turn on, if it was changed during this one.
    pub next_model: Option<String>,
    pub permission_mode: String,
    pub thinking_level: Option<String>,
    /// The levels that this model has.
    pub thinking_levels: Vec<String>,
    pub context_window: usize,
    /// What the conversation takes up in the context now.
    pub used_tokens: usize,
    /// Where Kestrel summarizes older messages.
    pub compact_at: usize,
    pub total_cost_usd: f64,
    pub turns_completed: usize,
    pub running: bool,
    pub stopping: bool,
    pub queue: Vec<QueuedMessage>,
    pub mcp_problems: Vec<String>,
    pub notes: Vec<String>,
    /// The folders it works in besides the project.
    pub folders: Vec<FolderSummary>,
    /// Settings of the project that are left out until the user trusts it.
    pub untrusted_settings: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorktreeMergeResult {
    pub merged: bool,
    pub cleaned_up: bool,
    pub summary: String,
    pub conflicts: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ContextPartSummary {
    pub name: String,
    pub tokens: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InspectorSnapshot {
    /// As `git diff` shows it.
    pub diff: String,
    /// What the diff leaves out, or why there is none.
    pub diff_note: Option<String>,
    /// Whether a turn changed files that can be put back.
    pub can_undo: bool,
    #[serde(flatten)]
    pub details: SessionDetails,
}

/// The part of the inspector that needs the agent, so it is kept while a turn runs.
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionDetails {
    pub context_parts: Vec<ContextPartSummary>,
    pub skills: Vec<SkillSummary>,
    pub plugins: Vec<PluginSummary>,
    pub commands: Vec<CommandSummary>,
    pub mcp_servers: Vec<McpSummary>,
    pub mcp_problems: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HydratedTool {
    pub id: String,
    pub name: String,
    pub arguments: serde_json::Value,
    pub output_text: Option<String>,
    pub status: String,
}

/// An entry in a project directory, for the file explorer tree.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirEntry {
    pub name: String,
    /// Path relative to the workspace root, always using `/` separators.
    pub path: String,
    pub is_dir: bool,
}

/// A file of the project, as it can be shown.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ShownFile {
    Text {
        text: String,
    },
    Image(HydratedImage),
    /// Neither text nor an image
    Binary,
    TooLarge,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HydratedImage {
    pub media_type: String,
    pub data_base64: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HydratedMessage {
    pub id: String,
    pub role: String,
    pub text: String,
    pub thinking: Option<String>,
    pub tools: Vec<HydratedTool>,
    pub images: Vec<HydratedImage>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedSession {
    pub snapshot: SessionSnapshot,
    /// Without the turn that is running, if there is one.
    pub messages: Vec<HydratedMessage>,
}

/// A message of the user that the conversation can go back to.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EarlierMessage {
    pub text: String,
    pub image_count: usize,
}

/// What going back to before a message did.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WentBack {
    pub opened: OpenedSession,
    /// The files that were put back.
    pub files: Vec<String>,
    pub notes: Vec<String>,
}

/// A command that goes on beside the conversation, such as a server.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackgroundTask {
    pub id: String,
    pub label: Option<String>,
    pub command: String,
    /// `running`, `ended` or `stopped`.
    pub state: &'static str,
    pub exit_code: Option<i32>,
    /// Seconds since 1970
    pub started_at: u64,
    pub finished_at: Option<u64>,
    /// The end of what it wrote.
    pub output: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UndoneTurn {
    pub files: Vec<String>,
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillSummary {
    pub name: String,
    pub description: String,
    pub source: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginSummary {
    pub name: String,
    pub version: String,
    pub description: String,
    pub enabled: bool,
    pub trust: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandSummary {
    pub name: String,
    pub description: String,
    pub source: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpSummary {
    pub name: String,
    pub target: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelCatalogItem {
    pub spec: String,
    /// What to choose it by: the short name of a model that the user added, which knows its address.
    pub choice: String,
    pub provider: String,
    pub context_window: usize,
    pub supports_vision: bool,
    pub supports_thinking: bool,
    pub has_credentials: bool,
    pub notes: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderAuthStatus {
    pub provider: String,
    /// Whether its models can be used.
    pub has_credentials: bool,
    /// Where the key or the sign-in comes from.
    pub source: Option<String>,
    /// What Kestrel saved, and can remove. For OpenAI, this can be a key and a sign-in.
    pub saved: Vec<SavedAccess>,
    /// Why the key could not be read when it was last needed.
    pub key_problem: Option<String>,
    pub place: Option<ProviderPlace>,
}

/// A key or a sign-in that Kestrel saved.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedAccess {
    /// `chatgpt` for that sign-in, or else the provider that the key is for.
    pub name: String,
    pub location: String,
    /// Not if another one is used, or a key from the environment.
    pub is_used: bool,
}

/// Where the user's models are, such as in which region.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderPlace {
    pub variable: &'static str,
    pub value: Option<String>,
    /// Set in the environment, so that it cannot be changed here.
    pub is_fixed: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PromptImageInput {
    pub media_type: String,
    pub data_base64: String,
}

/// What became of a message.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Delivery {
    /// It starts a turn.
    Started,
    /// The running turn sees it at its next step.
    Steered,
    /// It starts a turn once the running one is over.
    Queued,
}

/// A session in which something was said that the user looks for.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FoundInSession {
    pub id: String,
    pub excerpt: String,
}

/// What would stop if the app closed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct AtWork {
    pub sessions: usize,
    pub commands: usize,
}
