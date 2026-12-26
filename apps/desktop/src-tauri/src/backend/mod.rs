//! Pluggable Kestrel engine backend.
//!
//! [`EngineBackend`] defines the contract between the Tauri IPC layer and the underlying coding
//! agent engine. [`EmbeddedKestrelBackend`] embeds `kestrel-sdk` in-process with zero IPC
//! overhead; future backends (external `kestrel acp` or remote `kestrel serve --http`) can
//! implement the same trait without changing the frontend.

pub mod approvals;
pub mod events;

use anyhow::{anyhow, Context, Result};
use approvals::{ApprovalChoice, DesktopApprovalHandler, InteractionBroker, InteractionEmitter};
use events::{EventForwarder, SessionErrorEvent, SessionEventSink};
use kestrel::llm::capabilities::ProviderKind;
use kestrel::llm::has_provider_credentials;
use kestrel::llm::types::{Message, Role};
use kestrel::turn::TurnControl;
use kestrel_sdk::{
    CatalogItem, ContentPart, HeadlessHarness, PermissionMode, Session, ThinkingLevel,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};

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
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSnapshot {
    pub session_id: String,
    pub workspace: String,
    pub model: String,
    pub permission_mode: String,
    pub thinking_level: Option<String>,
    pub context_window: usize,
    pub used_tokens: usize,
    pub total_cost_usd: f64,
    pub turns_completed: usize,
    pub running: bool,
    pub queued_count: usize,
    pub mcp_problems: Vec<String>,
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
    pub diff: String,
    pub used_tokens: usize,
    pub context_window: usize,
    pub total_cost_usd: f64,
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
    pub arguments_text: String,
    pub output_text: Option<String>,
    pub status: String,
}

#[derive(Debug, Clone, Serialize)]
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
pub struct ResumedSessionPayload {
    pub snapshot: SessionSnapshot,
    pub messages: Vec<HydratedMessage>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompactionSummary {
    pub before_tokens: usize,
    pub after_tokens: usize,
    pub snapshot: SessionSnapshot,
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
    pub has_credentials: bool,
    pub saved_location: Option<String>,
    pub default_base_url: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PromptImageInput {
    pub media_type: String,
    pub data_base64: String,
}

/// Abstract backend trait so Desktop can support embedded `kestrel-sdk` today and pluggable
/// `kestrel acp` / remote `kestrel serve --http` engines later.
pub trait EngineBackend: Send + Sync {
    fn open_workspace(&self, path: &Path) -> Result<WorkspaceSummary>;
    fn create_session(
        &self,
        workspace: &Path,
        model: Option<String>,
        mode: Option<PermissionMode>,
    ) -> Result<SessionSnapshot>;
    fn resume_session(&self, workspace: &Path, session_id: &str) -> Result<ResumedSessionPayload>;
    fn session_messages(&self, session_id: &str) -> Result<Vec<HydratedMessage>>;
    fn fork_session(&self, session_id: &str) -> Result<ResumedSessionPayload>;
    fn rename_session(&self, session_id: &str, name: &str) -> Result<String>;
    fn compact_session(&self, session_id: &str, focus: Option<&str>) -> Result<CompactionSummary>;
    fn export_session_markdown(&self, session_id: &str) -> Result<String>;
    fn usage_report(&self, session_id: &str, days: u32, only_here: bool) -> Result<Value>;
    fn session_snapshot(&self, session_id: &str) -> Result<SessionSnapshot>;
    fn send_prompt(
        &self,
        session_id: &str,
        prompt: String,
        images: Vec<PromptImageInput>,
    ) -> Result<()>;
    fn steer(&self, session_id: &str, message: String) -> Result<bool>;
    fn queue(
        &self,
        session_id: &str,
        message: String,
        images: Vec<PromptImageInput>,
    ) -> Result<usize>;
    fn stop(&self, session_id: &str) -> Result<bool>;
    fn switch_model(&self, session_id: &str, model: &str) -> Result<SessionSnapshot>;
    fn set_permission_mode(
        &self,
        session_id: &str,
        mode: PermissionMode,
    ) -> Result<SessionSnapshot>;
    fn set_thinking_level(
        &self,
        session_id: &str,
        level: Option<ThinkingLevel>,
    ) -> Result<SessionSnapshot>;
    fn undo(&self, session_id: &str) -> Result<Vec<String>>;
    fn inspector(&self, session_id: &str) -> Result<InspectorSnapshot>;
    fn list_models(&self, session_id: Option<&str>) -> Result<Vec<ModelCatalogItem>>;
    fn list_files(&self, workspace: &Path, query: &str) -> Result<Vec<String>>;
    fn resolve_approval(&self, request_id: u64, choice: ApprovalChoice) -> bool;
    fn resolve_question(&self, request_id: u64, answer: Option<String>) -> bool;
    fn auth_status(&self) -> Result<Vec<ProviderAuthStatus>>;
    fn auth_save(&self, provider: &str, api_key: &str, base_url: Option<&str>) -> Result<String>;
    fn auth_remove(&self, provider: &str, base_url: Option<&str>) -> Result<usize>;
}

struct ManagedSession {
    id: String,
    workspace: PathBuf,
    control: TurnControl,
    queued: Mutex<VecDeque<(String, Vec<ContentPart>)>>,
    harness: Mutex<HeadlessHarness>,
    snapshot: Mutex<SessionSnapshot>,
}

pub struct EmbeddedKestrelBackend {
    sessions: Mutex<HashMap<String, Arc<ManagedSession>>>,
    broker: Arc<InteractionBroker>,
    interactions: Arc<dyn InteractionEmitter>,
    events: Arc<dyn EventForwarder>,
}

impl EmbeddedKestrelBackend {
    pub fn new(
        interactions: Arc<dyn InteractionEmitter>,
        events: Arc<dyn EventForwarder>,
    ) -> Arc<Self> {
        Arc::new(Self {
            sessions: Mutex::new(HashMap::new()),
            broker: InteractionBroker::new(),
            interactions,
            events,
        })
    }

    pub fn shutdown(&self) {
        self.broker.cancel_all();
        for sess in self.sessions.lock().unwrap().values() {
            sess.control.stop();
        }
    }

    fn get_session(&self, session_id: &str) -> Result<Arc<ManagedSession>> {
        self.sessions
            .lock()
            .unwrap()
            .get(session_id)
            .cloned()
            .ok_or_else(|| anyhow!("session '{session_id}' is not open"))
    }

    fn build_snapshot(
        harness: &HeadlessHarness,
        running: bool,
        queued_count: usize,
    ) -> SessionSnapshot {
        let inner = harness.inner();
        let caps = &inner.client.capabilities;
        let used = inner.session.total_usage.input_tokens as usize;
        let thinking = inner
            .thinking_level()
            .and_then(|(_, got)| got)
            .map(|l| format!("{l:?}").to_ascii_lowercase());
        SessionSnapshot {
            session_id: inner.session.id.clone(),
            workspace: inner.policy.workspace_root.display().to_string(),
            model: inner.client.spec.canonical_id(),
            permission_mode: inner.policy.mode.as_str().to_string(),
            thinking_level: thinking,
            context_window: caps.context_window,
            used_tokens: used,
            total_cost_usd: inner.session.total_cost_usd,
            turns_completed: inner.session.turns_completed,
            running,
            queued_count,
            mcp_problems: harness.mcp_problems().to_vec(),
        }
    }

    fn open_or_resume(
        &self,
        workspace: &Path,
        model: Option<String>,
        mode: Option<PermissionMode>,
        resume_id: Option<&str>,
    ) -> Result<SessionSnapshot> {
        let canon = workspace
            .canonicalize()
            .with_context(|| format!("workspace '{}' does not exist", workspace.display()))?;

        let mut builder = HeadlessHarness::builder(&canon)
            .note_usage(true)
            .permission_mode(mode.unwrap_or(PermissionMode::Interactive));
        if let Some(m) = model {
            builder = builder.model(m);
        }
        let mut harness = builder.build()?;
        if let Some(id) = resume_id {
            let _ = harness.resume_session(id)?;
        }

        let session_id = harness.inner().session.id.clone();
        let approval_handler = DesktopApprovalHandler::new(
            session_id.clone(),
            self.broker.clone(),
            self.interactions.clone(),
        );
        harness.inner_mut().policy.approval = approval_handler;

        let control = harness.inner().control.clone();
        let snap = Self::build_snapshot(&harness, false, 0);
        let managed = Arc::new(ManagedSession {
            id: session_id.clone(),
            workspace: canon,
            control,
            queued: Mutex::new(VecDeque::new()),
            harness: Mutex::new(harness),
            snapshot: Mutex::new(snap.clone()),
        });
        self.sessions.lock().unwrap().insert(session_id, managed);
        Ok(snap)
    }

    fn spawn_turn(
        &self,
        managed: Arc<ManagedSession>,
        initial_prompt: String,
        initial_images: Vec<ContentPart>,
    ) {
        let forwarder = self.events.clone();
        std::thread::spawn(move || {
            let mut next_prompt = Some((initial_prompt, initial_images));
            while let Some((raw_prompt, mut images)) = next_prompt {
                {
                    let mut snap = managed.snapshot.lock().unwrap();
                    snap.running = true;
                    snap.queued_count = managed.queued.lock().unwrap().len();
                }

                managed.control.begin();
                let sink = SessionEventSink::new(managed.id.clone(), forwarder.clone());

                let run_result = {
                    let mut harness = managed.harness.lock().unwrap();
                    let expanded = if raw_prompt.trim().starts_with('/') {
                        match harness.inner().commands.expand_slash_input_with_parts(
                            &raw_prompt,
                            &harness.inner().skills,
                            Some(&harness.inner().policy.canonical_root),
                        ) {
                            Ok(Some((_, text, extra_imgs))) => {
                                images.extend(extra_imgs);
                                Ok(text)
                            }
                            Ok(None) => Ok(raw_prompt.clone()),
                            Err(e) => Err(e),
                        }
                    } else {
                        Ok(raw_prompt.clone())
                    };
                    match expanded {
                        Ok(prompt_text) => {
                            let res = harness.inner_mut().run_prompt(&prompt_text, images, &sink);
                            let _ = harness.inner().session.save();
                            let snap = Self::build_snapshot(
                                &harness,
                                false,
                                managed.queued.lock().unwrap().len(),
                            );
                            *managed.snapshot.lock().unwrap() = snap;
                            res.map(|_| ())
                        }
                        Err(e) => {
                            let snap = Self::build_snapshot(
                                &harness,
                                false,
                                managed.queued.lock().unwrap().len(),
                            );
                            *managed.snapshot.lock().unwrap() = snap;
                            Err(e)
                        }
                    }
                };

                if let Err(err) = run_result {
                    forwarder.emit_turn_error(SessionErrorEvent {
                        session_id: managed.id.clone(),
                        error: format!("{err:#}"),
                    });
                }

                // Drain any steering messages that weren't picked up plus queued follow-ups.
                let unsent = managed.control.take_unsent();
                if !unsent.is_empty() {
                    let mut q = managed.queued.lock().unwrap();
                    for msg in unsent.into_iter().rev() {
                        q.push_front((msg, Vec::new()));
                    }
                }
                next_prompt = managed.queued.lock().unwrap().pop_front();
                managed.snapshot.lock().unwrap().queued_count =
                    managed.queued.lock().unwrap().len();
            }

            managed.snapshot.lock().unwrap().running = false;
        });
    }
}

fn detect_git_branch(workspace: &Path) -> Option<String> {
    let out = Command::new("git")
        .args(["rev-parse", "--abbrev-ref", "HEAD"])
        .current_dir(workspace)
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let branch = String::from_utf8_lossy(&out.stdout).trim().to_string();
    (!branch.is_empty()).then_some(branch)
}

fn git_diff_fallback(workspace: &Path) -> String {
    let out = Command::new("git")
        .args(["diff", "HEAD"])
        .current_dir(workspace)
        .output();
    match out {
        Ok(o) if o.status.success() => String::from_utf8_lossy(&o.stdout).into_owned(),
        _ => String::new(),
    }
}

fn convert_images(images: Vec<PromptImageInput>) -> Vec<ContentPart> {
    images
        .into_iter()
        .map(|img| ContentPart::Image {
            media_type: img.media_type,
            data_base64: img.data_base64,
        })
        .collect()
}

fn parse_provider(name: &str) -> Result<ProviderKind> {
    let lower = name.trim().to_ascii_lowercase();
    ProviderKind::all()
        .iter()
        .copied()
        .find(|p| p.as_str().eq_ignore_ascii_case(&lower))
        .ok_or_else(|| anyhow!("unknown provider '{name}'"))
}

fn map_catalog_item(item: CatalogItem) -> ModelCatalogItem {
    let spec = kestrel::llm::capabilities::ModelSpec::parse(&item.spec);
    let caps = kestrel::llm::capabilities::ModelCapabilities::infer(&spec);
    let has_creds = has_provider_credentials(spec.provider);
    ModelCatalogItem {
        spec: item.spec,
        provider: spec.provider.as_str().to_string(),
        context_window: item.context_window,
        supports_vision: caps.supports_vision,
        supports_thinking: caps.supports_thinking,
        has_credentials: has_creds,
        notes: item.notes,
    }
}

impl EngineBackend for EmbeddedKestrelBackend {
    fn open_workspace(&self, path: &Path) -> Result<WorkspaceSummary> {
        let canon = path
            .canonicalize()
            .with_context(|| format!("workspace '{}' not found", path.display()))?;
        let name = canon
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("workspace")
            .to_string();
        let sessions = Session::overview(&canon)
            .unwrap_or_default()
            .into_iter()
            .map(|s| SessionListItem {
                id: s.id,
                title: s.title,
                model: s.model,
                turns: s.turns,
                is_copy: s.is_copy,
            })
            .collect();
        Ok(WorkspaceSummary {
            path: canon.display().to_string(),
            name,
            branch: detect_git_branch(&canon),
            sessions,
        })
    }

    fn create_session(
        &self,
        workspace: &Path,
        model: Option<String>,
        mode: Option<PermissionMode>,
    ) -> Result<SessionSnapshot> {
        self.open_or_resume(workspace, model, mode, None)
    }

    fn resume_session(&self, workspace: &Path, session_id: &str) -> Result<ResumedSessionPayload> {
        let snapshot = self.open_or_resume(workspace, None, None, Some(session_id))?;
        let messages = self.session_messages(&snapshot.session_id)?;
        Ok(ResumedSessionPayload { snapshot, messages })
    }

    fn session_messages(&self, session_id: &str) -> Result<Vec<HydratedMessage>> {
        let managed = self.get_session(session_id)?;
        let harness = managed.harness.lock().unwrap();
        Ok(hydrate_session_messages(&harness.inner().session.messages))
    }

    fn fork_session(&self, session_id: &str) -> Result<ResumedSessionPayload> {
        let (workspace, forked_id) = {
            let managed = self.get_session(session_id)?;
            let mut harness = managed.harness.lock().unwrap();
            let id = harness.fork()?;
            (managed.workspace.clone(), id)
        };
        self.resume_session(&workspace, &forked_id)
    }

    fn rename_session(&self, session_id: &str, name: &str) -> Result<String> {
        let managed = self.get_session(session_id)?;
        let mut harness = managed.harness.lock().unwrap();
        harness.save_session(Some(name))
    }

    fn compact_session(&self, session_id: &str, focus: Option<&str>) -> Result<CompactionSummary> {
        let managed = self.get_session(session_id)?;
        let mut harness = managed.harness.lock().unwrap();
        let (before_tokens, after_tokens) = harness.compact(focus)?;
        let snapshot = Self::build_snapshot(&harness, false, managed.queued.lock().unwrap().len());
        *managed.snapshot.lock().unwrap() = snapshot.clone();
        Ok(CompactionSummary {
            before_tokens,
            after_tokens,
            snapshot,
        })
    }

    fn export_session_markdown(&self, session_id: &str) -> Result<String> {
        let managed = self.get_session(session_id)?;
        let harness = managed.harness.lock().unwrap();
        Ok(harness.export_markdown())
    }

    fn usage_report(&self, session_id: &str, days: u32, only_here: bool) -> Result<Value> {
        let managed = self.get_session(session_id)?;
        let harness = managed.harness.lock().unwrap();
        let report = harness.usage_report(days, only_here)?;
        Ok(serde_json::to_value(report)?)
    }

    fn session_snapshot(&self, session_id: &str) -> Result<SessionSnapshot> {
        let managed = self.get_session(session_id)?;
        let snap = managed.snapshot.lock().unwrap().clone();
        Ok(snap)
    }

    fn send_prompt(
        &self,
        session_id: &str,
        prompt: String,
        images: Vec<PromptImageInput>,
    ) -> Result<()> {
        let managed = self.get_session(session_id)?;
        let parts = convert_images(images);
        if managed.control.is_running() {
            managed.queued.lock().unwrap().push_back((prompt, parts));
            managed.snapshot.lock().unwrap().queued_count = managed.queued.lock().unwrap().len();
            return Ok(());
        }
        self.spawn_turn(managed, prompt, parts);
        Ok(())
    }

    fn steer(&self, session_id: &str, message: String) -> Result<bool> {
        let managed = self.get_session(session_id)?;
        Ok(managed.control.steer(message))
    }

    fn queue(
        &self,
        session_id: &str,
        message: String,
        images: Vec<PromptImageInput>,
    ) -> Result<usize> {
        let managed = self.get_session(session_id)?;
        let mut q = managed.queued.lock().unwrap();
        q.push_back((message, convert_images(images)));
        let count = q.len();
        managed.snapshot.lock().unwrap().queued_count = count;
        Ok(count)
    }

    fn stop(&self, session_id: &str) -> Result<bool> {
        let managed = self.get_session(session_id)?;
        managed.queued.lock().unwrap().clear();
        managed.snapshot.lock().unwrap().queued_count = 0;
        Ok(managed.control.stop())
    }

    fn switch_model(&self, session_id: &str, model: &str) -> Result<SessionSnapshot> {
        let managed = self.get_session(session_id)?;
        let mut harness = managed.harness.lock().unwrap();
        harness.switch_model(model)?;
        let snap = Self::build_snapshot(&harness, false, managed.queued.lock().unwrap().len());
        *managed.snapshot.lock().unwrap() = snap.clone();
        Ok(snap)
    }

    fn set_permission_mode(
        &self,
        session_id: &str,
        mode: PermissionMode,
    ) -> Result<SessionSnapshot> {
        let managed = self.get_session(session_id)?;
        managed.control.set_mode(mode);
        if let Ok(mut harness) = managed.harness.try_lock() {
            harness.set_permission_mode(mode);
            let snap = Self::build_snapshot(&harness, false, managed.queued.lock().unwrap().len());
            *managed.snapshot.lock().unwrap() = snap.clone();
            return Ok(snap);
        }
        let mut snap = managed.snapshot.lock().unwrap();
        snap.permission_mode = mode.as_str().to_string();
        Ok(snap.clone())
    }

    fn set_thinking_level(
        &self,
        session_id: &str,
        level: Option<ThinkingLevel>,
    ) -> Result<SessionSnapshot> {
        let managed = self.get_session(session_id)?;
        let mut harness = managed.harness.lock().unwrap();
        harness.set_thinking_level(level);
        let snap = Self::build_snapshot(&harness, false, managed.queued.lock().unwrap().len());
        *managed.snapshot.lock().unwrap() = snap.clone();
        Ok(snap)
    }

    fn undo(&self, session_id: &str) -> Result<Vec<String>> {
        let managed = self.get_session(session_id)?;
        let mut harness = managed.harness.lock().unwrap();
        let restored = harness.undo()?;
        Ok(restored
            .into_iter()
            .map(|p| p.display().to_string())
            .collect())
    }

    fn inspector(&self, session_id: &str) -> Result<InspectorSnapshot> {
        let managed = self.get_session(session_id)?;
        let harness = managed.harness.lock().unwrap();
        let inner = harness.inner();
        let mut diff = inner.checkpoints.diff_current_vs_last_turn().join("\n");
        if diff.trim().is_empty() {
            diff = git_diff_fallback(&managed.workspace);
        }
        let skills = harness
            .skills()
            .list()
            .into_iter()
            .map(|s| SkillSummary {
                name: s.meta.name.clone(),
                description: s.meta.description.clone(),
                source: s.source.label(),
            })
            .collect();
        let plugins = harness
            .plugins()
            .list()
            .into_iter()
            .map(|p| PluginSummary {
                name: p.manifest.name.clone(),
                version: p.manifest.version.clone(),
                description: p.manifest.description.clone(),
                enabled: p.enabled,
                trust: p.trust.label().to_string(),
            })
            .collect();
        let commands = harness
            .commands()
            .list()
            .into_iter()
            .map(|c| CommandSummary {
                name: c.name.clone(),
                description: c.description.clone(),
                source: c.source.label(),
            })
            .collect();
        let mcp_servers = harness
            .config()
            .mcp_servers
            .iter()
            .map(|m| McpSummary {
                name: m.name.clone(),
                target: m
                    .url
                    .clone()
                    .or_else(|| m.command.clone())
                    .unwrap_or_default(),
            })
            .collect();

        let context_parts = harness
            .context_parts()
            .into_iter()
            .map(|p| ContextPartSummary {
                name: p.name.to_string(),
                tokens: p.tokens,
            })
            .collect();

        Ok(InspectorSnapshot {
            diff,
            used_tokens: inner.session.total_usage.input_tokens as usize,
            context_window: inner.client.capabilities.context_window,
            total_cost_usd: inner.session.total_cost_usd,
            context_parts,
            skills,
            plugins,
            commands,
            mcp_servers,
            mcp_problems: harness.mcp_problems().to_vec(),
        })
    }

    fn list_models(&self, session_id: Option<&str>) -> Result<Vec<ModelCatalogItem>> {
        if let Some(id) = session_id {
            if let Ok(managed) = self.get_session(id) {
                if let Ok(harness) = managed.harness.try_lock() {
                    return Ok(harness
                        .list_models()
                        .into_iter()
                        .map(map_catalog_item)
                        .collect());
                }
            }
        }
        let cfg = kestrel::config::HarnessConfig::default();
        Ok(cfg.all_models().into_iter().map(map_catalog_item).collect())
    }

    fn list_files(&self, workspace: &Path, query: &str) -> Result<Vec<String>> {
        let q = query.trim().to_ascii_lowercase();
        let out = Command::new("git")
            .args(["ls-files"])
            .current_dir(workspace)
            .output();
        let mut files: Vec<String> = match out {
            Ok(o) if o.status.success() => String::from_utf8_lossy(&o.stdout)
                .lines()
                .map(str::to_string)
                .collect(),
            _ => Vec::new(),
        };
        if !q.is_empty() {
            files.retain(|f| f.to_ascii_lowercase().contains(&q));
        }
        files.truncate(40);
        Ok(files)
    }

    fn resolve_approval(&self, request_id: u64, choice: ApprovalChoice) -> bool {
        self.broker.resolve_approval(request_id, choice)
    }

    fn resolve_question(&self, request_id: u64, answer: Option<String>) -> bool {
        self.broker.resolve_question(request_id, answer)
    }

    fn auth_status(&self) -> Result<Vec<ProviderAuthStatus>> {
        let mut out = Vec::new();
        for &provider in ProviderKind::all() {
            if matches!(
                provider,
                ProviderKind::Ollama
                    | ProviderKind::Command
                    | ProviderKind::Mock
                    | ProviderKind::OpenAiResponses
            ) {
                continue;
            }
            let base = provider.default_base_url();
            let saved = base
                .and_then(|u| kestrel::credentials::find(provider, u))
                .map(|k| k.location);
            out.push(ProviderAuthStatus {
                provider: provider.as_str().to_string(),
                has_credentials: has_provider_credentials(provider),
                saved_location: saved,
                default_base_url: base.map(str::to_string),
            });
        }
        Ok(out)
    }

    fn auth_save(&self, provider: &str, api_key: &str, base_url: Option<&str>) -> Result<String> {
        let kind = parse_provider(provider)?;
        let clean = kestrel::credentials::clean_key(api_key)?;
        let url = base_url
            .or_else(|| kind.default_base_url())
            .ok_or_else(|| anyhow!("provider '{provider}' requires a base_url"))?;
        let saved = kestrel::credentials::save(kind, url, &clean)?;
        Ok(saved.location)
    }

    fn auth_remove(&self, provider: &str, base_url: Option<&str>) -> Result<usize> {
        let kind = parse_provider(provider)?;
        let removed = kestrel::credentials::remove(kind, base_url)?;
        Ok(removed.len())
    }
}

/// Converts Kestrel's persisted `Session.messages` into UI-ready chat items, pairing tool calls
/// with their matching tool results and preserving reasoning + image attachments.
pub fn hydrate_session_messages(messages: &[Message]) -> Vec<HydratedMessage> {
    let mut out: Vec<HydratedMessage> = Vec::new();
    let mut seq = 0usize;

    for msg in messages {
        match msg.role {
            Role::System => continue,
            Role::User => {
                let mut text_parts = Vec::new();
                let mut images = Vec::new();
                for part in &msg.parts {
                    match part {
                        ContentPart::Text { text } => {
                            let trimmed = text.trim();
                            if !trimmed.is_empty() {
                                text_parts.push(trimmed.to_string());
                            }
                        }
                        ContentPart::Image {
                            media_type,
                            data_base64,
                        } => {
                            images.push(HydratedImage {
                                media_type: media_type.clone(),
                                data_base64: data_base64.clone(),
                            });
                        }
                        _ => {}
                    }
                }
                if !text_parts.is_empty() || !images.is_empty() {
                    seq += 1;
                    out.push(HydratedMessage {
                        id: format!("hist-{seq}"),
                        role: "user".into(),
                        text: text_parts.join("\n\n"),
                        thinking: None,
                        tools: Vec::new(),
                        images,
                    });
                }
            }
            Role::Assistant => {
                let mut text_parts = Vec::new();
                let mut thinking_parts = Vec::new();
                let mut tools = Vec::new();
                for part in &msg.parts {
                    match part {
                        ContentPart::Text { text } if !text.is_empty() => {
                            text_parts.push(text.clone());
                        }
                        ContentPart::Thinking { text, .. } if !text.is_empty() => {
                            thinking_parts.push(text.clone());
                        }
                        ContentPart::ToolCall(tc) => {
                            tools.push(HydratedTool {
                                id: tc.id.clone(),
                                name: tc.name.clone(),
                                arguments_text: serde_json::to_string_pretty(&tc.arguments)
                                    .unwrap_or_else(|_| tc.arguments.to_string()),
                                output_text: None,
                                status: "ok".into(),
                            });
                        }
                        _ => {}
                    }
                }
                if !text_parts.is_empty() || !thinking_parts.is_empty() || !tools.is_empty() {
                    // Merge consecutive assistant tool steps into the same visual assistant turn.
                    if let Some(last) = out.last_mut().filter(|m| m.role == "assistant") {
                        if !text_parts.is_empty() {
                            if !last.text.is_empty() {
                                last.text.push_str("\n\n");
                            }
                            last.text.push_str(&text_parts.join("\n"));
                        }
                        if !thinking_parts.is_empty() {
                            let existing = last.thinking.get_or_insert_with(String::new);
                            if !existing.is_empty() {
                                existing.push('\n');
                            }
                            existing.push_str(&thinking_parts.join("\n"));
                        }
                        last.tools.extend(tools);
                    } else {
                        seq += 1;
                        out.push(HydratedMessage {
                            id: format!("hist-{seq}"),
                            role: "assistant".into(),
                            text: text_parts.join("\n"),
                            thinking: (!thinking_parts.is_empty())
                                .then(|| thinking_parts.join("\n")),
                            tools,
                            images: Vec::new(),
                        });
                    }
                }
            }
            Role::Tool => {
                for part in &msg.parts {
                    if let ContentPart::ToolResult(tr) = part {
                        if let Some(last) = out.last_mut().filter(|m| m.role == "assistant") {
                            if let Some(tool) =
                                last.tools.iter_mut().find(|t| t.id == tr.tool_call_id)
                            {
                                let preview: String = tr.content.chars().take(1200).collect();
                                tool.output_text = Some(preview);
                                tool.status = if tr.is_error {
                                    "error".into()
                                } else {
                                    "ok".into()
                                };
                            }
                        }
                    }
                }
            }
        }
    }

    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use kestrel::llm::types::{ToolCall, ToolResultData};
    use serde_json::json;

    #[test]
    fn hydrates_user_assistant_thinking_and_paired_tool_results() {
        let msgs = vec![
            Message::user("Fix the failing test"),
            Message {
                role: Role::Assistant,
                parts: vec![
                    ContentPart::Thinking {
                        text: "Checking test file".into(),
                        signature: None,
                    },
                    ContentPart::ToolCall(ToolCall {
                        id: "tc-1".into(),
                        name: "read_file".into(),
                        arguments: json!({"path": "src/lib.rs"}),
                        thought_signature: None,
                    }),
                ],
            },
            Message {
                role: Role::Tool,
                parts: vec![ContentPart::ToolResult(ToolResultData {
                    tool_call_id: "tc-1".into(),
                    name: "read_file".into(),
                    content: "fn add(a: i32, b: i32) -> i32 { a + b }".into(),
                    is_error: false,
                })],
            },
            Message::assistant_text("Fixed and verified!"),
        ];

        let hydrated = hydrate_session_messages(&msgs);
        assert_eq!(hydrated.len(), 2);
        assert_eq!(hydrated[0].role, "user");
        assert_eq!(hydrated[0].text, "Fix the failing test");
        assert_eq!(hydrated[1].role, "assistant");
        assert_eq!(hydrated[1].thinking.as_deref(), Some("Checking test file"));
        assert_eq!(hydrated[1].text, "Fixed and verified!");
        assert_eq!(hydrated[1].tools.len(), 1);
        assert_eq!(hydrated[1].tools[0].name, "read_file");
        assert_eq!(hydrated[1].tools[0].status, "ok");
        assert!(hydrated[1].tools[0]
            .output_text
            .as_deref()
            .unwrap()
            .contains("fn add"));
    }
}
