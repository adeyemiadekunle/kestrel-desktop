import { Button, CloseIcon, IconButton, Select, Switch, SuggestField } from "@kestrel-code/ui/react";
import React, { useEffect, useState } from "react";
import { fromLines } from "../../lib/settings";
import type { SettingContent, SettingsChange, SettingsView } from "../../types";

export interface PanelProps {
  view: SettingsView;
  workspace: string;
  projectName: string;
  isBusy: boolean;
  /** Returns whether it worked. If not, the reason is on the screen. */
  change: (change: SettingsChange) => Promise<boolean>;
  /** Does something that takes a while, such as waiting for the browser. */
  work: <T>(act: () => Promise<T>) => Promise<T | undefined>;
}

/** Settings that belong together. Without a title, only the space around it says so. */
export function Group({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <section className="mb-10 flex flex-col last:mb-0">
      {title && (
        <h3 className="mb-2 text-k-read font-semibold">
          {title}
        </h3>
      )}
      {children}
    </section>
  );
}

/** What something is at the left, and what it is set to at the right, or below if that is wide. */
export function Line({ label, about, isWide, children }: {
  label: string;
  about?: React.ReactNode;
  isWide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label
      className={`setting flex min-h-14 gap-x-8 gap-y-2.5 py-3 ${isWide ? "flex-col" : "items-center"}`}
    >
      <span className="min-w-0 flex-1">
        <span className="block">{label}</span>
        {about && <span className="can-select mt-0.5 block max-w-[62ch] text-k-small text-k-muted wrap-anywhere">{about}</span>}
      </span>
      {children}
    </label>
  );
}

interface FieldProps extends Pick<PanelProps, "view" | "change"> {
  name: string;
  label: string;
  /** What it does, if its name does not say so. */
  about?: React.ReactNode;
}

const EMPTY_VALUE = { own: null, usual: null, now: null } as const;

function entryOf(view: PanelProps["view"], name: string) {
  return view.values[name] ?? EMPTY_VALUE;
}

/** One setting. It says so if something else decides in this project. */
function Field(
  props: FieldProps & {
    isWide?: boolean;
    asText?: (value: SettingContent) => string | undefined;
    children: React.ReactNode;
  },
) {
  const { own, usual, now } = entryOf(props.view, props.name);
  const isOverruled = !isSame(own ?? usual, now);
  const note = isOverruled && (
    <span title="The project, an administrator or an environment variable sets this.">
      Overridden here: {props.asText?.(now) ?? asText(now)}
    </span>
  );
  return (
    <Line
      label={props.label}
      about={
        note && props.about ? (
          <>
            {props.about} <br /> {note}
          </>
        ) : (
          note || props.about
        )
      }
      isWide={props.isWide}
    >
      {props.children}
    </Line>
  );
}

function isSame(a: SettingContent, b: SettingContent): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function asText(value: SettingContent): string {
  if (typeof value === "boolean") return value ? "on" : "off";
  return Array.isArray(value) ? value.join(", ") || "nothing" : String(value ?? "nothing");
}

export function SwitchField(props: FieldProps) {
  const { own, usual } = entryOf(props.view, props.name);
  return (
    <Field {...props}>
      <Switch
        checked={(own ?? usual) === true}
        onChange={(value) => void props.change({ type: "set", name: props.name, value })}
      />
    </Field>
  );
}

export function ChoiceField(props: FieldProps & { options: Array<{ value: string; label: string }> }) {
  const { own, usual } = entryOf(props.view, props.name);
  return (
    <Field {...props} asText={(value) => props.options.find((o) => o.value === (value ?? ""))?.label}>
      <Select
        label={props.label}
        size="md"
        className="setting-choice"
        value={String(own ?? usual ?? "")}
        options={props.options}
        onChange={(value) =>
          void props.change({ type: "set", name: props.name, value: value || null })
        }
      />
    </Field>
  );
}

/** Saves once the user is done with it: on Enter, or when they go elsewhere. */
export function TextField(
  props: FieldProps & { usual: string; isNumber?: boolean; suggestions?: string[] },
) {
  const { view, name, label, usual, isNumber, suggestions, change } = props;
  const saved = String(entryOf(view, name).own ?? "");
  const [text, setText] = useState(saved);
  useEffect(() => setText(saved), [saved]);
  const save = (wanted: string) => {
    const typed = wanted.trim();
    if (typed === saved) return;
    const value = typed === "" ? null : isNumber ? Number(typed) : typed;
    void change({ type: "set", name, value });
  };
  if (suggestions) {
    return (
      <Field {...props}>
        <SuggestField
          label={label}
          className="w-[330px] shrink-0"
          placeholder={usual}
          suggestions={suggestions}
          value={text}
          onChange={setText}
          onDone={save}
        />
      </Field>
    );
  }
  return (
    <Field {...props}>
      <input
        className="k-field w-[230px]! shrink-0"
        aria-label={label}
        type={isNumber ? "number" : "text"}
        min={0}
        step="any"
        spellCheck={false}
        placeholder={usual}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => save(text)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) save(text);
        }}
      />
    </Field>
  );
}

export function ListField(props: FieldProps & { example: string }) {
  const { own } = entryOf(props.view, props.name);
  const saved = Array.isArray(own) ? own.join("\n") : "";
  const [text, setText] = useState(saved);
  useEffect(() => setText(saved), [saved]);
  const save = () => {
    const list = fromLines(text);
    if (list.join("\n") === saved) return;
    void props.change({ type: "set", name: props.name, value: list.length > 0 ? list : null });
  };
  return (
    <Field {...props} isWide>
      <textarea
        className="k-field k-scroll h-auto! py-2 font-k-mono"
        rows={Math.min(6, Math.max(2, text.split("\n").length))}
        aria-label={props.label}
        spellCheck={false}
        placeholder={props.example}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={save}
      />
    </Field>
  );
}

export function Rows({ children }: { children: React.ReactNode[] }) {
  if (children.length === 0) return null;
  return <ul className="flex flex-col">{children}</ul>;
}

export function Row(props: {
  title: React.ReactNode;
  about?: string;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
  onRemove?: () => Promise<boolean>;
  /** What the button for that says. */
  removing?: string;
  children?: React.ReactNode;
}) {
  const removing = props.removing ?? "Remove";
  const [asks, setAsks] = useState(false);
  return (
    <li className="setting flex min-h-13 flex-col justify-center gap-1 py-2.5">
      <div className="flex min-h-7 items-center gap-2">
        <div className="min-w-0 flex-1">
          <p className="wrap-anywhere">{props.title}</p>
          {props.about && (
            <p className="truncate text-k-small text-k-muted" title={props.about}>
              {props.about}
            </p>
          )}
        </div>
        {props.badge}
        {asks ? (
          <>
            <Button variant="danger" size="sm" autoFocus onClick={() => void props.onRemove?.()}>
              {removing}
            </Button>
            <Button size="sm" onClick={() => setAsks(false)}>
              Keep
            </Button>
          </>
        ) : (
          <>
            {props.actions}
            {props.onRemove && (
              <IconButton label={removing} onClick={() => setAsks(true)}>
                <CloseIcon />
              </IconButton>
            )}
          </>
        )}
      </div>
      {props.children}
    </li>
  );
}

interface AddField {
  name: string;
  label: string;
  example: string;
  isOptional?: boolean;
  isSecret?: boolean;
}

export function AddForm(props: {
  label: string;
  fields: AddField[];
  isBusy: boolean;
  onAdd: (values: Record<string, string>) => Promise<boolean>;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const valueOf = (name: string) => (values[name] ?? "").trim();
  if (!isOpen) {
    return (
      <Button className="mt-2 self-start" onClick={() => setIsOpen(true)}>
        {props.label}
      </Button>
    );
  }
  const isComplete = props.fields.every((field) => field.isOptional || valueOf(field.name));
  const close = () => {
    setValues({});
    setIsOpen(false);
  };
  return (
    <form
      className="mt-3 grid grid-cols-2 gap-3 rounded-k-md bg-k-text/5 p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const all = props.fields.map((field) => [field.name, valueOf(field.name)]);
        if (await props.onAdd(Object.fromEntries(all))) close();
      }}
    >
      {props.fields.map((field, index) => (
        <label key={field.name} className={`k-label ${props.fields.length === 1 ? "col-span-2" : ""}`}>
          {field.label}
          {field.isOptional && " (optional)"}
          <input
            className="k-field"
            type={field.isSecret ? "password" : "text"}
            autoComplete="off"
            autoFocus={index === 0}
            spellCheck={false}
            placeholder={field.example}
            value={values[field.name] ?? ""}
            onChange={(e) => setValues({ ...values, [field.name]: e.target.value })}
          />
        </label>
      ))}
      <div className="col-span-2 flex gap-2">
        <Button type="submit" variant="primary" disabled={props.isBusy || !isComplete}>
          {props.isBusy ? "Working" : props.label}
        </Button>
        <Button onClick={close}>Cancel</Button>
      </div>
    </form>
  );
}
