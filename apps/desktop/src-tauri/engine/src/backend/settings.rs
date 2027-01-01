//! The settings of the user, as the interface shows and changes them.
//!
//! They stay where Kestrel in the terminal has them: in `kestrel.toml` in the user's own folder, and
//! in the lists beside it. Nothing here writes into the settings of a project.

use super::skills;
use anyhow::{bail, ensure, Context, Result};
use kestrel::config::{ModelProfile, ProjectFolder};
use kestrel::mcp::McpServerConfig;
use kestrel::plugins::{PluginManager, PluginScope, PluginStateStore, TrustedPluginsStore};
use kestrel::policy::WorkspacePolicy;
use kestrel::rules::{CommandRule, RuleAction};
use kestrel::skills::{SkillChoices, SkillManager};
use kestrel_sdk::{HarnessConfig, MemoryScope, MemoryStore, PermissionMode, SkillSource};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use toml_edit::{Array, DocumentMut, Item, Table};

enum Kind {
    Switch,
    /// In US dollars.
    Money,
    Count,
    Text,
    List,
    OneOf(&'static [&'static str]),
}

/// What can be changed here. Everything else in the file has a form of its own, or is left alone.
const SETTINGS: &[(&str, Kind)] = &[
    (
        "default_mode",
        Kind::OneOf(&[
            "interactive",
            "accept-edits",
            "workspace-write",
            "read-only",
        ]),
    ),
    ("default_model", Kind::Text),
    (
        "thinking_level",
        Kind::OneOf(&["low", "medium", "high", "xhigh", "max"]),
    ),
    ("router.fast_model", Kind::Text),
    ("router.fallback_models", Kind::List),
    ("max_cost_usd", Kind::Money),
    ("max_cost_usd_per_day", Kind::Money),
    ("max_cost_usd_per_month", Kind::Money),
    ("max_steps", Kind::Count),
    ("compact_at_tokens", Kind::Count),
    ("pre_compact", Kind::Switch),
    ("cached_summaries", Kind::Switch),
    ("long_cache", Kind::Switch),
    ("verify", Kind::Switch),
    ("verify_command", Kind::Text),
    ("builtin_skills", Kind::Switch),
    ("web", Kind::Switch),
    ("web_search", Kind::OneOf(&["auto", "brave", "off"])),
    ("web_hosts", Kind::List),
    ("browser", Kind::Switch),
    (
        "sandbox_mode",
        Kind::OneOf(&["auto", "os-enforced", "env-scrub", "none"]),
    ),
    ("sandbox_localhost", Kind::Switch),
    ("sandbox_writable", Kind::List),
    ("sandbox_readable", Kind::List),
    ("usage_log", Kind::Switch),
];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingValue {
    /// What the user's file says, if it says something.
    pub own: Option<Value>,
    /// What Kestrel does if nobody says something.
    pub usual: Value,
    /// What holds in this project, with its own settings and those of the administrator.
    pub now: Value,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsView {
    /// The user's file.
    pub file: String,
    pub values: BTreeMap<&'static str, SettingValue>,
    pub servers: Vec<ServerRow>,
    pub rules: Vec<RuleRow>,
    pub folders: Vec<FolderRow>,
    pub skills: Vec<SkillRow>,
    pub plugins: Vec<PluginRow>,
    pub memories: Vec<MemoryRow>,
    pub models: Vec<ModelRow>,
    /// The parts of the file that are only shown here.
    pub others: Vec<OtherRow>,
    /// What an administrator of this computer has set.
    pub administrator: Vec<String>,
    /// Whether an OS kernel sandbox is available on this computer (`5e`).
    pub sandbox_available: bool,
    /// Warning shown when the user expects a sandbox (`auto`) and none is available (`5e`).
    pub sandbox_note: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerRow {
    pub name: String,
    pub target: String,
    /// On the web, where it may want the user to sign in.
    pub is_remote: bool,
    /// Whether it is in the user's file, and not in that of the project or in a plugin.
    pub is_own: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuleRow {
    pub command: String,
    pub action: RuleAction,
    pub network: bool,
    pub everywhere: bool,
    pub is_own: bool,
}

/// A folder that sessions work in besides the project.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderRow {
    pub path: String,
    /// In all projects, and not only in this one.
    pub everywhere: bool,
    pub is_own: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillRow {
    pub name: String,
    pub description: String,
    pub origin: SkillOrigin,
    /// The folder, plugin or server it comes from, if `origin` does not say it all.
    pub source: Option<String>,
    /// Whether it is in Kestrel's own folder, so that it can be deleted here.
    pub is_own: bool,
    pub is_on: bool,
    /// Whether the settings file turns it off, and not a choice that can be changed here.
    pub is_fixed: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum SkillOrigin {
    /// Of the user, in all projects.
    User,
    Project,
    Plugin,
    BuiltIn,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginRow {
    pub name: String,
    pub version: String,
    pub description: String,
    pub folder: String,
    pub everywhere: bool,
    pub is_on: bool,
    /// What it could run, once it is trusted.
    pub runs: Vec<String>,
    pub needs_trust: bool,
    /// Stands for what the user was shown, so that nothing else gets trusted.
    pub digest: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryRow {
    pub id: String,
    pub text: String,
    pub everywhere: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelRow {
    pub alias: String,
    pub spec: String,
    pub address: Option<String>,
    pub is_own: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OtherRow {
    pub kind: &'static str,
    pub name: String,
    pub about: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum SettingsChange {
    /// `None` goes back to what Kestrel does by itself.
    Set {
        name: String,
        value: Option<Value>,
    },
    AddServer {
        name: String,
        /// An address, or the command that starts it.
        target: String,
        #[serde(default)]
        env: BTreeMap<String, String>,
        key_variable: Option<String>,
    },
    RemoveServer {
        name: String,
    },
    SignOut {
        name: String,
    },
    AddRule {
        command: String,
        action: RuleAction,
        network: bool,
        everywhere: bool,
    },
    RemoveRule {
        command: String,
    },
    /// Lets all sessions of this project work in another folder too.
    AddFolder {
        folder: PathBuf,
    },
    RemoveFolder {
        folder: String,
        everywhere: bool,
    },
    TurnSkill {
        name: String,
        on: bool,
    },
    /// Each one by its name, with the digest that it had when it was shown.
    AddSkills {
        source: String,
        chosen: BTreeMap<String, String>,
        everywhere: bool,
    },
    RemoveSkill {
        name: String,
        everywhere: bool,
    },
    InstallPlugin {
        source: String,
    },
    TurnPlugin {
        name: String,
        on: bool,
    },
    TrustPlugin {
        name: String,
        digest: String,
    },
    RemovePlugin {
        name: String,
    },
    AddMemory {
        text: String,
        everywhere: bool,
    },
    RemoveMemory {
        id: String,
    },
    AddModel {
        alias: String,
        spec: String,
        address: Option<String>,
        key: Option<String>,
    },
    RemoveModel {
        alias: String,
    },
}

/// Everything that says where settings are.
pub struct Place<'a> {
    pub file: PathBuf,
    pub workspace: &'a Path,
    pub config: HarnessConfig,
    pub plugin_trust: TrustedPluginsStore,
}

impl Place<'_> {
    pub fn view(&self) -> Result<SettingsView> {
        let doc = read(&self.file)?;
        let now = serde_json::to_value(&self.config)?;
        let usual = serde_json::to_value(HarnessConfig::default())?;
        let values = SETTINGS.iter().map(|(name, _)| {
            let pointer = format!("/{}", name.replace('.', "/"));
            let at = |all: &Value| all.pointer(&pointer).cloned().unwrap_or(Value::Null);
            let value = SettingValue {
                own: find(&doc, name).and_then(to_json),
                usual: at(&usual),
                now: at(&now),
            };
            (*name, value)
        });
        Ok(SettingsView {
            file: self.file.display().to_string(),
            values: values.collect(),
            servers: self.servers(&doc),
            rules: self.rules(&doc),
            folders: self.folders(&doc),
            skills: self.skills(),
            plugins: self.plugins(),
            memories: self.memories(),
            models: self.models(&doc),
            others: self.others(),
            administrator: kestrel::managed::rules().lines(),
            sandbox_available: kestrel::sandbox::os_sandbox_available(),
            sandbox_note: kestrel::sandbox::missing_note(self.config.sandbox_mode)
                .map(ToString::to_string),
        })
    }

    fn servers(&self, doc: &DocumentMut) -> Vec<ServerRow> {
        let own = names_in(doc, "mcp_servers", "name");
        let list = self.config.mcp_servers.iter().map(|server| ServerRow {
            name: server.name.clone(),
            target: match (&server.url, &server.command) {
                // What follows the path can hold a key, and so can arguments.
                (Some(url), _) => url.split(['?', '#']).next().unwrap_or(url).to_string(),
                (None, Some(command)) => command.clone(),
                (None, None) => String::new(),
            },
            is_remote: server.url.is_some(),
            is_own: own.contains(&server.name),
        });
        list.collect()
    }

    fn rules(&self, doc: &DocumentMut) -> Vec<RuleRow> {
        let own = names_in(doc, "command_rules", "command");
        let here = |rule: &&CommandRule| {
            let project = rule.project.as_ref();
            project.is_none_or(|project| self.workspace.starts_with(project))
        };
        let list = self.config.command_rules.iter().filter(here);
        list.map(|rule| RuleRow {
            command: rule.command.clone(),
            action: rule.action,
            network: rule.network,
            everywhere: rule.project.is_none(),
            is_own: own.contains(&rule.command),
        })
        .collect()
    }

    fn folders(&self, doc: &DocumentMut) -> Vec<FolderRow> {
        let own = own_folders(doc);
        let own_here = names_in(doc, "project_folders", "folder");
        let everywhere = self.config.folders.iter().map(|folder| FolderRow {
            path: folder.clone(),
            everywhere: true,
            is_own: own.contains(folder),
        });
        let here = self.config.project_folders.iter();
        let here = here.filter(|added| added.project == self.workspace);
        let here = here.map(|added| added.folder.display().to_string());
        let here = here.map(|path| FolderRow {
            is_own: own_here.contains(&path),
            everywhere: false,
            path,
        });
        here.chain(everywhere).collect()
    }

    fn discover_plugins(&self) -> PluginManager {
        PluginManager::discover(self.workspace, &[], &self.plugin_trust)
    }

    fn skills(&self) -> Vec<SkillRow> {
        let folders = self.discover_plugins().enabled_skill_dirs();
        let all = SkillManager::discover(self.workspace, &folders);
        let on = all.clone().chosen(&self.config);
        let is_fixed = |name: &str| {
            let mut in_file = self.config.disabled_skills.iter();
            in_file.any(|off| off.trim().eq_ignore_ascii_case(name))
        };
        let list = all.list().into_iter().map(|skill| SkillRow {
            name: skill.meta.name.clone(),
            description: skill.meta.description.clone(),
            origin: match skill.source {
                SkillSource::Builtin => SkillOrigin::BuiltIn,
                SkillSource::WorkspaceKestrel
                | SkillSource::WorkspaceAgents
                | SkillSource::WorkspaceClaude => SkillOrigin::Project,
                SkillSource::UserKestrel | SkillSource::UserAgents | SkillSource::UserClaude => {
                    SkillOrigin::User
                }
                _ => SkillOrigin::Plugin,
            },
            source: match &skill.source {
                SkillSource::WorkspaceAgents => Some(".agents/skills".into()),
                SkillSource::WorkspaceClaude => Some(".claude/skills".into()),
                SkillSource::UserAgents => Some("~/.agents/skills".into()),
                SkillSource::UserClaude => Some("~/.claude/skills".into()),
                SkillSource::Plugin(name) | SkillSource::Mcp(name) => Some(name.clone()),
                _ => None,
            },
            is_own: matches!(
                skill.source,
                SkillSource::WorkspaceKestrel | SkillSource::UserKestrel
            ),
            is_on: on.get(&skill.meta.name).is_some(),
            is_fixed: is_fixed(&skill.meta.name)
                || (!self.config.builtin_skills && skill.source == SkillSource::Builtin),
        });
        list.collect()
    }

    fn plugins(&self) -> Vec<PluginRow> {
        let plugins = self.discover_plugins();
        let list = plugins.list().into_iter().map(|plugin| PluginRow {
            name: plugin.manifest.name.clone(),
            version: plugin.manifest.version.clone(),
            description: plugin.manifest.description.clone(),
            folder: plugin.root_dir.display().to_string(),
            everywhere: plugin.scope == PluginScope::User,
            is_on: plugin.enabled,
            runs: plugin.manifest.capability_labels(),
            needs_trust: plugin.manifest.has_executable_capabilities()
                && !plugin.trust.allows_executable(),
            digest: plugin.manifest_sha256.clone(),
        });
        list.collect()
    }

    fn memories(&self) -> Vec<MemoryRow> {
        let list = MemoryStore::new(self.workspace).list(None).into_iter();
        list.map(|entry| MemoryRow {
            id: entry.id,
            text: entry.content,
            everywhere: entry.scope == MemoryScope::Global,
        })
        .collect()
    }

    fn models(&self, doc: &DocumentMut) -> Vec<ModelRow> {
        let own = doc.get("profiles").and_then(Item::as_table_like);
        let list = self.config.profiles.iter().map(|(alias, profile)| {
            let model = profile.model.as_deref().unwrap_or(alias);
            ModelRow {
                alias: alias.clone(),
                spec: match &profile.provider {
                    Some(provider) => format!("{provider}/{model}"),
                    None => model.to_string(),
                },
                address: profile.base_url.clone(),
                is_own: own.is_some_and(|own| own.contains_key(alias)),
            }
        });
        list.collect()
    }

    fn others(&self) -> Vec<OtherRow> {
        let config = &self.config;
        let row = |kind, name: &str, about: &str| OtherRow {
            kind,
            name: name.into(),
            about: about.into(),
        };
        let hooks = config.hooks.iter();
        let hooks = hooks.map(|hook| row("hook", hook.event.as_str(), &hook.command));
        let tools = config.custom_tools.iter();
        let tools = tools.map(|tool| row("tool", &tool.name, &tool.description));
        let helpers = config.subagents.iter().map(|helper| {
            let about = helper.description.as_ref().or(helper.role.as_ref());
            row("helper", &helper.name, about.map_or("", |text| text))
        });
        hooks.chain(tools).chain(helpers).collect()
    }

    pub fn change(&self, change: SettingsChange) -> Result<()> {
        match change {
            SettingsChange::Set { name, value } => set(&self.file, &name, value),
            SettingsChange::AddServer {
                name,
                target,
                env,
                key_variable,
            } => {
                let server = server(&name, &target, env, filled(key_variable))?;
                HarnessConfig::add_mcp_server(&self.file, &server)
            }
            SettingsChange::RemoveServer { name } => {
                let found = HarnessConfig::remove_mcp_server(&self.file, &name)?;
                ensure!(found, "{name} is not in {}", self.file.display());
                Ok(())
            }
            SettingsChange::SignOut { name } => kestrel::mcp::keys::logout(&self.config, &name),
            SettingsChange::AddRule {
                command,
                action,
                network,
                everywhere,
            } => {
                let command = command.trim().to_string();
                ensure!(!command.is_empty(), "the rule needs a command");
                let rule = CommandRule {
                    command,
                    action,
                    network: network && action == RuleAction::Allow,
                    project: (!everywhere).then(|| self.workspace.to_path_buf()),
                    exact: false,
                };
                HarnessConfig::add_command_rule(&self.file, &rule)
            }
            SettingsChange::RemoveRule { command } => {
                let found =
                    HarnessConfig::remove_command_rule(&self.file, &command, self.workspace)?;
                ensure!(found, "{command} is not in {}", self.file.display());
                Ok(())
            }
            SettingsChange::AddFolder { folder } => {
                // This says what is wrong with it, if anything is.
                let mut policy =
                    WorkspacePolicy::new(self.workspace.into(), PermissionMode::ReadOnly)?;
                let real = policy.add_folder(&folder)?;
                ensure!(!policy.folders.is_empty(), "it is in this project already");
                add_folder(&self.file, self.workspace, &real)
            }
            SettingsChange::RemoveFolder { folder, everywhere } => {
                if everywhere {
                    let mut rest = own_folders(&read(&self.file)?);
                    rest.retain(|own| *own != folder);
                    let rest = (!rest.is_empty()).then(|| Array::from_iter(rest).into());
                    return put(&self.file, "folders", rest);
                }
                let added = ProjectFolder {
                    project: self.workspace.into(),
                    folder: folder.into(),
                };
                let found = HarnessConfig::remove_project_folder(&self.file, &added)?;
                ensure!(found, "it is not in {}", self.file.display());
                Ok(())
            }
            SettingsChange::TurnSkill { name, on } => {
                let mut choices = SkillChoices::load();
                let key = name.trim().to_ascii_lowercase();
                if on {
                    choices.disabled.remove(&key);
                } else {
                    choices.disabled.insert(key);
                }
                choices.save()
            }
            SettingsChange::AddSkills {
                source,
                chosen,
                everywhere,
            } => {
                let found = skills::look(&source)?;
                let wanted = chosen.iter().map(|(name, digest)| {
                    let skill = found.skills.iter().find(|skill| skill.name == *name);
                    skill
                        .filter(|skill| skill.digest == *digest)
                        .with_context(|| {
                            format!("{name} has changed since it was shown. Look at it again.")
                        })
                });
                let wanted = wanted.collect::<Result<Vec<_>>>()?;
                let into = skills::folder(self.workspace, everywhere)?;
                let mut choices = SkillChoices::load();
                for skill in wanted {
                    // The user was told which ones it replaces.
                    skill.install(&into, true)?;
                    choices.disabled.remove(&skill.name);
                }
                choices.save()
            }
            SettingsChange::RemoveSkill { name, everywhere } => {
                let folder = skills::folder(self.workspace, everywhere)?;
                let found = skills::remove(&name, &folder)?;
                ensure!(found, "{name} is not in {}", folder.display());
                Ok(())
            }
            SettingsChange::InstallPlugin { source } => {
                let (folder, lock, _) = plugin_paths(self.workspace, true)?;
                // What it can run stays off until the user has seen it, and trusts it.
                PluginManager::install(&folder, &lock, &source, &self.plugin_trust, false)?;
                Ok(())
            }
            SettingsChange::TurnPlugin { name, on } => {
                let (_, _, state) = self.paths_of_plugin(&name)?;
                PluginStateStore::new(state).set_enabled(&name, on)
            }
            SettingsChange::TrustPlugin { name, digest } => {
                let plugins = self.discover_plugins();
                let plugin = plugins.get(&name).context("this plugin is gone")?;
                ensure!(
                    plugin.manifest_sha256 == digest,
                    "{name} has changed since it was shown. Look at it again."
                );
                self.plugin_trust
                    .trust(&plugin.manifest.name, &plugin.manifest_path, &digest)
            }
            SettingsChange::RemovePlugin { name } => {
                let (folder, lock, _) = self.paths_of_plugin(&name)?;
                let found = PluginManager::remove(&folder, &lock, &self.plugin_trust, &name)?;
                ensure!(found, "{name} is not in {}", folder.display());
                Ok(())
            }
            SettingsChange::AddMemory { text, everywhere } => {
                let scope = if everywhere {
                    MemoryScope::Global
                } else {
                    MemoryScope::Workspace
                };
                let store = MemoryStore::new(self.workspace);
                store.save(text, None, Vec::new(), scope, 3)?;
                Ok(())
            }
            SettingsChange::RemoveMemory { id } => {
                MemoryStore::new(self.workspace).delete(&id, None)?;
                Ok(())
            }
            SettingsChange::AddModel {
                alias,
                spec,
                address,
                key,
            } => {
                let alias = alias.trim();
                ensure!(
                    !alias.is_empty() && !alias.contains(char::is_whitespace),
                    "the model needs a short name without spaces"
                );
                let (provider, model) = spec
                    .trim()
                    .split_once('/')
                    .context("write the model as company/name, such as openrouter/some-model")?;
                super::providers::parse(provider)?;
                let address = filled(address);
                if let Some(key) = filled(key) {
                    super::providers::save_key(provider, &key, address.as_deref(), false)?;
                }
                let profile = ModelProfile {
                    provider: Some(provider.into()),
                    model: Some(model.into()),
                    base_url: address,
                    ..Default::default()
                };
                HarnessConfig::add_custom_model(&self.file, alias, profile)
            }
            SettingsChange::RemoveModel { alias } => {
                let found = HarnessConfig::remove_custom_model(&self.file, &alias)?;
                ensure!(found, "{alias} is not in {}", self.file.display());
                Ok(())
            }
        }
    }

    fn paths_of_plugin(&self, name: &str) -> Result<(PathBuf, PathBuf, PathBuf)> {
        let plugins = self.discover_plugins();
        let plugin = plugins.get(name).context("this plugin is gone")?;
        plugin_paths(self.workspace, plugin.scope == PluginScope::User)
    }
}

/// The folder of the plugins, the list of what was installed, and the list of what is off.
fn plugin_paths(workspace: &Path, everywhere: bool) -> Result<(PathBuf, PathBuf, PathBuf)> {
    let base = if everywhere {
        let folder = dirs::config_dir().context("there is no folder for settings")?;
        folder.join("kestrel")
    } else {
        workspace.join(".kestrel")
    };
    Ok((
        base.join("plugins"),
        base.join("plugins-lock.json"),
        base.join("plugins-state.json"),
    ))
}

fn filled(text: Option<String>) -> Option<String> {
    let text = text?.trim().to_string();
    (!text.is_empty()).then_some(text)
}

fn server(
    name: &str,
    target: &str,
    env: BTreeMap<String, String>,
    api_key_env: Option<String>,
) -> Result<McpServerConfig> {
    let name = name.trim();
    let is_plain = |c: char| c.is_ascii_alphanumeric() || matches!(c, '-' | '_');
    ensure!(
        !name.is_empty() && name.chars().all(is_plain),
        "the name can have letters, digits, - and _"
    );
    let target = target.trim();
    let mut server = McpServerConfig {
        name: name.into(),
        ..Default::default()
    };
    if target.starts_with("https://") || target.starts_with("http://") {
        server.url = Some(target.into());
        server.api_key_env = api_key_env;
    } else {
        let mut words = split_command(target)?.into_iter();
        server.command = Some(
            words
                .next()
                .context("the server needs an address or a command")?,
        );
        server.args = words.collect();
        server.env = env;
    }
    Ok(server)
}

/// Splits a command at its spaces, but not inside of quotes. A `\` is itself, as in paths on Windows.
fn split_command(text: &str) -> Result<Vec<String>> {
    let mut words = Vec::new();
    let mut word: Option<String> = None;
    let mut quote = None;
    for c in text.chars() {
        match (quote, c) {
            (Some(end), _) if c == end => quote = None,
            (None, '"' | '\'') => {
                quote = Some(c);
                word.get_or_insert_default();
            }
            (None, _) if c.is_whitespace() => words.extend(word.take()),
            _ => word.get_or_insert_default().push(c),
        }
    }
    ensure!(quote.is_none(), "a quote in this command does not end");
    words.extend(word);
    Ok(words)
}

fn read(file: &Path) -> Result<DocumentMut> {
    match std::fs::read_to_string(file) {
        Ok(text) => text
            .parse()
            .with_context(|| format!("there is a mistake in {}", file.display())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(DocumentMut::new()),
        Err(e) => Err(e).with_context(|| format!("{} cannot be read", file.display())),
    }
}

/// In one step, so that a crash does not leave half of the file behind. A new file that `is_private`
/// can only be read by the user.
pub fn write_file(file: &Path, text: &str, is_private: bool) -> Result<()> {
    let act = || -> std::io::Result<()> {
        if let Some(folder) = file.parent() {
            std::fs::create_dir_all(folder)?;
        }
        // Some people keep their settings elsewhere, with a link here.
        let target = file.canonicalize().unwrap_or_else(|_| file.to_path_buf());
        let mut name = target.file_name().unwrap_or_default().to_os_string();
        name.push(format!(".{}.new", std::process::id()));
        let new = target.with_file_name(name);
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create(true).truncate(true);
        #[cfg(unix)]
        if is_private {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        #[cfg(not(unix))]
        let _ = is_private;
        options.open(&new)?.write_all(text.as_bytes())?;
        if let Ok(old) = std::fs::metadata(&target) {
            std::fs::set_permissions(&new, old.permissions())?;
        }
        std::fs::rename(&new, &target).inspect_err(|_| {
            let _ = std::fs::remove_file(&new);
        })
    };
    act().with_context(|| format!("{} cannot be written", file.display()))
}

fn find<'a>(doc: &'a DocumentMut, name: &str) -> Option<&'a Item> {
    match name.split_once('.') {
        Some((table, key)) => doc.get(table)?.as_table_like()?.get(key),
        None => doc.get(name),
    }
}

fn to_json(item: &Item) -> Option<Value> {
    let value = item.as_value()?;
    if let Some(list) = value.as_array() {
        return Some(list.iter().filter_map(|entry| entry.as_str()).collect());
    }
    let text = value.as_str().map(Value::from);
    let number = || value.as_integer().map(Value::from);
    let decimal = || value.as_float().map(Value::from);
    text.or_else(number)
        .or_else(decimal)
        .or_else(|| value.as_bool().map(Value::from))
}

/// The names in a list, which can be written as `[[list]]` or as `list = [{ … }]`.
/// Those for all projects.
fn own_folders(doc: &DocumentMut) -> Vec<String> {
    let list = doc.get("folders").and_then(Item::as_array);
    let texts = list.into_iter().flatten().filter_map(|dir| dir.as_str());
    texts.map(str::to_string).collect()
}

/// Lets all sessions of a project work in another folder too.
pub fn add_folder(file: &Path, project: &Path, folder: &Path) -> Result<()> {
    let added = ProjectFolder {
        project: project.into(),
        folder: folder.into(),
    };
    HarnessConfig::add_project_folder(file, &added)
}

fn names_in(doc: &DocumentMut, list: &str, key: &str) -> Vec<String> {
    let Some(item) = doc.get(list) else {
        return Vec::new();
    };
    let name = |text: Option<&str>| text.map(str::to_string);
    if let Some(tables) = item.as_array_of_tables() {
        let names = tables.iter().map(|t| name(t.get(key)?.as_str()));
        return names.flatten().collect();
    }
    let entries = item.as_array().into_iter().flatten();
    let names = entries.map(|e| name(e.as_inline_table()?.get(key)?.as_str()));
    names.flatten().collect()
}

fn set(file: &Path, name: &str, value: Option<Value>) -> Result<()> {
    let known = SETTINGS.iter().find(|(known, _)| *known == name);
    let (_, kind) = known.with_context(|| format!("there is no setting {name}"))?;
    let value = value.map(|value| to_toml(kind, &value)).transpose();
    let value = value.with_context(|| format!("this does not work for {name}"))?;
    put(file, name, value)
}

fn put(file: &Path, name: &str, value: Option<toml_edit::Value>) -> Result<()> {
    let mut doc = read(file)?;
    let (table, key) = match name.split_once('.') {
        Some((table, key)) => {
            if value.is_none() && doc.get(table).is_none() {
                return Ok(());
            }
            let table = doc.entry(table).or_insert(Item::Table(Table::new()));
            let table = table.as_table_like_mut();
            (table.context("the file has something else there")?, key)
        }
        None => (doc.as_table_mut() as &mut dyn toml_edit::TableLike, name),
    };
    match value {
        None => {
            table.remove(key);
        }
        Some(mut new) => match table.get_mut(key).and_then(Item::as_value_mut) {
            // A comment after the value belongs to the setting.
            Some(old) => {
                *new.decor_mut() = old.decor().clone();
                *old = new;
            }
            None => {
                table.insert(key, Item::Value(new));
            }
        },
    }
    write_file(file, &doc.to_string(), false)
}

fn to_toml(kind: &Kind, value: &Value) -> Result<toml_edit::Value> {
    let text = || {
        value
            .as_str()
            .map(str::trim)
            .filter(|text| !text.is_empty())
    };
    Ok(match kind {
        Kind::Switch => value.as_bool().context("it is on or off")?.into(),
        Kind::Money => {
            let amount = value.as_f64().filter(|amount| *amount > 0.0);
            amount.context("it is an amount above 0")?.into()
        }
        Kind::Count => {
            let count = value.as_i64().filter(|count| *count > 0);
            count.context("it is a whole number above 0")?.into()
        }
        Kind::Text => text().context("it cannot be empty")?.into(),
        Kind::OneOf(choices) => match text() {
            Some(text) if choices.contains(&text) => text.into(),
            _ => bail!("it is one of {}", choices.join(", ")),
        },
        Kind::List => {
            let list = value.as_array().context("it is a list")?;
            let entries = list.iter().filter_map(Value::as_str).map(str::trim);
            let entries: Array = entries.filter(|entry| !entry.is_empty()).collect();
            entries.into()
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn file(text: &str) -> (tempfile::TempDir, PathBuf) {
        let folder = tempfile::tempdir().unwrap();
        let file = folder.path().join("kestrel.toml");
        std::fs::write(&file, text).unwrap();
        (folder, file)
    }

    #[test]
    fn a_change_keeps_the_rest_of_the_file() {
        let (_folder, file) = file(
            "# mine\nmax_steps = 5 # few\nverify = true\n\n[router]\nfast_model = \"a/b\"\n\n[profiles.x]\nmodel = \"y\"\n",
        );
        set(&file, "max_steps", Some(json!(9))).unwrap();
        set(&file, "verify", None).unwrap();
        set(&file, "web", Some(json!(true))).unwrap();
        set(&file, "router.fallback_models", Some(json!(["c/d", " "]))).unwrap();
        set(&file, "router.fast_model", None).unwrap();
        let text = std::fs::read_to_string(&file).unwrap();
        assert_eq!(
            text,
            "# mine\nmax_steps = 9 # few\nweb = true\n\n[router]\nfallback_models = [\"c/d\"]\n\n[profiles.x]\nmodel = \"y\"\n"
        );
    }

    #[test]
    fn every_setting_is_one_that_kestrel_reads() {
        for (name, kind) in SETTINGS {
            let (_folder, file) = file("");
            let value = match kind {
                Kind::Switch => json!(true),
                Kind::Money => json!(2.5),
                Kind::Count => json!(7),
                Kind::Text => json!("openai/some-model"),
                Kind::List => json!(["one"]),
                Kind::OneOf(choices) => json!(choices.last()),
            };
            set(&file, name, Some(value.clone())).unwrap();
            let text = std::fs::read_to_string(&file).unwrap();
            let project = tempfile::tempdir().unwrap();
            let config = HarnessConfig::load_with_trust(
                Some(&file),
                project.path(),
                &kestrel::trust::WorkspaceTrust::default(),
            );
            let config = config.unwrap_or_else(|e| panic!("{text}: {e:#}"));
            let unknown = &config.unknown_settings;
            assert!(!unknown.iter().any(|u| u.contains(name)), "{unknown:?}");
            let now = serde_json::to_value(&config).unwrap();
            let pointer = format!("/{}", name.replace('.', "/"));
            assert_eq!(now.pointer(&pointer), Some(&value), "{text}");
        }
    }

    #[test]
    fn wrong_values_change_nothing() {
        let (_folder, file) = file("max_steps = 5\n");
        for (name, value) in [
            ("max_steps", json!(-1)),
            ("max_steps", json!("many")),
            ("max_cost_usd", json!(0)),
            ("sandbox_mode", json!("weak")),
            ("web", json!("yes")),
            ("hooks", json!("rm")),
            ("default_model", json!("  ")),
        ] {
            assert!(set(&file, name, Some(value)).is_err(), "{name}");
        }
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "max_steps = 5\n");
    }

    #[test]
    fn a_file_with_a_mistake_is_not_overwritten() {
        let (_folder, file) = file("max_steps = \n");
        assert!(set(&file, "web", Some(json!(true))).is_err());
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "max_steps = \n");
    }

    #[test]
    fn servers_are_an_address_or_a_command() {
        let web = server("a", " https://x.test/mcp ", BTreeMap::new(), None).unwrap();
        assert_eq!(web.url.as_deref(), Some("https://x.test/mcp"));
        let own = server(
            "b",
            r#"npx -y "my server" C:\dir ''"#,
            BTreeMap::new(),
            None,
        )
        .unwrap();
        assert_eq!(own.command.as_deref(), Some("npx"));
        assert_eq!(own.args, ["-y", "my server", r"C:\dir", ""]);
        assert!(server("b", "npx 'open", BTreeMap::new(), None).is_err());
        assert!(server("b", "  ", BTreeMap::new(), None).is_err());
        assert!(server("two words", "npx", BTreeMap::new(), None).is_err());
    }
}
