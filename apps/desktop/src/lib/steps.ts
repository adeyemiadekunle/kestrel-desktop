/** What Kestrel did between two things that it said, on one line. */
import { type ChatItem, describeStep } from "./desk";

type Step = Extract<ChatItem, { kind: "step" }>;
/** What Kestrel does, and not what it says. */
export type Work = Extract<ChatItem, { kind: "step" | "thinking" | "helper" }>;
export type Part = { kind: "work"; id: number; items: Work[] } | Exclude<ChatItem, Work>;

/** Puts steps together that follow each other. */
export function partsOf(items: ChatItem[]): Part[] {
  const parts: Part[] = [];
  for (const item of items) {
    if (item.kind !== "step" && item.kind !== "thinking" && item.kind !== "helper") {
      parts.push(item);
      continue;
    }
    if (item.kind === "thinking" && !item.text.trim()) continue;
    const last = parts.at(-1);
    if (last?.kind === "work") last.items.push(item);
    else parts.push({ kind: "work", id: item.id, items: [item] });
  }
  return parts;
}

/** Something the user said, or everything that Kestrel did until the user said more. */
export type Run = {
  id: number;
  own?: Extract<ChatItem, { kind: "user" }>;
  work: ChatItem[];
  /** When its work began and ended. Missing if that is not known, or not over. */
  from?: number;
  to?: number;
};

export function groupRuns(items: ChatItem[], running: boolean): Run[] {
  const runs: Run[] = [];
  for (const item of items) {
    const last = runs.at(-1);
    if (item.kind === "user") {
      // The model goes on with what the user said meanwhile.
      if (last && !last.own && item.steer === "seen") last.to ??= item.at;
      runs.push({ id: item.id, own: item, work: [] });
    } else if (last && !last.own) {
      last.work.push(item);
      last.to = item.until ?? last.to;
    } else {
      runs.push({ id: item.id, work: [item], from: last?.own?.at, to: item.until });
    }
  }
  // The bird needs a place.
  if (running && (runs.length === 0 || runs.at(-1)?.own)) runs.push({ id: 0, work: [] });
  return runs;
}

/** The time between two moments, if both are known. */
export function timeBetween(from?: number, to?: number): number | undefined {
  return from === undefined || to === undefined ? undefined : Math.max(0, to - from);
}

/**
 * How long each block of steps took, with the time in which the model was thinking: until Kestrel
 * said something, or the turn ended. The first one begins with the turn.
 */
export function workTimes(parts: Part[], { from, to }: Pick<Run, "from" | "to">): Map<number, number> {
  const times = new Map<number, number>();
  const startOf = (part: Part) => (part.kind === "work" ? part.items[0].at : part.at);
  for (const [index, part] of parts.entries()) {
    if (part.kind !== "work") continue;
    const next = parts.slice(index + 1).map(startOf).find((at) => at !== undefined);
    const time = timeBetween(index === 0 ? from : startOf(part), next ?? to);
    if (time !== undefined) times.set(part.id, time);
  }
  return times;
}

export interface Summary {
  /** Empty if nothing is done yet. */
  text: string;
  /** Missing if a step does not say how many lines it changed. */
  changed?: { added: number; removed: number };
  failed: number;
}

const some = (one: string, more: string) => (n: number) => (n === 1 ? one : more.replace("#", String(n)));
const always = (text: string) => () => text;
const FILES = some("edited a file", "edited # files");
const COMMANDS = some("ran a command", "ran # commands");
const HELPERS = some("asked a helper", "asked # helpers");
const WORDS: Record<string, (n: number) => string> = {
  read_file: some("read a file", "read # files"),
  list_dir: some("looked into a folder", "looked into # folders"),
  write_file: FILES,
  edit_file: FILES,
  apply_patch: FILES,
  bash: COMMANDS,
  code_execute: COMMANDS,
  task_start: some("started a command in the background", "started # commands in the background"),
  grep_search: always("searched the code"),
  glob_files: always("searched the code"),
  web_search: always("searched the web"),
  web_fetch: some("opened a page", "opened # pages"),
  subagent: HELPERS,
  subagents_parallel: always("asked several helpers"),
  skill_load: some("loaded a skill", "loaded # skills"),
  memory_save: always("remembered something"),
  check_edits: always("checked the changes"),
};

/** Says in a few words what the steps were. Steps that still run are left out. */
export function summarize(items: Work[], root = ""): Summary {
  const steps = items.filter((item): item is Step => item.kind === "step" && item.status !== "running");
  const failed = steps.filter((step) => step.status === "error").length;
  const kinds = new Map<string, { words: (n: number) => string; things: Set<string> }>();
  const files = new Set<string>();
  let changed: Summary["changed"] = { added: 0, removed: 0 };
  steps.forEach((step, index) => {
    const isEdit = WORDS[step.name] === FILES;
    // It changed nothing.
    if (isEdit && step.status === "error") return;
    const { verb, target } = describeStep(step.name, step.args, step.status, root);
    const server = step.name.match(/^mcp__(.+?)__/)?.[1];
    const words =
      WORDS[step.name] ??
      always(server ? `used ${server}` : `${verb[0].toLowerCase()}${verb.slice(1)}`);
    const key = WORDS[step.name] ? words(1) : words(0);
    const kind = kinds.get(key) ?? { words, things: new Set() };
    kinds.set(key, kind);
    if (isEdit) {
      const edit = editOf(step, target);
      for (const file of edit.files) {
        files.add(file);
        kind.things.add(file);
      }
      changed =
        changed && edit.lines
          ? { added: changed.added + edit.lines.added, removed: changed.removed + edit.lines.removed }
          : undefined;
    } else {
      // The same file read twice is one file, but a command that ran twice ran twice.
      kind.things.add(step.name === "read_file" || step.name === "list_dir" ? target : `${index}`);
    }
  });
  const texts = [...kinds.values()].map(({ words, things }) =>
    words === FILES && files.size === 1 ? `edited ${nameOf([...files][0])}` : words(things.size),
  );
  if (texts.length === 0) {
    if (failed > 0) return { text: some("A step", "# steps")(failed), failed };
    const helpers = items.filter((item) => item.kind === "helper").length;
    if (helpers > 0) return { text: capital(HELPERS(helpers)), failed };
    const hasThought = items.some((item) => item.kind === "thinking" && !item.open);
    return { text: hasThought ? "Thought about it" : "", failed };
  }
  return { text: capital(texts.join(", ")), changed: files.size > 0 ? changed : undefined, failed };
}

function nameOf(path: string): string {
  return path.slice(Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1);
}

function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The files that a step changed, and how many lines if it says so. */
function editOf({ name, args }: Step, target: string): { files: string[]; lines?: Summary["changed"] } {
  if (name === "apply_patch") {
    const lines = String(args.patch ?? "").split("\n");
    const files = lines.flatMap((line) => {
      const [, path] = line.match(/^(?:\+\+\+ (?:b\/)?|\*\*\* (?:Add|Update|Delete) File: )(.+)$/) ?? [];
      return path && path !== "/dev/null" ? [path.trim()] : [];
    });
    const count = (sign: string) =>
      lines.filter((line) => line.startsWith(sign) && !line.startsWith(sign.repeat(3))).length;
    return { files: files.length > 0 ? files : ["files"], lines: { added: count("+"), removed: count("-") } };
  }
  const { old_string: before, new_string: after, replace_all: isEverywhere } = args;
  // How often it was replaced, or what was in the file before, is not known here.
  if (typeof before !== "string" || typeof after !== "string" || isEverywhere) return { files: [target] };
  return { files: [target], lines: countEdit(before, after) };
}

/** How many lines are new and gone, without those around the change that stay as they were. */
export function countEdit(before: string, after: string): { added: number; removed: number } {
  const old = before === "" ? [] : before.split("\n");
  const now = after === "" ? [] : after.split("\n");
  let start = 0;
  while (start < old.length && start < now.length && old[start] === now[start]) start += 1;
  let end = 0;
  const most = Math.min(old.length, now.length) - start;
  while (end < most && old[old.length - 1 - end] === now[now.length - 1 - end]) end += 1;
  return { added: now.length - start - end, removed: old.length - start - end };
}

export interface TurnFileChange {
  path: string;
  added: number;
  removed: number;
}

/**
 * Aggregates every edited/written file within a single turn for the checkpoint card. An edit that
 * still waits for the user's answer has not changed anything.
 */
export function turnFileChanges(items: ChatItem[], root = ""): TurnFileChange[] {
  const byPath = new Map<string, TurnFileChange>();
  for (const item of items) {
    if (item.kind !== "step" || item.status !== "ok") continue;
    if (item.name !== "edit_file" && item.name !== "write_file" && item.name !== "apply_patch") {
      continue;
    }
    const { target } = describeStep(item.name, item.args, item.status, root);
    const edit = editOf(item, target);
    const perFileAdded = edit.lines?.added ?? 0;
    const perFileRemoved = edit.lines?.removed ?? 0;
    for (const file of edit.files) {
      if (!file || file === "files") continue;
      const clean = file.replace(/\\/g, "/");
      const prev = byPath.get(clean) ?? { path: clean, added: 0, removed: 0 };
      if (item.name === "write_file" && typeof item.args.content === "string") {
        const lines = item.args.content === "" ? 0 : item.args.content.split("\n").length;
        prev.added += lines;
      } else {
        prev.added += perFileAdded;
        prev.removed += perFileRemoved;
      }
      byPath.set(clean, prev);
    }
  }
  return [...byPath.values()];
}

export type PlanStepStatus = "pending" | "in_progress" | "done" | "skipped";

export interface PlanStep {
  title: string;
  status: PlanStepStatus;
}

/** Parses `steps` from a `task_plan` tool call's arguments. */
export function parsePlanSteps(args: Record<string, unknown>): PlanStep[] {
  if (!Array.isArray(args.steps)) return [];
  const out: PlanStep[] = [];
  for (const raw of args.steps) {
    if (typeof raw !== "object" || raw === null) continue;
    const rec = raw as Record<string, unknown>;
    const title = typeof rec.title === "string" ? rec.title.trim() : "";
    if (!title) continue;
    const s = String(rec.status ?? "pending");
    const status: PlanStepStatus =
      s === "done" || s === "in_progress" || s === "skipped" ? s : "pending";
    out.push({ title, status });
  }
  return out;
}

/** Returns the latest active `task_plan` or `exit_plan_mode` checklist from the session's items. */
export function latestPlan(items: ChatItem[]): PlanStep[] {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    if (
      item.kind === "step" &&
      (item.name === "task_plan" || item.name === "exit_plan_mode") &&
      item.status !== "error"
    ) {
      const steps = parsePlanSteps(item.args);
      if (steps.length > 0) return steps;
    }
  }
  return [];
}

export interface AnsweredQuestion {
  question: string;
  answer: string | null;
}

/** Extracts answered `ask_user` question/answer pairs from a turn's completed tool steps. */
export function answeredQuestions(items: ChatItem[]): AnsweredQuestion[] {
  const out: AnsweredQuestion[] = [];
  for (const item of items) {
    if (item.kind !== "step" || item.name !== "ask_user" || item.status !== "ok") continue;
    const rawOut = item.output ?? "";
    const parsedFromOut = parseQaOutput(rawOut);
    if (parsedFromOut.length > 0) {
      out.push(...parsedFromOut);
      continue;
    }
    const q = typeof item.args.question === "string" ? item.args.question.trim() : "";
    if (!q) continue;
    const ansMatch = rawOut.match(/The user answered:\s*(.+)/);
    out.push({ question: q, answer: ansMatch ? ansMatch[1].trim() : null });
  }
  return out;
}

function parseQaOutput(output: string): AnsweredQuestion[] {
  const lines = output.split(/\r?\n/);
  const pairs: AnsweredQuestion[] = [];
  let currentQ: string | null = null;
  for (const line of lines) {
    const qMatch = line.match(/^\s*(?:\d+\.\s*)?Question:\s*(.+)$/);
    if (qMatch) {
      currentQ = qMatch[1].trim();
      continue;
    }
    if (currentQ !== null) {
      const aMatch = line.match(/^\s*The user answered:\s*(.+)$/);
      if (aMatch) {
        pairs.push({ question: currentQ, answer: aMatch[1].trim() });
        currentQ = null;
        continue;
      }
      if (/The user gave no answer/i.test(line)) {
        pairs.push({ question: currentQ, answer: null });
        currentQ = null;
      }
    }
  }
  return pairs;
}
