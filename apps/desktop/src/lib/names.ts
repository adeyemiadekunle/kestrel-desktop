import { formatDuration } from "@kestrel-code/ui/core";
import type { BackgroundTask, PermissionMode, SessionSnapshot } from "../types";

type Mode = { value: PermissionMode; label: string };

/** The modes to choose from. */
export const MODES: Mode[] = [
  { value: "workspace-write", label: "Auto" },
  { value: "accept-edits", label: "Accept edits" },
  { value: "interactive", label: "Manual" },
];

/**
 * The modes for a menu that shows `current`. Planning, an administrator or the settings can make a
 * session read-only. That is not offered, but the menu has to say so while it is the case.
 */
export function modesWith(current: PermissionMode): Mode[] {
  return current === "read-only" ? [...MODES, { value: current, label: "Read only" }] : MODES;
}

export const MODE_DESCRIPTIONS: Record<PermissionMode, string> = {
  "workspace-write": "Edit files and run commands in this project without asking. Ask before a command uses the network.",
  "accept-edits": "Edit files in this project without asking. Ask before running commands.",
  interactive: "Ask before editing files or running commands.",
  "read-only": "Read files and search only; no edits or commands.",
};

/** The mode that someone means who types its name, as in the menu or in the settings. */
export function modeNamed(text: string): PermissionMode | undefined {
  const wanted = text.trim().toLowerCase().replace(/\s+/g, "-");
  return MODES.find(({ value, label }) => {
    return value === wanted || label.toLowerCase().replace(/\s+/g, "-") === wanted;
  })?.value;
}

/** The part of a model's name that tells it from others: `openai/gpt-6.2` is `gpt-6.2`. */
export function modelName(spec: string): string {
  return spec.slice(spec.indexOf("/") + 1) || spec;
}

/** The last part of a path. */
export function folderName(path: string): string {
  return path.split(/[/\\]/).filter(Boolean).at(-1) ?? path;
}

export function contextLeft({ usedTokens, contextWindow, compactAt }: SessionSnapshot): number {
  const limit = compactAt > 0 ? compactAt : contextWindow;
  const used = usedTokens / Math.max(limit, 1);
  return Math.max(0, Math.min(100, Math.round((1 - used) * 100)));
}

/** Whether more tries will not help, as a key is missing first. */
export function isAboutKeys(error: string): boolean {
  return /\bAPI[ _]?key|credential|\b401\b|unauthorized|not signed in/i.test(error);
}

/** Whether the turn stopped due to a provider usage, rate, or quota limit. */
export function isUsageLimit(error: string): boolean {
  return /\brate[ _-]?limit|usage[ _-]?limit|quota|credit balance|no credit left|not enough credit|insufficient_quota|too many requests|overloaded|\b429\b|\b529\b/i.test(
    error,
  );
}

/** Message sent when continuing after a provider usage or rate limit interruption. */
export const CONTINUE_AFTER_LIMIT_MESSAGE =
  "The previous turn stopped due to a provider usage or rate limit. Continue from where you left off without repeating completed work.";

export const isMac = typeof navigator !== "undefined" && /Mac/.test(navigator.userAgent);
/** The key that shortcuts start with. */
export const isWindows = typeof navigator !== "undefined" && /Windows/.test(navigator.userAgent);

export const MOD = isMac ? "⌘" : "Ctrl+";

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The same where there is little space. */
export function taskNote(task: BackgroundTask, now = Date.now()): string {
  if (task.state === "stopped") return "Stopped";
  if (task.state === "ended") return task.exitCode ? "Failed" : "Done";
  return formatDuration(Math.max(1000, now - task.startedAt * 1000));
}

/** How a command in the background is doing. */
export function taskState(task: BackgroundTask, now = Date.now()): string {
  if (task.state === "stopped") return "Stopped";
  if (task.state === "ended") return task.exitCode ? `Failed with exit code ${task.exitCode}` : "Done";
  const time = Math.max(1000, now - task.startedAt * 1000);
  return `Runs for ${formatDuration(time)}`;
}
