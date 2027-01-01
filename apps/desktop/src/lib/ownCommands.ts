import type { CommandSummary, InspectorSnapshot } from "../types";
import type { ChatItem } from "./desk";
import { asRecord } from "./desk";

/** The commands that the app itself carries out. They have the names of those in the terminal. */
const OWN = {
  diff: "Show what has changed",
  undo: "Take back the file changes of the last turn",
  redo: "Bring back what was undone last",
  compact: "Summarize older messages, with what to keep after it",
  model: "Choose the model",
  mode: "Choose what Kestrel may do without asking",
  thinking: "Choose how much the model thinks",
  image: "Attach an image",
  copy: "Copy the last reply, or its last code with “code” after it",
  plan: "Show the plan for this task",
  tasks: "Show the commands in the background",
  tokens: "Show what fills the context",
  usage: "Show what it costs",
  limit: "Set a cost limit per session",
  clear: "Start a new session",
  resume: "Find an earlier session",
  rewind: "Go back to before your last message",
  fork: "Go on in a copy of this session",
  rename: "Give this session a name",
  pin: "Keep this session at the top, or no longer",
  archive: "Take this session out of the list",
  export: "Save the conversation as a file",
  "add-dir": "Work in another folder too",
  "remove-dir": "Leave a folder that you added",
  memory: "Show what Kestrel remembers",
  skills: "Show the skills",
  plugins: "Show plugins and MCP servers",
  agents: "Show the subagents that are set up",
  models: "Show the models and their providers",
  login: "Connect a provider",
  theme: "Choose light or dark",
} as const;

export type OwnCommandName = keyof typeof OWN;

export interface OwnCommand {
  name: OwnCommandName;
  /** What follows the name. */
  argument: string;
}

/** Other names for the same. */
const ALSO: Record<string, OwnCommandName> = { sessions: "resume" };

/** The command of the app that this message is, if it is one. */
export function ownCommand(text: string): OwnCommand | null {
  const [, typed, argument] = text.trim().match(/^\/([\w-]+)(?:\s+([\s\S]*))?$/) ?? [];
  if (!typed) return null;
  const name = ALSO[typed] ?? typed;
  return Object.hasOwn(OWN, name) ? { name: name as OwnCommandName, argument: argument ?? "" } : null;
}

/** All that can follow a `/`: what starts work first, and then what the app does. */
export function allCommands(
  details: Pick<InspectorSnapshot, "commands" | "skills"> | null,
): CommandSummary[] {
  const own = Object.entries(OWN).map(([name, description]) => ({ name, description, source: "app" }));
  const known = new Set<string>(Object.keys(OWN));
  const skills = (details?.skills ?? []).map((skill) => ({ ...skill, isSkill: true }));
  const started = [...(details?.commands ?? []), ...skills].filter(({ name }) => {
    const isNew = !known.has(name);
    known.add(name);
    return isNew;
  });
  return [...started, ...own];
}

/** What `/copy` copies, or null if there is no such thing. */
export function lastReply(items: ChatItem[], onlyCode: boolean): string | null {
  const reply = items.findLast((item) => item.kind === "text");
  if (!reply || !onlyCode) return reply?.text ?? null;
  const blocks = [...reply.text.matchAll(/^```[^\n]*\n([\s\S]*?)^```/gm)];
  return blocks.at(-1)?.[1].replace(/\n$/, "") ?? null;
}

const SIGNS: Record<string, string> = { done: "✓", in_progress: "→", skipped: "–" };

/** The steps that Kestrel has noted for itself, as it changed them last. */
export function lastPlan(items: ChatItem[]): string | null {
  const plan = items.findLast((item) => item.kind === "step" && item.name === "task_plan");
  const steps = plan?.kind === "step" && Array.isArray(plan.args.steps) ? plan.args.steps : [];
  const lines = steps.map(asRecord).map((step) => `${SIGNS[String(step.status)] ?? "○"} ${step.title}`);
  return lines.length > 0 ? lines.join("\n") : null;
}
