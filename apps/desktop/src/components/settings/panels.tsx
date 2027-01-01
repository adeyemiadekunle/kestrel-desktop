import type { ThemeMode } from "@kestrel-code/ui/core";
import { Badge, Button, Select, Switch } from "@kestrel-code/ui/react";
import React, { useCallback, useEffect, useState } from "react";
import { MODE_DESCRIPTIONS, modesWith } from "../../lib/names";
import { SANDBOXES } from "../../lib/settings";
import { api } from "../../lib/tauri";
import { type UpdaterController, updaterSummary } from "../../lib/updater";
import type { PermissionMode, RuleAction, SessionListItem, SettingsView } from "../../types";
import {
  Advanced,
  asText,
  ChoiceField,
  Group,
  Line,
  ListRows,
  type PanelProps,
  Row,
  Rows,
  SwitchField,
  TextField,
} from "./parts";
import { ThemeChoice } from "./ThemeChoice";

const LEVELS = [
  { value: "", label: "Default" },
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
  const [confirmInstall, setConfirmInstall] = useState(false);
  const { updater, isAnySessionRunning } = props;
  const isUpdating =
    updater.state.status === "checking" ||
    updater.state.status === "downloading" ||
    updater.state.status === "installing";
  return (
    <>
      <Group title="Theme">
        <ThemeChoice mode={props.theme} onChange={props.onTheme} />
      </Group>
      <Group title="Updates">
        <Line
          label="Check for updates automatically"
          about="No telemetry is sent."
        >
          <Switch checked={updater.autoCheck} onChange={updater.setAutoCheck} />
        </Line>
        <Line
          label={`Kestrel Desktop ${props.view.appVersion}`}
          about={
            <>
              Built on Kestrel {props.view.kestrelVersion}. <br /> {updaterSummary(updater.state)}
            </>
          }
        >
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
          <div className="mt-2 max-h-36 overflow-y-auto rounded-k-md bg-k-text/5 px-3.5 py-2.5 text-k-small text-k-muted whitespace-pre-wrap can-select">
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
      <Group title="New sessions">
        <ChoiceField {...props} name="thinking_level" label="Thinking" options={LEVELS} />
      </Group>
      <Group title="Cost limits">
        <TextField {...props} name="max_cost_usd" label="Per session ($)" usual="None" isNumber />
        <TextField {...props} name="max_cost_usd_per_day" label="Per day ($)" usual="None" isNumber />
        <TextField {...props} name="max_cost_usd_per_month" label="Per month ($)" usual="None" isNumber />
      </Group>
      <Group title="Checks">
        <SwitchField {...props} name="verify" label="Check edited code" />
        <TextField {...props} name="verify_command" label="Check command" usual="Automatic" />
      </Group>
      <Advanced>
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
      </Advanced>
    </>
  );
}

const ACTIONS: Array<{ value: RuleAction; label: string }> = [
  { value: "allow", label: "Always allow" },
  { value: "ask", label: "Always ask" },
  { value: "deny", label: "Never allow" },
];

const RULE_BADGES = {
  allow: { tone: "good", label: "allowed" },
  ask: { tone: "slate", label: "asks" },
  deny: { tone: "bad", label: "blocked" },
} as const;

export function Permissions(props: PanelProps) {
  const { view } = props;
  const firstMode = String(view.values.default_mode.now ?? "workspace-write") as PermissionMode;
  const hasWeb = view.values.web.now === true;
  return (
    <>
      <Group title="New sessions">
        <ChoiceField
          {...props}
          name="default_mode"
          label="What Kestrel may do"
          about={MODE_DESCRIPTIONS[firstMode]}
          options={modesWith(firstMode)}
        />
        {view.values.sandbox_mode.now === "none" ? (
          <p className="k-notice k-notice-bad my-3">
            The sandbox is off. Commands can read and change everything that you can, including your keys.
          </p>
        ) : (
          !view.sandboxAvailable &&
          view.sandboxNote && <p className="k-notice k-notice-signal my-3">{view.sandboxNote}</p>
        )}
      </Group>
      <Group title="Internet">
        <SwitchField
          {...props}
          name="web"
          label="Read websites and search"
          about="Kestrel asks before it opens a website that you have not allowed."
        />
        {hasWeb && (
          <ListRows
            {...props}
            name="web_hosts"
            label="Allowed websites"
            about="Kestrel opens these without asking."
            entry="Website"
            example="docs.rs or *.python.org"
            adding="Allow a website"
          />
        )}
        <SwitchField
          {...props}
          name="sandbox_localhost"
          label="Local servers"
          about="Commands can open ports, such as for a dev server. They can then also reach other programs on this computer, such as a database."
        />
      </Group>
      <Group title="Commands">
        <Commands {...props} />
      </Group>
      <Advanced>
        <ChoiceField
          {...props}
          name="sandbox_mode"
          label="Sandbox"
          about="Keeps commands inside the project, away from your keys and the internet."
          options={SANDBOXES.map((option) =>
            option.value === "auto" && !view.sandboxAvailable
              ? { ...option, label: "On (unavailable here)" }
              : option,
          )}
        />
        <ListRows
          {...props}
          name="sandbox_writable"
          label="More folders to change"
          about="Commands can also write to these, outside of the project."
          entry="Folder"
          example="~/.gradle"
          adding="Add a folder"
        />
        <ListRows
          {...props}
          name="sandbox_readable"
          label="Key folders to read"
          about="Commands can otherwise not see these."
          entry="Folder"
          example="~/.ssh"
          adding="Add a folder"
        />
        <ChoiceField
          {...props}
          name="web_search"
          label="Web search"
          options={[
            { value: "auto", label: "Automatic" },
            { value: "brave", label: "Brave" },
            { value: "off", label: "Off" },
          ]}
        />
        <SwitchField {...props} name="browser" label="Test web apps in a browser" />
      </Advanced>
    </>
  );
}

/** The commands that the user has decided about for good. */
function Commands({ view, change, projectName, isBusy }: PanelProps) {
  const [isAdding, setIsAdding] = useState(false);
  const [command, setCommand] = useState("");
  const [action, setAction] = useState<RuleAction>("allow");
  const [everywhere, setEverywhere] = useState(false);
  const [network, setNetwork] = useState(false);
  const close = () => {
    setCommand("");
    setIsAdding(false);
  };
  return (
    <>
      <p className="max-w-[62ch] text-k-small text-k-muted">
        Commands have no internet until you allow it. Kestrel asks in the chat when one needs it, and your
        saved answers are listed here.
      </p>
      <Rows>
        {view.rules.map((rule) => (
          <Row
            key={`${rule.command} ${rule.everywhere}`}
            title={
              <code className="line-clamp-2" title={rule.command}>
                {rule.command.trim()}
              </code>
            }
            about={rule.everywhere ? "All projects" : projectName}
            badge={
              <>
                {rule.network && rule.action === "allow" && <Badge>with internet</Badge>}
                <Badge tone={RULE_BADGES[rule.action].tone}>{RULE_BADGES[rule.action].label}</Badge>
              </>
            }
            onRemove={rule.isOwn ? () => change({ type: "removeRule", command: rule.command }) : undefined}
          />
        ))}
      </Rows>
      {isAdding ? (
        <form
          className="mt-3 flex flex-col gap-3 rounded-k-md bg-k-text/5 p-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await change({ type: "addRule", command, action, network, everywhere })) close();
          }}
        >
          <div className="flex gap-2">
            <input
              className="k-field font-k-mono"
              aria-label="Command"
              placeholder="npm install *"
              autoFocus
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
          </div>
          <p className="text-k-small text-k-muted">A * stands for anything that follows.</p>
          <div className="flex gap-6">
            <Check label="In all projects" checked={everywhere} onChange={setEverywhere} />
            {action === "allow" && <Check label="With internet" checked={network} onChange={setNetwork} />}
          </div>
          <div className="flex gap-2">
            <Button type="submit" variant="primary" disabled={isBusy || !command.trim()}>
              Add
            </Button>
            <Button onClick={close}>Cancel</Button>
          </div>
        </form>
      ) : (
        <Button className="mt-3 self-start" onClick={() => setIsAdding(true)}>
          Add a command
        </Button>
      )}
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
