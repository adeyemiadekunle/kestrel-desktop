import { Badge, Button, Dialog, Switch } from "@kestrel-code/ui/react";
import React, { useState } from "react";
import { api, pickFolderFor } from "../../lib/tauri";
import type { FoundSkills, SettingsView } from "../../types";
import { Group, type PanelProps, Row, Rows, SwitchField } from "./parts";

type Skill = SettingsView["skills"][number];

const GROUPS: Array<{ origin: Skill["origin"]; title: string }> = [
  { origin: "user", title: "Your skills" },
  { origin: "project", title: "This project" },
  { origin: "plugin", title: "From plugins and servers" },
  { origin: "builtIn", title: "Built-in" },
];

export function Skills(props: PanelProps) {
  const { view, projectName } = props;
  return (
    <>
      <p className="mb-6 max-w-[62ch] text-k-muted">
        Instructions for one kind of work. Kestrel uses a skill by itself when your message fits it. To start one
        yourself, type <code>/</code> and its name.
      </p>
      <AddSkills {...props} />
      {GROUPS.map(({ origin, title }) => {
        const skills = view.skills.filter((skill) => skill.origin === origin);
        if (skills.length === 0) return null;
        return (
          <Group key={origin} title={origin === "project" ? `Only in ${projectName}` : title}>
            {origin === "builtIn" && (
              <SwitchField {...props} name="builtin_skills" label="Use built-in skills" />
            )}
            <SkillRows {...props} skills={skills} />
          </Group>
        );
      })}
    </>
  );
}

function SkillRows({ skills, change, isBusy }: PanelProps & { skills: Skill[] }) {
  return (
    <Rows>
      {skills.map((skill) => (
        <Row
          key={skill.name}
          title={`/${skill.name}`}
          about={skill.description}
          badge={skill.origin === "builtIn" ? <Badge>Built-in</Badge> : skill.source && <Badge>{skill.source}</Badge>}
          removing="Delete"
          onRemove={
            skill.isOwn
              ? () => change({ type: "removeSkill", name: skill.name, everywhere: skill.origin === "user" })
              : undefined
          }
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

function AddSkills(props: PanelProps) {
  const { workspace, isBusy, work } = props;
  const [isOpen, setIsOpen] = useState(false);
  const [source, setSource] = useState("");
  const [found, setFound] = useState<{ source: string; skills: FoundSkills } | null>(null);
  const look = async (wanted: string) => {
    const skills = await work(() => api.findSkills(workspace, wanted));
    if (skills) setFound({ source: wanted, skills });
  };
  const close = () => {
    setSource("");
    setFound(null);
    setIsOpen(false);
  };
  if (!isOpen) {
    return (
      <Button className="mb-8 self-start" onClick={() => setIsOpen(true)}>
        Add skills
      </Button>
    );
  }
  return (
    <>
      <form
        className="mb-8 flex flex-col gap-3 rounded-k-md bg-k-text/5 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          void look(source.trim());
        }}
      >
        <label className="k-label">
          GitHub repository, web address or folder
          <input
            className="k-field"
            autoComplete="off"
            autoFocus
            spellCheck={false}
            placeholder="owner/repository"
            value={source}
            onChange={(e) => setSource(e.target.value)}
          />
        </label>
        <p className="text-k-small text-k-muted">
          You see what is there before anything is added. Skills made for Claude Code work too.
        </p>
        <div className="flex gap-2">
          <Button type="submit" variant="primary" disabled={isBusy || !source.trim()}>
            {isBusy ? "Looking" : "Find skills"}
          </Button>
          <Button
            disabled={isBusy}
            onClick={async () => {
              const folder = await work(() => pickFolderFor(workspace, "Choose a folder with skills"));
              if (!folder) return;
              setSource(folder);
              await look(folder);
            }}
          >
            Choose a folder
          </Button>
          <Button onClick={close}>Cancel</Button>
        </div>
      </form>
      {found && (
        <ChooseSkills {...props} source={found.source} found={found.skills} onBack={() => setFound(null)} onDone={close} />
      )}
    </>
  );
}

function ChooseSkills({ view, projectName, isBusy, change, source, found, onBack, onDone }: PanelProps & {
  source: string;
  found: FoundSkills;
  onBack: () => void;
  onDone: () => void;
}) {
  const { skills, problems } = found;
  const [chosen, setChosen] = useState(() => new Set(skills.length === 1 ? [skills[0].name] : []));
  const [everywhere, setEverywhere] = useState(true);
  const replaces = (name: string) =>
    view.skills.some(
      (skill) =>
        skill.isOwn && skill.origin === (everywhere ? "user" : "project") && skill.name.toLowerCase() === name,
    );
  const choose = (name: string, isChosen: boolean) => {
    const next = new Set(chosen);
    if (isChosen) next.add(name);
    else next.delete(name);
    setChosen(next);
  };
  const add = async () => {
    const wanted = skills.filter(({ name }) => chosen.has(name)).map(({ name, digest }) => [name, digest]);
    const isAdded = await change({ type: "addSkills", source, chosen: Object.fromEntries(wanted), everywhere });
    // The settings say what went wrong.
    (isAdded ? onDone : onBack)();
  };
  return (
    <Dialog title={skills.length === 1 ? "Add this skill?" : "Which skills do you want?"} onClose={onBack} className="w-[600px]">
      <div className="k-dialog-body flex flex-col gap-4">
        <p className="text-k-muted">
          A skill tells Kestrel what to do, and can bring scripts. Only add skills from people you trust.
        </p>
        <ul className="k-scroll max-h-[min(380px,45vh)] overflow-y-auto">
          {skills.map((skill) => (
            <li key={skill.name} className="setting py-2.5">
              <label className="flex items-start gap-2.5">
                <input
                  type="checkbox"
                  className="mt-1 accent-k-slate"
                  checked={chosen.has(skill.name)}
                  onChange={(e) => choose(skill.name, e.target.checked)}
                />
                <span className="min-w-0 flex-1">
                  <span className="block wrap-anywhere">/{skill.name}</span>
                  <span className="line-clamp-2 text-k-small text-k-muted" title={skill.description}>
                    {skill.description}
                  </span>
                </span>
                {replaces(skill.name) && <Badge tone="warn">Replaces yours</Badge>}
              </label>
              <details className="mt-1 ml-6 text-k-small text-k-muted">
                <summary>
                  {skill.files.length > 0 ? `Read it (and ${skill.files.length} more in its folder)` : "Read it"}
                </summary>
                {skill.files.length > 0 && <p className="can-select mt-1 wrap-anywhere">{skill.files.join(", ")}</p>}
                <pre className="can-select k-scroll mt-1 max-h-60 overflow-auto rounded-k-md bg-k-text/5 p-3 whitespace-pre-wrap">
                  {skill.text}
                </pre>
              </details>
            </li>
          ))}
        </ul>
        {problems.length > 0 && (
          <details className="text-k-small text-k-muted">
            <summary>{problems.length} cannot be added</summary>
            <p className="can-select mt-1 whitespace-pre-wrap">{problems.join("\n")}</p>
          </details>
        )}
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            className="accent-k-slate"
            checked={!everywhere}
            onChange={(e) => setEverywhere(!e.target.checked)}
          />
          Only for {projectName}
        </label>
        <div className="flex justify-end gap-2">
          <Button onClick={onBack}>Cancel</Button>
          <Button variant="primary" disabled={isBusy || chosen.size === 0} onClick={() => void add()}>
            {isBusy ? "Adding" : chosen.size > 1 ? `Add ${chosen.size} skills` : "Add skill"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
