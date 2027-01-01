/**
 * Everything the interface knows, and how each event changes it.
 *
 * Kestrel can work in several sessions at once, so every event belongs to one of them, and none of
 * them changes which one the user looks at. All of this is pure, so that it can be tested.
 */
import { formatTokenCount } from "@kestrel-code/ui/core";
import type {
  ApprovalRequest,
  Delivery,
  HarnessEvent,
  HydratedMessage,
  OpenedSession,
  PromptImage,
  QuestionRequest,
  SessionSnapshot,
} from "../types";
import { isBlank, newDraftKey } from "./drafts";
import { ownPath } from "./places";

export interface HelperToolTrace {
  callId: string;
  name: string;
  title: string;
  args: Record<string, unknown>;
  status: "running" | "ok" | "error";
  output: string;
  durationMs?: number;
}

export type HelperItem = {
  id: number;
  kind: "helper";
  helperId: number;
  /** The one that started it. Without it, that was Kestrel itself. */
  parent?: number;
  /** Which call started it, and which task of that call it has. */
  call?: string;
  role: string;
  input?: string;
  steps: string[];
  traces: HelperToolTrace[];
  thinking: string;
  output: string;
  costUsd?: number;
  done: boolean;
  failed?: boolean;
};

export type ChatItem = {
  id: number;
  /** When it began, on the clock of its turn. Missing if that is not known, as for saved messages. */
  at?: number;
  /** When the turn ended whose last item this is, on the same clock. */
  until?: number;
} & (
  | {
      kind: "user";
      text: string;
      images: PromptImage[];
      /** For a message to a turn that runs: whether the model has it yet. */
      steer?: "waiting" | "seen";
    }
  /** `open` as long as the model still writes it. */
  | { kind: "text"; text: string; open: boolean }
  | { kind: "thinking"; text: string; open: boolean }
  | {
      kind: "step";
      callId: string;
      name: string;
      args: Record<string, unknown>;
      status: "running" | "ok" | "error";
      output: string;
      durationMs?: number;
    }
  | Omit<HelperItem, "id">
  | { kind: "note" | "error"; text: string }
);
type NewItem = ChatItem extends infer Item ? (Item extends ChatItem ? Omit<Item, "id"> : never) : never;

export interface SessionView {
  snapshot: SessionSnapshot;
  items: ChatItem[];
  /** What Kestrel does right now, in its own words. */
  status: string;
  /** The kind of that, such as `running_tool`. */
  activity: string;
  /** When what `status` names began, in milliseconds since 1970. 0 if that is not known. */
  stepSince: number;
  /** When the turn began, in milliseconds since 1970. 0 if that is not known, or it is over. */
  since: number;
  /** How long this turn has waited for the user so far, in milliseconds. That is no work. */
  waited: number;
  /** When it began to wait for the user, in milliseconds since 1970. 0 if it does not wait. */
  waitsSince: number;
  /** Whether what was said earlier has been loaded. */
  loaded: boolean;
  /** Whether a part of the turn is missing, as the window opened in the middle of it. */
  partial: boolean;
  /** Counts finished steps, after which files may be different. */
  steps: number;
}

export interface Draft {
  text: string;
  images: PromptImage[];
}

export interface Failure {
  id: number;
  text: string;
}

export interface DeskState {
  sessions: Record<string, SessionView>;
  activeId: string | null;
  approvals: ApprovalRequest[];
  questions: QuestionRequest[];
  /** What the user is writing, for each session. */
  drafts: Record<string, Draft>;
  failures: Failure[];
  nextId: number;
}

export const EMPTY_DRAFT: Draft = { text: "", images: [] };
export const EMPTY_DESK: DeskState = {
  sessions: {},
  activeId: null,
  approvals: [],
  questions: [],
  drafts: {},
  failures: [],
  nextId: 1,
};

export type DeskAction =
  | { type: "opened"; opened: OpenedSession; show: boolean }
  | { type: "leave" }
  /** The session was archived, deleted or moved. */
  | { type: "gone"; sessionId: string }
  | { type: "snapshot"; snapshot: SessionSnapshot }
  | { type: "started"; sessionId: string; text: string; images: PromptImage[]; at: number }
  | { type: "delivered"; sessionId: string; text: string; delivery: Delivery }
  | { type: "harness"; sessionId: string; event: { type: string }; at?: number }
  | { type: "turnError"; sessionId: string; error: string; at?: number }
  | {
      type: "returned";
      sessionId: string;
      messages: Array<{ text: string; images: PromptImage[] }>;
    }
  /** The conversation went back to before a message, which is for the user to change. */
  | { type: "wentBack"; opened: OpenedSession; message: Draft; note: string }
  | { type: "note"; sessionId: string; text: string }
  | { type: "asked"; approvals: ApprovalRequest[]; questions: QuestionRequest[]; at?: number }
  | { type: "answered"; requestId: number; at?: number }
  | { type: "draft"; sessionId: string; draft: Draft }
  | { type: "draftUpdate"; sessionId: string; update: (prev: Draft) => Draft }
  | { type: "failed"; text: string }
  | { type: "dismissed"; id: number }
  | { type: "many"; actions: DeskAction[] };

export function reduceDesk(state: DeskState, action: DeskAction): DeskState {
  switch (action.type) {
    case "many":
      return action.actions.reduce(reduceDesk, state);
    case "opened":
      return open(state, action.opened, action.show);
    case "leave":
      return { ...state, activeId: null };
    case "gone": {
      const { [action.sessionId]: _, ...sessions } = state.sessions;
      const { [action.sessionId]: __, ...drafts } = state.drafts;
      const activeId = state.activeId === action.sessionId ? null : state.activeId;
      return { ...state, sessions, drafts, activeId };
    }
    case "snapshot":
      return takeSnapshot(state, action.snapshot);
    case "started":
      return change(state, action.sessionId, (chat) => {
        chat.view.waited = 0;
        chat.view.waitsSince = 0;
        chat.add({ kind: "user", text: action.text, images: action.images });
        chat.view.status = "";
        chat.view.since = action.at;
        chat.view.stepSince = 0;
      }, action.at);
    case "delivered":
      if (action.delivery !== "steered") return state;
      return change(state, action.sessionId, (chat) => {
        // The model can have it before the answer to the command is here.
        const seen = chat.items.some(
          (item) => item.kind === "user" && item.steer === "seen" && item.text === action.text,
        );
        if (!seen) chat.add({ kind: "user", text: action.text, images: [], steer: "waiting" });
      });
    case "harness":
      return change(state, action.sessionId, (chat) =>
        takeEvent(chat, action.event as HarnessEvent, action.at),
        action.at,
      );
    case "turnError":
      return change(state, action.sessionId, (chat) => {
        chat.close();
        chat.add({ kind: "error", text: action.error });
        chat.end();
        chat.view.status = "";
      }, action.at);
    case "returned":
      return giveBack(state, action.sessionId, action.messages);
    case "wentBack": {
      const { snapshot, messages } = action.opened;
      const back = change(takeSnapshot(state, snapshot), snapshot.sessionId, (chat) => {
        chat.view.items = [];
        hydrate(chat, messages);
        if (action.note) chat.add({ kind: "note", text: action.note });
      });
      return giveBack(back, snapshot.sessionId, [action.message]);
    }
    case "note":
      return change(state, action.sessionId, (chat) => chat.add({ kind: "note", text: action.text }));
    case "asked": {
      const isNew =
        <T extends { requestId: number }>(known: T[]) =>
        (ask: T) =>
          known.every((other) => other.requestId !== ask.requestId);
      const approvals = action.approvals.filter(isNew(state.approvals));
      const questions = action.questions.filter(isNew(state.questions));
      const next = {
        ...state,
        approvals: [...state.approvals, ...approvals],
        questions: [...state.questions, ...questions],
      };
      const waiting = new Set([...approvals, ...questions].map((ask) => ask.sessionId));
      return [...waiting].reduce(
        (desk, id) =>
          change(desk, id, (chat) => {
            chat.view.waitsSince ||= action.at ?? 0;
          }),
        next,
      );
    }
    case "answered": {
      const isIt = (ask: { requestId: number }) => ask.requestId === action.requestId;
      const answered = [...state.approvals, ...state.questions].find(isIt);
      if (!answered) return state;
      const next = {
        ...state,
        approvals: state.approvals.filter((ask) => !isIt(ask)),
        questions: state.questions.filter((ask) => !isIt(ask)),
      };
      // The tool only starts now.
      return change(next, answered.sessionId, (chat) => {
        chat.view.stepSince = action.at ?? 0;
        if (waitingSessions(next).has(answered.sessionId)) return;
        const { waitsSince } = chat.view;
        if (waitsSince && action.at) chat.view.waited += Math.max(0, action.at - waitsSince);
        chat.view.waitsSince = 0;
      });
    }
    case "draft":
      return { ...state, drafts: { ...state.drafts, [action.sessionId]: action.draft } };
    case "draftUpdate": {
      const prev = state.drafts[action.sessionId] ?? EMPTY_DRAFT;
      return { ...state, drafts: { ...state.drafts, [action.sessionId]: action.update(prev) } };
    }
    case "failed": {
      // The same problem twice is one problem.
      const others = state.failures.filter((failure) => failure.text !== action.text);
      const failures = [...others.slice(-2), { id: state.nextId, text: action.text }];
      return { ...state, failures, nextId: state.nextId + 1 };
    }
    case "dismissed":
      return { ...state, failures: state.failures.filter((failure) => failure.id !== action.id) };
  }
}

/** The sessions in which Kestrel waits for the user. */
export function waitingSessions(state: DeskState): Set<string> {
  return new Set([...state.approvals, ...state.questions].map((ask) => ask.sessionId));
}

/** Whether a session of this project waits for the user, also one in a worktree of its own. */
export function waitsIn(state: DeskState, project: string): boolean {
  return [...waitingSessions(state)].some((id) => {
    const snapshot = state.sessions[id]?.snapshot;
    return (snapshot?.historyRoot ?? snapshot?.workspace) === project;
  });
}

/** A copy of one session, with what changes it. */
class Chat {
  view: SessionView;
  constructor(
    view: SessionView,
    private nextId: number,
    /** When what changes it happened, in milliseconds since 1970. 0 if that is not known. */
    private now = 0,
  ) {
    this.view = { ...view, items: [...view.items] };
  }
  get items() {
    return this.view.items;
  }
  get lastId() {
    return this.nextId;
  }
  get last(): ChatItem | undefined {
    return this.items[this.items.length - 1];
  }
  add(item: NewItem) {
    this.items.push({ ...item, id: this.nextId++, ...(this.now && { at: this.clock }) } as ChatItem);
  }
  /** The time without that in which Kestrel waited for the user, so it stands still meanwhile. */
  private get clock() {
    const { waited, waitsSince } = this.view;
    return (waitsSince ? Math.min(this.now, waitsSince) : this.now) - waited;
  }
  /** The turn ended now. What fails later, such as another command, is not a part of it. */
  end() {
    if (!this.view.since) return;
    // The model never saw a message that still waits, so that goes away.
    const at = this.items.findLastIndex((item) => item.kind !== "user" || item.steer !== "waiting");
    if (at >= 0 && this.now) this.put(at, { ...this.items[at], until: this.clock });
    this.view.since = 0;
  }
  put(at: number, item: ChatItem) {
    this.items[at] = item;
  }
  /** The model writes on, or starts something new. */
  write(kind: "text" | "thinking", text: string) {
    const last = this.last;
    if (last?.kind === kind && last.open) {
      this.put(this.items.length - 1, { ...last, text: last.text + text });
    } else if (text) {
      this.add({ kind, text, open: true });
    }
  }
  /** What the model wrote is complete. */
  closeText() {
    for (let at = this.items.length - 1; at >= 0; at--) {
      const item = this.items[at];
      if (item.kind !== "text" && item.kind !== "thinking") {
        if (item.kind === "user") return;
      } else if (item.open) {
        this.put(at, { ...item, open: false });
      } else {
        return;
      }
    }
  }
  /** The turn is over, so nothing goes on. */
  close() {
    this.closeText();
    for (const [at, item] of this.items.entries()) {
      if (item.kind === "step" && item.status === "running") {
        this.put(at, { ...item, status: "error", output: "Ended before it was done." });
      } else if (item.kind === "helper" && !item.done) {
        this.put(at, { ...item, done: true });
      }
    }
  }
}

function change(
  state: DeskState,
  sessionId: string,
  act: (chat: Chat) => void,
  at = 0,
): DeskState {
  const view = state.sessions[sessionId];
  if (!view) return state;
  const chat = new Chat(view, state.nextId, at);
  act(chat);
  return {
    ...state,
    nextId: chat.lastId,
    sessions: { ...state.sessions, [sessionId]: chat.view },
  };
}

function newView(snapshot: SessionSnapshot): SessionView {
  return {
    snapshot,
    items: [],
    status: "",
    activity: "",
    stepSince: 0,
    since: 0,
    waited: 0,
    waitsSince: 0,
    loaded: false,
    partial: false,
    steps: 0,
  };
}

/**
 * The step that runs now. The model can ask for several at once, which then run one after the other,
 * so that is the first which is not done. `null` if the status says it better.
 */
export function runningStep({ items, activity }: SessionView): (ChatItem & { kind: "step" }) | null {
  const isRunning = (item?: ChatItem): item is ChatItem & { kind: "step" } =>
    item?.kind === "step" && item.status === "running";
  if (activity === "preparing_sandbox" || !isRunning(items.at(-1))) return null;
  return items.find(isRunning) ?? null;
}

/** The start of what the line below the chat names, or that of the turn if it names nothing. */
export function workingSince(view: SessionView): number {
  if (runningStep(view) || view.status) return view.stepSince;
  return view.since && view.since + view.waited;
}

function takeSnapshot(state: DeskState, snapshot: SessionSnapshot): DeskState {
  const id = snapshot.sessionId;
  const view = state.sessions[id] ?? newView(snapshot);
  if (view.snapshot.revision > snapshot.revision) return state;
  const next = { ...state, sessions: { ...state.sessions, [id]: { ...view, snapshot } } };
  if (snapshot.running || !view.snapshot.running) return next;
  return change(next, id, (chat) => {
    chat.close();
    chat.view.status = "";
  });
}

function open(state: DeskState, { snapshot, messages }: OpenedSession, show: boolean): DeskState {
  const id = snapshot.sessionId;
  let next = takeSnapshot(state, snapshot);
  const { loaded, partial, items } = next.sessions[id];
  const { running } = next.sessions[id].snapshot;
  // What came in as events says more than what is saved, so it stays.
  if (!loaded || (partial && !running)) {
    next = change(next, id, (chat) => {
      chat.view.items = [];
      hydrate(chat, messages);
      if (running) chat.items.push(...items);
      chat.view.loaded = true;
      chat.view.partial = running;
    });
  }
  next = takeNewDraft(next, snapshot, messages.length === 0);
  return show ? { ...next, activeId: id } : next;
}

/** What the user wrote in a new session of this project before the app was closed. */
function takeNewDraft(state: DeskState, snapshot: SessionSnapshot, isEmpty: boolean): DeskState {
  const key = newDraftKey(snapshot.workspace);
  const { [key]: kept, ...drafts } = state.drafts;
  const isNew = isEmpty && snapshot.turnsCompleted === 0 && !snapshot.running;
  if (!kept || !isNew || !isBlank(drafts[snapshot.sessionId] ?? EMPTY_DRAFT)) return state;
  return { ...state, drafts: { ...drafts, [snapshot.sessionId]: kept } };
}

function hydrate(chat: Chat, messages: HydratedMessage[]) {
  for (const message of messages) {
    if (message.role === "user") {
      chat.add({ kind: "user", text: message.text, images: message.images });
      continue;
    }
    if (message.role === "system") {
      chat.add({ kind: "note", text: message.text });
      continue;
    }
    if (message.thinking) chat.add({ kind: "thinking", text: message.thinking, open: false });
    if (message.text) chat.add({ kind: "text", text: message.text, open: false });
    for (const tool of message.tools) {
      chat.add({
        kind: "step",
        callId: tool.id,
        name: tool.name,
        args: asRecord(tool.arguments),
        status: tool.status,
        output: tool.outputText ?? "",
      });
    }
  }
}

function giveBack(
  state: DeskState,
  sessionId: string,
  messages: Array<{ text: string; images: PromptImage[] }>,
): DeskState {
  const draft = state.drafts[sessionId] ?? EMPTY_DRAFT;
  const texts = [...messages.map((message) => message.text), draft.text];
  const drafts = {
    ...state.drafts,
    [sessionId]: {
      text: texts.filter((text) => text.trim()).join("\n\n"),
      images: [...messages.flatMap((message) => message.images), ...draft.images],
    },
  };
  return change({ ...state, drafts }, sessionId, (chat) => {
    // The model never saw them.
    chat.view.items = chat.items.filter((item) => item.kind !== "user" || item.steer !== "waiting");
  });
}

const OUTCOMES: Record<string, string> = {
  step_limit: "Kestrel reached its limit of steps. Write “go on” to let it continue.",
  spending_limit: "Kestrel reached the spending limit of this session.",
  checks_failed: "Kestrel ended while the checks of the project still fail.",
};

/** What a tool returned. The web preview has only the start of it. */
const outputOf = (event: Record<string, unknown>) => String(event.output ?? event.preview ?? "");

function takeEvent(chat: Chat, event: HarnessEvent, at = 0) {
  const text = String(event.text ?? "");
  const note = (words: string) => {
    chat.closeText();
    chat.add({ kind: "note", text: words });
  };
  switch (event.type) {
    case "status": {
      const activity = String(event.activity ?? "");
      // Kestrel's own words name the model here, which the message box does already.
      const status = activity === "waiting" ? "Working" : String(event.detail ?? "");
      const isSame = status === chat.view.status && activity === chat.view.activity;
      // Two tools in a row can have the same words.
      if (!isSame || activity === "running_tool") chat.view.stepSince = at;
      chat.view.status = status;
      chat.view.activity = activity;
      break;
    }
    case "text_delta":
      chat.write("text", text);
      break;
    case "thinking_delta":
      chat.write("thinking", text);
      break;
    case "step_started":
      chat.closeText();
      break;
    case "reply_discarded":
      // It starts again from the beginning.
      chat.view.items = chat.items.filter(
        (item) => !((item.kind === "text" || item.kind === "thinking") && item.open),
      );
      break;
    case "tool_call_requested":
      chat.closeText();
      chat.add({
        kind: "step",
        callId: String(event.id ?? ""),
        name: String(event.name ?? ""),
        args: asRecord(event.arguments),
        status: "running",
        output: "",
      });
      break;
    case "tool_call_completed": {
      chat.view.steps += 1;
      const at = chat.items.findIndex(
        (item) => item.kind === "step" && item.status === "running" && item.callId === event.id,
      );
      const item = chat.items[at];
      if (item?.kind !== "step") break;
      const output = outputOf(event);
      chat.put(at, {
        ...item,
        status: event.is_error ? "error" : "ok",
        output,
        durationMs: Number(event.duration_ms ?? 0),
      });
      takeReports(chat, `${item.id}`, item.name, output, Boolean(event.is_error));
      break;
    }
    case "subagent":
      takeHelperEvent(chat, event);
      break;
    case "edits_checked":
      if (event.passed) note("The checks of the project pass.");
      else
        chat.add({
          kind: "step",
          callId: "",
          name: "check_edits",
          args: {},
          status: "error",
          output: String(event.report ?? ""),
        });
      break;
    case "architect_plan_generated":
      chat.add({
        kind: "step",
        callId: "",
        name: "plan",
        args: { model: event.model },
        status: "ok",
        output: String(event.plan_preview ?? ""),
      });
      break;
    case "context_compacted": {
      const [before, after] = [event.before_est_tokens, event.after_est_tokens].map((count) =>
        formatTokenCount(Number(count ?? 0)),
      );
      note(`Kestrel summarized older messages, from ${before} to ${after} tokens.`);
      break;
    }
    case "retry_scheduled": {
      const seconds = Math.ceil(Number(event.wait_ms ?? 0) / 1000);
      chat.view.status = `Trying again in ${seconds} s: ${String(event.reason ?? "")}`;
      chat.view.stepSince = at;
      break;
    }
    case "model_failover":
      note(`Went on with ${event.to} in place of ${event.from}: ${event.reason}`);
      break;
    case "fallback_activated":
      note(String(event.reason ?? ""));
      break;
    case "notice":
      note(text);
      break;
    case "steered": {
      const at = chat.items.findIndex(
        (item) => item.kind === "user" && item.steer === "waiting" && item.text === text,
      );
      chat.closeText();
      // Below everything that the model did without knowing it.
      if (at >= 0) chat.view.items.splice(at, 1);
      chat.add({ kind: "user", text, images: [], steer: "seen" });
      break;
    }
    case "steering_blocked":
      note(`Your message was not passed on: ${event.reason}`);
      break;
    case "turn_stopped":
      chat.close();
      note("You stopped Kestrel.");
      break;
    case "turn_finished": {
      chat.close();
      const words = OUTCOMES[String(event.outcome)];
      if (words) note(words);
      chat.end();
      break;
    }
  }
}

/** A task that a call of `subagent` or `subagents_parallel` gives to a sub-agent. */
interface HelperTask {
  call: string;
  parent?: number;
  role: string;
  prompt?: string;
}

function tasksOf(site: string, name: string, args: Record<string, unknown>, parent?: number): HelperTask[] {
  const tasks =
    name === "subagent"
      ? [args]
      : name === "subagents_parallel" && Array.isArray(args.tasks)
        ? args.tasks.map(asRecord)
        : [];
  return tasks.map((task, index) => {
    const prompt = task.prompt ?? task.task ?? task.instruction;
    return {
      call: `${site}#${index}`,
      parent,
      role: String(task.role ?? task.agent ?? task.preset ?? "subagent").toLowerCase(),
      prompt: typeof prompt === "string" && prompt.trim() ? prompt.trim() : undefined,
    };
  });
}

/**
 * The task of a sub-agent that has just started. Kestrel says which one started it from 0.14.0 on.
 * Before, it is the first running call that nobody has taken, and those of Kestrel itself come first.
 */
function findHelperTask(chat: Chat, role: string, parent: unknown): HelperTask | undefined {
  const taken = new Set<string>();
  const open: HelperTask[] = [];
  const nested: HelperTask[] = [];
  for (const item of chat.items) {
    if (item.kind === "step" && item.status === "running") {
      open.push(...tasksOf(`${item.id}`, item.name, item.args));
    } else if (item.kind === "helper") {
      if (item.call) taken.add(item.call);
      for (const [at, trace] of item.traces.entries()) {
        if (trace.status !== "running") continue;
        const site = `${item.helperId}/${at}`;
        nested.push(...tasksOf(site, trace.name, trace.args, item.helperId));
      }
    }
  }
  const free = [...open, ...nested].filter(
    (task) => !taken.has(task.call) && (typeof parent !== "number" || task.parent === parent),
  );
  return free.find((task) => task.role === role.toLowerCase()) ?? free[0];
}

/** Gives the sub-agents of a call that has ended what they reported. */
function takeReports(chat: Chat, site: string, name: string, output: string, isError: boolean) {
  if (name !== "subagent" && name !== "subagents_parallel") return;
  let reports: unknown = null;
  if (name === "subagents_parallel") {
    try {
      reports = JSON.parse(output);
    } catch {
      // It was too long, so the end is missing.
    }
  }
  for (const [at, item] of chat.items.entries()) {
    if (item.kind !== "helper" || !item.call?.startsWith(`${site}#`)) continue;
    const report = Array.isArray(reports)
      ? asRecord(reports[Number(item.call.slice(site.length + 1))])
      : null;
    const said = name === "subagent" ? output : String(report?.output ?? report?.error ?? "");
    const failed = name === "subagent" ? isError : report?.ok === false;
    chat.put(at, {
      ...item,
      output: item.output || said,
      done: true,
      failed: failed || item.failed,
    });
  }
}

export interface HelperRow {
  helper: HelperItem;
  /** How many others are above it. */
  depth: number;
}

/** Each sub-agent below the one that started it, in one group for each that Kestrel started itself. */
export function helperTrees(helpers: HelperItem[]): HelperRow[][] {
  const known = new Set(helpers.map((helper) => helper.helperId));
  const below = (helper: HelperItem, depth: number): HelperRow[] => [
    { helper, depth },
    ...helpers
      .filter((other) => other.parent === helper.helperId && other !== helper)
      .flatMap((other) => below(other, depth + 1)),
  ];
  return helpers
    .filter((helper) => helper.parent === undefined || !known.has(helper.parent))
    .map((helper) => below(helper, 0));
}

function takeHelperEvent(chat: Chat, event: HarnessEvent) {
  const inner = asRecord(event.event);
  const helperId = Number(event.id ?? 0);
  const role = String(event.role ?? "");
  let at = chat.items.findIndex((item) => item.kind === "helper" && item.helperId === helperId);
  if (at < 0) {
    chat.closeText();
    const task = findHelperTask(chat, role, event.parent);
    chat.add({
      kind: "helper",
      helperId,
      parent: typeof event.parent === "number" ? event.parent : task?.parent,
      call: task?.call,
      role,
      input: task?.prompt,
      steps: [],
      traces: [],
      thinking: "",
      output: "",
      done: false,
    });
    at = chat.items.length - 1;
  }
  const helper = chat.items[at];
  if (helper.kind !== "helper") return;
  if (inner.type === "thinking_delta") {
    const delta = String(inner.text ?? "");
    if (delta) chat.put(at, { ...helper, thinking: helper.thinking + delta });
  } else if (inner.type === "text_delta") {
    const delta = String(inner.text ?? "");
    if (delta) chat.put(at, { ...helper, output: helper.output + delta });
  } else if (inner.type === "tool_call_requested") {
    const name = String(inner.name ?? "");
    const args = asRecord(inner.arguments);
    const step = describeStep(name, args, "running");
    const title = `${step.verb} ${step.target}`.trim();
    const trace: HelperToolTrace = {
      callId: String(inner.id ?? `${helper.traces.length + 1}`),
      name,
      title,
      args,
      status: "running",
      output: "",
    };
    chat.put(at, {
      ...helper,
      steps: [...helper.steps, title],
      traces: [...helper.traces, trace],
    });
  } else if (inner.type === "tool_call_completed") {
    chat.view.steps += 1;
    const callId = String(inner.id ?? "");
    const nextStatus = inner.is_error ? "error" : "ok";
    const traces = helper.traces.map((trace) => {
      if (trace.status !== "running") return trace;
      if (callId && trace.callId !== callId) return trace;
      const doneWords = describeStep(trace.name, trace.args, nextStatus);
      return {
        ...trace,
        title: `${doneWords.verb} ${doneWords.target}`.trim(),
        status: nextStatus as "ok" | "error",
        output: outputOf(inner),
        durationMs: Number(inner.duration_ms ?? 0),
      };
    });
    chat.put(at, { ...helper, traces });
    for (const [n, trace] of helper.traces.entries()) {
      if (trace.status !== "running" || (callId && trace.callId !== callId)) continue;
      const site = `${helperId}/${n}`;
      takeReports(chat, site, trace.name, outputOf(inner), Boolean(inner.is_error));
    }
  } else if (inner.type === "turn_finished") {
    const costUsd = typeof inner.cost_usd === "number" ? inner.cost_usd : helper.costUsd;
    const outcome = String(inner.outcome ?? "");
    chat.put(at, {
      ...helper,
      done: true,
      costUsd,
      failed: outcome === "error" || outcome === "checks_failed",
    });
  }
}

export function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

export interface StepWords {
  verb: string;
  /** A path, a command or an address, as it was given to the tool. */
  target: string;
  /** Whether that is code. */
  code: boolean;
  icon: "read" | "edit" | "run" | "search" | "web" | "helper" | "plan" | "other";
}

/** The words for a step while it runs and afterwards, and the argument that says the most. */
const STEPS: Record<string, [string, string, string | null, StepWords["icon"]]> = {
  read_file: ["Reading", "Read", "path", "read"],
  list_dir: ["Looking into", "Looked into", "path", "read"],
  write_file: ["Writing", "Wrote", "path", "edit"],
  edit_file: ["Editing", "Edited", "path", "edit"],
  apply_patch: ["Editing files", "Edited files", null, "edit"],
  bash: ["Running", "Ran", "command", "run"],
  code_execute: ["Running a script", "Ran a script", null, "run"],
  task_start: ["Starting in the background", "Started in the background", "command", "run"],
  task_output: ["Reading the output of a command", "Read the output of a command", null, "run"],
  task_status: ["Checking on a command", "Checked on a command", null, "run"],
  task_stop: ["Stopping a command", "Stopped a command", null, "run"],
  task_list: ["Listing running commands", "Listed running commands", null, "run"],
  grep_search: ["Searching for", "Searched for", "pattern", "search"],
  glob_files: ["Looking for files", "Looked for files", "pattern", "search"],
  tool_search: ["Looking for a tool", "Looked for a tool", "query", "search"],
  web_search: ["Searching the web for", "Searched the web for", "query", "web"],
  web_fetch: ["Opening", "Opened", "url", "web"],
  browser: ["Using the browser", "Used the browser", "url", "web"],
  subagent: ["Asking a helper", "Asked a helper", null, "helper"],
  subagents_parallel: ["Asking several helpers", "Asked several helpers", null, "helper"],
  task_plan: ["Planning", "Planned the work", null, "plan"],
  plan: ["Planning", "Planned the work", null, "plan"],
  ask_user: ["Asking you", "Asked you", "question", "other"],
  skill_load: ["Loading the skill", "Loaded the skill", "name", "other"],
  skill_list: ["Looking for a skill", "Looked for a skill", null, "other"],
  memory_save: ["Remembering", "Remembered", "content", "other"],
  memory_search: ["Looking into its memory", "Looked into its memory", "query", "other"],
  memory_delete: ["Forgetting something", "Forgot something", null, "other"],
  check_edits: ["Checking the changes", "The checks of the project fail", null, "other"],
};
const NOT_CODE = new Set(["web_search", "memory_save", "memory_search", "skill_load", "tool_search", "ask_user"]);

/** Says what a step does in words. The project folder is left out of paths. */
export function describeStep(
  name: string,
  args: Record<string, unknown>,
  status: "running" | "ok" | "error",
  workspace = "",
): StepWords {
  const words = STEPS[name];
  if (!words) {
    const mcp = name.match(/^mcp__(.+?)__(.+)$/);
    const verb = status === "running" ? "Using" : "Used";
    const target = mcp ? `${mcp[2]} of ${mcp[1]}` : name;
    return { verb, target, code: true, icon: "other" };
  }
  const [now, done, argument, icon] = words;
  let target = argument ? String(args[argument] ?? "").trim() : "";
  if (argument === "path") {
    const root = ownPath(workspace);
    if (root && target.startsWith(root)) target = target.slice(root.length).replace(/^[/\\]/, "");
    if (target === "" || target === ".") target = "the project folder";
  }
  return {
    verb: status === "running" ? now : done,
    target: target.split("\n")[0],
    code: !NOT_CODE.has(name) && target !== "the project folder",
    icon,
  };
}

/**
 * Sends a changed message, after going back to before the old one. Whatever fails, the text and
 * images go back to where the user writes.
 */
export async function resend(
  sessionId: string,
  message: Draft,
  steps: { goBack: () => Promise<boolean>; send: () => Promise<Delivery | undefined> },
  dispatch: (action: DeskAction) => void,
): Promise<void> {
  const delivery = (await steps.goBack()) ? await steps.send() : undefined;
  if (delivery) dispatch({ type: "delivered", sessionId, text: message.text, delivery });
  else dispatch({ type: "returned", sessionId, messages: [message] });
}
