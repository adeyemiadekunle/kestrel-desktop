import { Badge, Button, Switch } from "@kestrel-code/ui/react";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { fromVariables } from "../../lib/settings";
import { api, openPage } from "../../lib/tauri";
import type { GitHubStatus } from "../../types";
import { AddForm, Group, type PanelProps, Row, Rows } from "./parts";

export function IntegrationsPanel(
  props: PanelProps & { problems: string[]; onChanged: () => void },
) {
  return (
    <>
      {props.problems.length > 0 && (
        <div className="k-notice k-notice-bad mb-5">
          <div className="can-select flex flex-col gap-1">
            {props.problems.map((problem) => (
              <p key={problem}>{problem}</p>
            ))}
          </div>
        </div>
      )}
      <GitHub {...props} />
      <Servers {...props} />
      <Plugins {...props} />
    </>
  );
}

function GitHub({ work, workspace, isBusy }: PanelProps) {
  const [status, setStatus] = useState<GitHubStatus | null>(null);
  const [code, setCode] = useState<{ code: string; page: string } | null>(null);
  const read = useCallback(() => {
    // Without an answer, the button to sign in says what is wrong.
    api.githubStatus(workspace).then(setStatus, () => setStatus({ state: "signedOut" }));
  }, [workspace]);
  useEffect(() => {
    read();
    // For somebody who has installed `gh` meanwhile.
    window.addEventListener("focus", read);
    return () => window.removeEventListener("focus", read);
  }, [read]);
  const isCancelled = useRef(false);
  useEffect(
    () => () => {
      isCancelled.current = true;
      void api.githubCancel(workspace);
    },
    [workspace],
  );

  // Not as `work`, as the user can do other things here meanwhile.
  const signIn = async () => {
    const started = await work(() => api.githubStart(workspace));
    if (!started) return;
    setCode(started);
    isCancelled.current = false;
    try {
      setStatus(await api.githubFinish(workspace));
    } catch (error) {
      if (!isCancelled.current) await work(() => Promise.reject(error));
    }
    setCode(null);
  };
  const [isLeaving, setIsLeaving] = useState(false);
  const signOut = async () => {
    const next = await work(() => api.githubSignOut(workspace));
    setIsLeaving(false);
    if (next) setStatus(next);
    else read();
  };
  const cancel = () => {
    isCancelled.current = true;
    void api.githubCancel(workspace);
  };
  const open = async () => {
    if (!code) return;
    await navigator.clipboard.writeText(code.code).catch(() => {});
    await work(() => openPage(code.page));
  };
  return (
    <Group title="GitHub">
      <Rows>
        {[
          <Row
            key="github"
            title={status?.state === "signedIn" ? status.name || "Signed in" : "Issues and pull requests"}
            badge={status?.state === "signedIn" && <Badge tone="good">Connected</Badge>}
            actions={
              <>
                {status?.state === "missing" && (
                  <Button size="sm" onClick={() => void work(() => openPage("https://cli.github.com"))}>
                    Install GitHub CLI
                  </Button>
                )}
                {status?.state === "signedOut" && !code && (
                  <Button size="sm" onClick={() => void signIn()}>
                    Connect
                  </Button>
                )}
                {status?.state === "signedIn" && !code && !isLeaving && (
                  <>
                    <Button variant="ghost" size="sm" disabled={isBusy} onClick={() => void signIn()}>
                      Change account
                    </Button>
                    <Button size="sm" disabled={isBusy} onClick={() => setIsLeaving(true)}>
                      Disconnect
                    </Button>
                  </>
                )}
              </>
            }
          >
            {isLeaving && (
              <div className="k-notice" role="alert">
                <p>
                  This signs you out in your terminal too, as both use GitHub’s program <code>gh</code>.
                  If Git uses it, you cannot push until you connect again.
                </p>
                <Button variant="danger" size="sm" disabled={isBusy} onClick={() => void signOut()}>
                  Disconnect
                </Button>
                <Button size="sm" disabled={isBusy} onClick={() => setIsLeaving(false)}>
                  Keep
                </Button>
              </div>
            )}
            {code && (
              <div className="k-notice" role="status">
                <p>
                  Your code is{" "}
                  <strong className="can-select font-k-mono text-k-title">{code.code}</strong>
                  {status?.state === "signedIn" &&
                    ". GitHub takes the account that your browser is signed in to."}
                </p>
                <Button variant="primary" size="sm" onClick={() => void open()}>
                  Copy and open GitHub
                </Button>
                <Button size="sm" onClick={cancel}>
                  Cancel
                </Button>
              </div>
            )}
          </Row>,
        ]}
      </Rows>
    </Group>
  );
}

function Servers(props: PanelProps & { onChanged: () => void }) {
  const { view, workspace, change, work, isBusy, onChanged } = props;
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [signingIn, setSigningIn] = useState<string | null>(null);
  const tryOut = async (name: string) => {
    const lines = await work(() => api.tryServer(workspace, name));
    if (lines) setAnswers((all) => ({ ...all, [name]: lines }));
  };
  const signIn = async (name: string) => {
    setSigningIn(name);
    const done = await work(() => api.signInToServer(workspace, name).then(() => true));
    setSigningIn(null);
    if (!done) return;
    onChanged();
    void tryOut(name);
  };
  return (
    <Group title="MCP servers">
      <Rows>
        {view.servers.map((server) => (
          <Row
            key={server.name}
            title={server.name}
            about={server.target}
            badge={!server.isOwn && <Badge>project or plugin</Badge>}
            onRemove={
              server.isOwn ? () => change({ type: "removeServer", name: server.name }) : undefined
            }
            actions={
              <>
                {server.isRemote && (
                  <Button variant="ghost" size="sm" disabled={isBusy} onClick={() => void signIn(server.name)}>
                    {signingIn === server.name ? "Waiting for your browser" : "Sign in"}
                  </Button>
                )}
                <Button variant="ghost" size="sm" disabled={isBusy} onClick={() => void tryOut(server.name)}>
                  Test
                </Button>
              </>
            }
          >
            {answers[server.name]?.map((line, index) => (
              <p key={index} className="can-select text-k-small text-k-muted" role="status">
                {line}
              </p>
            ))}
          </Row>
        ))}
      </Rows>
      <AddForm
        label="Add server"
        isBusy={isBusy}
        fields={[
          { name: "name", label: "Name", example: "linear" },
          { name: "target", label: "Address or command", example: "https://… or npx -y some-server" },
          { name: "env", label: "Variables", example: "NAME=value", isOptional: true },
          { name: "key", label: "Variable with the key", example: "LINEAR_TOKEN", isOptional: true },
        ]}
        onAdd={({ name, target, env, key }) =>
          change({ type: "addServer", name, target, env: fromVariables(env), keyVariable: key || null })
        }
      />
    </Group>
  );
}

function Plugins({ view, change, isBusy }: PanelProps) {
  return (
    <Group title="Plugins">
      <Rows>
        {view.plugins.map((plugin) => (
          <Row
            key={plugin.name}
            title={plugin.name}
            about={plugin.description}
            badge={!plugin.everywhere && <Badge>project</Badge>}
            onRemove={() => change({ type: "removePlugin", name: plugin.name })}
            actions={
              <Switch
                label={`Use ${plugin.name}`}
                checked={plugin.isOn}
                disabled={isBusy}
                onChange={(on) => void change({ type: "turnPlugin", name: plugin.name, on })}
              />
            }
          >
            {plugin.needsTrust && (
              <div className="k-notice mt-1">
                <p>
                  Wants to run programs ({plugin.runs.join(", ")}). Read{" "}
                  <code className="can-select">{plugin.folder}</code> first.
                </p>
                <Button
                  size="sm"
                  disabled={isBusy}
                  onClick={() =>
                    void change({ type: "trustPlugin", name: plugin.name, digest: plugin.digest })
                  }
                >
                  Trust
                </Button>
              </div>
            )}
          </Row>
        ))}
      </Rows>
      <AddForm
        label="Install plugin"
        isBusy={isBusy}
        fields={[{ name: "source", label: "Folder or Git address", example: "https://github.com/…" }]}
        onAdd={({ source }) => change({ type: "installPlugin", source })}
      />
    </Group>
  );
}
