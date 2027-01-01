import { Button, KestrelMark, Switch } from "@kestrel-code/ui/react";
import { ArrowUpRight } from "lucide-react";
import React, { useEffect, useState } from "react";
import { api } from "../../lib/tauri";
import { type UpdaterController, updaterSummary } from "../../lib/updater";
import type { AtWork } from "../../types";
import { Group, Line, type PanelProps } from "./parts";

const PROJECT = "https://github.com/kunemi-group/kestrel-desktop";

/** What an update would stop, or nothing. */
export function workText({ sessions, commands }: AtWork): string {
  const count = (of: number, name: string) => (of === 0 ? [] : [`${of} ${name}${of === 1 ? "" : "s"}`]);
  return [...count(sessions, "session"), ...count(commands, "command")].join(" and ");
}

/** The app itself: its versions, its updates, and where to find more. */
export function About({ updater, work }: { updater: UpdaterController; work: PanelProps["work"] }) {
  const [versions, setVersions] = useState<{ app: string; kestrel: string } | null>(null);
  useEffect(() => void api.versions().then(setVersions, () => {}), []);
  const links = [
    { label: "What’s new", url: versions ? `${PROJECT}/releases/tag/v${versions.app}` : `${PROJECT}/releases` },
    { label: "Website", url: "https://kunemi-group.github.io/kestrel/" },
    { label: "Report a problem", url: `${PROJECT}/issues` },
    { label: "License (MIT)", url: `${PROJECT}/blob/main/LICENSE` },
  ];
  return (
    <>
      <section className="mb-8 flex flex-col items-center pt-4 text-center">
        <KestrelMark size={52} />
        <h3 className="mt-3 text-k-title font-semibold">Kestrel Desktop</h3>
        <p className="can-select mt-1 min-h-5 text-k-small text-k-muted">
          {versions && `Version ${versions.app} · Kestrel ${versions.kestrel}`}
        </p>
        <Update updater={updater} work={work} />
      </section>
      <Group>
        <Line label="Check for updates automatically" about="Asks GitHub for a new version, and sends nothing about you.">
          <Switch checked={updater.autoCheck} onChange={updater.setAutoCheck} />
        </Line>
      </Group>
      <Group>
        <ul className="flex flex-col">
          {links.map(({ label, url }) => (
            <li key={label} className="setting">
              <a href={url} className="flex min-h-12 items-center justify-between py-2.5">
                {label}
                <ArrowUpRight size={15} className="shrink-0 text-k-muted" />
              </a>
            </li>
          ))}
        </ul>
      </Group>
    </>
  );
}

function Update({ updater, work }: { updater: UpdaterController; work: PanelProps["work"] }) {
  const { status, version, notes, error } = updater.state;
  /** What would stop, once the user wants to update. */
  const [stops, setStops] = useState<string | null>(null);
  const isBusy = status === "checking" || status === "downloading" || status === "installing";
  const install = async () => {
    const now = await work(() => api.atWork());
    if (!now) return;
    const text = workText(now);
    if (text) setStops(text);
    else void updater.installNow();
  };
  return (
    <div className="mt-4 flex w-full flex-col items-center gap-3">
      {status === "available" ? (
        stops ? (
          <div className="k-notice" role="alert">
            <p>Still running: {stops}. The update stops that.</p>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setStops(null);
                void updater.installNow();
              }}
            >
              Update anyway
            </Button>
            <Button size="sm" onClick={() => setStops(null)}>
              Later
            </Button>
          </div>
        ) : (
          <Button variant="primary" onClick={() => void install()}>
            {version ? `Update to ${version} and restart` : "Update and restart"}
          </Button>
        )
      ) : (
        <Button disabled={isBusy} onClick={() => void updater.checkNow()}>
          {isBusy ? updaterSummary(updater.state) : "Check for updates"}
        </Button>
      )}
      {status === "upToDate" && (
        <p role="status" className="text-k-small text-k-muted">
          {updaterSummary(updater.state)}
        </p>
      )}
      {status === "available" && notes && (
        <div className="can-select max-h-44 w-full overflow-y-auto rounded-k-md bg-k-text/5 px-3.5 py-2.5 text-left text-k-small whitespace-pre-wrap text-k-muted">
          {notes}
        </div>
      )}
      {status === "error" && (
        <div role="alert" className="k-notice k-notice-bad w-full text-left">
          <p className="can-select">{error ?? updaterSummary(updater.state)}</p>
        </div>
      )}
    </div>
  );
}
