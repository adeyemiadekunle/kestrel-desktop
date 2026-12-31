import type { ThemeMode } from "@kestrel-code/ui/core";
import { Badge, Button, Select, Switch, ThemeToggle } from "@kestrel-code/ui/react";
import { ChevronDown, ChevronRight } from "lucide-react";
import React, { useCallback, useEffect, useState } from "react";
import { MODE_DESCRIPTIONS, MODES } from "../../lib/names";
import { SANDBOXES } from "../../lib/settings";
import { api, pickFolderFor } from "../../lib/tauri";
import { type UpdaterController, updaterSummary } from "../../lib/updater";
import type { RuleAction, SessionListItem, SettingsView } from "../../types";
import {
  asText,
  ChoiceField,
  Group,
  Line,
  ListField,
  type PanelProps,
  Row,
  Rows,
  SwitchField,
  TextField,
} from "./parts";

const LEVELS = [
  { value: "", label: "Automatic" },
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "xhigh", label: "Very high" },
  { value: "max", label: "Max" },
];

export function General(
  props: PanelProps & {
    theme: ThemeMode;
    onTheme: (theme: ThemeMode) => void;
    updater: UpdaterController;
    isAnySessionRunning: boolean;
  },
) {
  const [isOpen, setIsOpen] = useState(false);
  const [confirmInstall, setConfirmInstall] = useState(false);
  const Chevron = isOpen ? ChevronDown : ChevronRight;
  const { updater, isAnySessionRunning } = props;
  const isUpdating =
    updater.state.status === "checking" ||
    updater.state.status === "downloading" ||
    updater.state.status === "installing";
  return (
    <>
      <Group>
        <Line label="Theme">
          <ThemeToggle mode={props.theme} onChange={props.onTheme} />
        </Line>
      </Group>
      <Group title="Updates">
        <Line
          label="Check for updates automatically"
          about="Checks signed releases on GitHub without sending telemetry."
        >
          <Switch checked={updater.autoCheck} onChange={updater.setAutoCheck} />
        </Line>
        <Line label="Kestrel Desktop" about={updaterSummary(updater.state)}>
          {updater.state.status === "available" ? (
            confirmInstall ? (
              <div className="flex items-center gap-1.5">
                <Button size="sm" variant="ghost" onClick={() => setConfirmInstall(false)}>
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={isAnySessionRunning}
                  onClick={() => {
                    setConfirmInstall(false);
                    void updater.installNow();
                  }}
                >
                  Confirm restart
                </Button>
              </div>
            ) : (
              <Button
                variant="primary"
                size="sm"
                disabled={isAnySessionRunning}
                title={
                  isAnySessionRunning
                    ? "Wait for Kestrel and background tasks to finish before updating"
                    : "Download, install, and restart Kestrel Desktop"
                }
                onClick={() => setConfirmInstall(true)}
              >
                Update &amp; restart
              </Button>
            )
          ) : (
            <Button size="sm" disabled={isUpdating} onClick={() => void updater.checkNow()}>
              {updater.state.status === "checking"
                ? "Checking…"
                : updater.state.status === "downloading"
                  ? "Downloading…"
                  : updater.state.status === "installing"
                    ? "Restarting…"
                    : "Check now"}
            </Button>
          )}
        </Line>
        {updater.state.status === "available" && updater.state.notes && (
          <div className="mt-2 max-h-36 overflow-y-auto rounded-md border border-k-border bg-k-surface px-3 py-2 text-k-small text-k-muted whitespace-pre-wrap can-select">
            {updater.state.notes}
          </div>
        )}
        {confirmInstall && (
          <p className="mt-1.5 text-k-small text-k-muted">
            Installing v{updater.state.version} will restart Kestrel Desktop. Unsent drafts will be cleared.
          </p>
        )}
        {updater.state.status === "error" && updater.state.error && (
          <div role="alert" className="k-notice k-notice-bad mt-2">
            <p className="can-select">{updater.state.error}</p>
          </div>
        )}
      </Group>
      <Group>
        <ChoiceField {...props} name="default_mode" label="Permissions" options={MODES} />
        <p className="-mt-1 mb-2 text-k-small text-k-muted">
          {MODE_DESCRIPTIONS[String(props.view.values.default_mode.now ?? "interactive") as keyof typeof MODE_DESCRIPTIONS] ?? ""}
        </p>
        <ChoiceField {...props} name="thinking_level" label="Thinking" options={LEVELS} />
        <TextField {...props} name="max_cost_usd" label="Cost limit per session ($)" usual="None" isNumber />
        <TextField {...props} name="max_cost_usd_per_day" label="Daily cost limit ($)" usual="None" isNumber />
        <TextField {...props} name="max_cost_usd_per_month" label="Monthly cost limit ($)" usual="None" isNumber />
      </Group>
      <Group>
        <SwitchField {...props} name="verify" label="Check edited code" />
        <TextField {...props} name="verify_command" label="Check command" usual="Automatic" />
      </Group>
      <button
        type="button"
        className="k-row -ml-2 w-auto! self-start text-k-muted!"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
      >
        <Chevron size={14} />
        Advanced
      </button>
      {isOpen && (
        <>
          <TextField
            {...props}
            name="max_steps"
            label="Steps per turn"
            usual={asText(props.view.values.max_steps.usual)}
            isNumber
          />
          <TextField {...props} name="compact_at_tokens" label="Summarize at (tokens)" usual="Automatic" isNumber />
          <SwitchField {...props} name="pre_compact" label="Compact proactively between turns" />
          <SwitchField {...props} name="cached_summaries" label="Cheaper summaries" />
          <SwitchField {...props} name="long_cache" label="Keep Claude’s cache for an hour" />
        </>
      )}
    </>
  );
}

const ACTIONS: Array<{ value: RuleAction; label: string }> = [
  { value: "allow", label: "Allow" },
  { value: "ask", label: "Ask" },
  { value: "deny", label: "Deny" },
];

export function Permissions(props: PanelProps) {
  const { view, change, projectName, isBusy } = props;
  const [command, setCommand] = useState("");
  const [action, setAction] = useState<RuleAction>("allow");
  const [everywhere, setEverywhere] = useState(false);
  const [network, setNetwork] = useState(false);
  const addFolder = async () => {
    const folder = await props.work(() => pickFolderFor(props.workspace, "Add a folder"));
    if (folder) await change({ type: "addFolder", folder });
  };
  return (
    <>
      <Group title="Commands">
        <Rows>
          {view.rules.map((rule) => (
            <Row
              key={`${rule.command} ${rule.everywhere}`}
              title={<code>{rule.command}</code>}
              about={rule.everywhere ? "All projects" : projectName}
              badge={
                <>
                  {rule.network && <Badge>network</Badge>}
                  <Badge tone={rule.action === "deny" ? "bad" : rule.action === "allow" ? "good" : "slate"}>
                    {ACTIONS.find((a) => a.value === rule.action)?.label.toLowerCase()}
                  </Badge>
                </>
              }
              onRemove={
                rule.isOwn ? () => change({ type: "removeRule", command: rule.command }) : undefined
              }
            />
          ))}
        </Rows>
        <form
          className="mt-3 flex flex-col gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await change({ type: "addRule", command, action, network, everywhere })) setCommand("");
          }}
        >
          <div className="flex gap-2">
            <input
              className="k-field font-k-mono"
              aria-label="Command"
              placeholder="npm install *"
              spellCheck={false}
              value={command}
              onChange={(e) => setCommand(e.target.value)}
            />
            <Select
              label="What happens with it"
              size="md"
              variant="secondary"
              className="shrink-0"
              value={action}
              options={ACTIONS}
              onChange={(value) => setAction(value as RuleAction)}
            />
            <Button type="submit" disabled={isBusy || !command.trim()}>
              Add
            </Button>
          </div>
          <div className="flex gap-6">
            <Check label="All projects" checked={everywhere} onChange={setEverywhere} />
            {action === "allow" && <Check label="Network" checked={network} onChange={setNetwork} />}
          </div>
        </form>
      </Group>
      <Group title="Folders">
        <Rows>
          {view.folders.map(({ path, everywhere, isOwn }) => (
            <Row
              key={`${path} ${everywhere}`}
              title={path}
              about={everywhere ? "All projects" : projectName}
              onRemove={
                isOwn ? () => change({ type: "removeFolder", folder: path, everywhere }) : undefined
              }
            />
          ))}
        </Rows>
        <Button className="mt-2 self-start" disabled={isBusy} onClick={() => void addFolder()}>
          Add folder
        </Button>
      </Group>
      <Group title="Sandbox">
        <ChoiceField
          {...props}
          name="sandbox_mode"
          label="Run commands in a sandbox"
          options={SANDBOXES.map((option) =>
            option.value === "auto" && !view.sandboxAvailable
              ? { ...option, label: "On (unavailable here)" }
              : option,
          )}
        />
        {!view.sandboxAvailable && view.sandboxNote && view.values.sandbox_mode.now !== "none" && (
          <p className="k-notice k-notice-signal my-3">{view.sandboxNote}</p>
        )}
        {view.values.sandbox_mode.now === "none" && (
          <p className="k-notice k-notice-bad my-3">
            Commands can read and change everything that you can, including your keys.
          </p>
        )}
        <SwitchField {...props} name="sandbox_localhost" label="Local servers" />
        <ListField {...props} name="sandbox_writable" label="More folders to write to" example="~/.gradle" />
        <ListField {...props} name="sandbox_readable" label="Key folders to read" example="~/.ssh" />
      </Group>
      <Group title="Web">
        <SwitchField {...props} name="web" label="Web access" />
        <ChoiceField
          {...props}
          name="web_search"
          label="Search"
          options={[
            { value: "auto", label: "Automatic" },
            { value: "brave", label: "Brave" },
            { value: "off", label: "Off" },
          ]}
        />
        <SwitchField {...props} name="browser" label="Test web apps in a browser" />
        <ListField {...props} name="web_hosts" label="Sites to open without asking" example={"docs.rs\n*.python.org"} />
      </Group>
    </>
  );
}

export function Skills(props: PanelProps) {
  const { view } = props;
  const added = view.skills.filter((skill) => skill.source !== null);
  return (
    <>
      <Group title="Built-in">
        <SwitchField {...props} name="builtin_skills" label="Use built-in skills" />
        <SkillRows {...props} skills={view.skills.filter((skill) => skill.source === null)} />
      </Group>
      {added.length > 0 && (
        <Group title="Added">
          <SkillRows {...props} skills={added} />
        </Group>
      )}
    </>
  );
}

function SkillRows({ skills, change, isBusy }: PanelProps & { skills: SettingsView["skills"] }) {
  return (
    <Rows>
      {skills.map((skill) => (
        <Row
          key={skill.name}
          title={skill.name}
          about={skill.description}
          badge={skill.source && <Badge>{skill.source}</Badge>}
          actions={
            <Switch
              label={`Use ${skill.name}`}
              checked={skill.isOn}
              disabled={isBusy || skill.isFixed}
              onChange={(on) => void change({ type: "turnSkill", name: skill.name, on })}
            />
          }
        />
      ))}
    </Rows>
  );
}

export function Memory({ view, change, isBusy, projectName }: PanelProps) {
  const [text, setText] = useState("");
  const [everywhere, setEverywhere] = useState(false);
  return (
    <>
      <form
        className="mb-3 flex flex-col gap-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await change({ type: "addMemory", text, everywhere })) setText("");
        }}
      >
        <div className="flex gap-2">
          <input
            className="k-field"
            aria-label="Something to remember"
            placeholder="We write tests with pytest"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <Button type="submit" disabled={isBusy || !text.trim()}>
            Add
          </Button>
        </div>
        <Check label="All projects" checked={everywhere} onChange={setEverywhere} />
      </form>
      {view.memories.length > 0 ? (
        <Rows>
          {view.memories.map((memory) => (
            <Row
              key={memory.id}
              title={memory.text}
              about={memory.everywhere ? "All projects" : projectName}
              onRemove={() => change({ type: "removeMemory", id: memory.id })}
            />
          ))}
        </Rows>
      ) : (
        <p className="pt-2 text-k-ui text-k-muted">
          No saved memories yet. Add project conventions or preferences Kestrel should remember.
        </p>
      )}
    </>
  );
}

const KINDS = { hook: "Hook", tool: "Tool", helper: "Helper" };

export function Data(props: PanelProps & { onSessions: () => void }) {
  const { view, workspace, work, isBusy, onSessions } = props;
  const [archived, setArchived] = useState<SessionListItem[]>([]);
  const read = useCallback(() => {
    api.archivedSessions(workspace).then(setArchived, () => {});
  }, [workspace]);
  useEffect(read, [read]);
  const change = async (act: () => Promise<void>) => {
    const isDone = await work(() => act().then(() => true));
    read();
    onSessions();
    return isDone ?? false;
  };
  const show = (what: "settings" | "sessions") => (
    <Button size="sm" onClick={() => void work(() => api.showInFolder(workspace, what))}>
      Show
    </Button>
  );
  return (
    <>
      <Line label="Sessions">{show("sessions")}</Line>
      <Line label="Settings file" about={view.file}>
        {show("settings")}
      </Line>
      <SwitchField {...props} name="usage_log" label="Cost history" />
      {archived.length > 0 && (
        <div className="mt-8">
          <Group title="Archived sessions">
            <Rows>
              {archived.map(({ id, title, modifiedAt }) => (
                <Row
                  key={id}
                  title={title}
                  about={new Date(modifiedAt * 1000).toLocaleDateString()}
                  actions={
                    <Button
                      size="sm"
                      disabled={isBusy}
                      onClick={() => void change(() => api.archiveSession(workspace, id, false))}
                    >
                      Restore
                    </Button>
                  }
                  removing="Delete"
                  onRemove={() => change(() => api.deleteSession(workspace, id))}
                />
              ))}
            </Rows>
          </Group>
        </div>
      )}
      {view.others.length > 0 && (
        <div className="mt-8">
          <Group title="From the settings file">
            <Rows>
              {view.others.map((other, index) => (
                <Row
                  key={index}
                  title={other.name}
                  about={other.about}
                  badge={<Badge>{KINDS[other.kind]}</Badge>}
                />
              ))}
            </Rows>
          </Group>
        </div>
      )}
      {view.administrator.length > 0 && (
        <div className="mt-8">
          <Group title="Set by your administrator">
            {view.administrator.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </Group>
        </div>
      )}
    </>
  );
}

function Check({ label, checked, onChange }: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex w-fit items-center gap-2">
      <input
        type="checkbox"
        className="accent-k-slate"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  );
}
