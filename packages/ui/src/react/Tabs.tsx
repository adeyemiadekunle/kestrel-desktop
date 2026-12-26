import React, { useId } from "react";

export interface TabsProps<T extends string> {
  label: string;
  tabs: Array<{ id: T; label: string }>;
  active: T;
  onChange: (id: T) => void;
  children: React.ReactNode;
  /** Shown at the end of the row of tabs. */
  actions?: React.ReactNode;
}

/** Tabs with their panel. The arrow keys move between them. */
export function Tabs<T extends string>({ label, tabs, active, onChange, children, actions }: TabsProps<T>) {
  const base = useId();
  const move = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!by) return;
    e.preventDefault();
    const at = tabs.findIndex((tab) => tab.id === active);
    const next = tabs[(at + by + tabs.length) % tabs.length].id;
    onChange(next);
    e.currentTarget.querySelector<HTMLElement>(`[data-tab="${next}"]`)?.focus();
  };
  return (
    <>
      <div className="k-tabs-bar">
        <div className="k-tabs" role="tablist" aria-label={label} onKeyDown={move}>
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`${base}-${tab.id}`}
              data-tab={tab.id}
              aria-selected={tab.id === active}
              aria-controls={`${base}-panel`}
              tabIndex={tab.id === active ? 0 : -1}
              className="k-tab"
              onClick={() => onChange(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
        {actions}
      </div>
      <div
        role="tabpanel"
        id={`${base}-panel`}
        aria-labelledby={`${base}-${active}`}
        className="k-tab-panel k-scroll"
      >
        {children}
      </div>
    </>
  );
}
