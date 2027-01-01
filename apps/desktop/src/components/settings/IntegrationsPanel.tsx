import { Badge, Button, Switch } from "@kestrel-code/ui/react";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { fromVariables } from "../../lib/settings";
import { api, openPage } from "../../lib/tauri";
import type { GitHubStatus, GitLabStatus, PageCode } from "../../types";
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
      <GitLab {...props} />
      <Servers {...props} />
      <Plugins {...props} />
    </>
  );
}

/** Signing in on a page of a website, with a code. */
function usePageSignIn<S>(
  work: PanelProps["work"],
  calls: { finish: () => Promise<S>; cancel: () => Promise<void> },
  onDone: (status: S) => void,
) {
  const [code, setCode] = useState<PageCode | null>(null);
  const isCancelled = useRef(false);
  const stop = useRef(calls.cancel);
  stop.current = calls.cancel;
  useEffect(
    () => () => {
      isCancelled.current = true;
      void stop.current();
    },
    [],
  );
  // Waiting is not `work`, as the user can do other things here meanwhile.
  const signIn = async (start: () => Promise<PageCode>) => {
    const started = await work(start);
    if (!started) return false;
    setCode(started);
    isCancelled.current = false;
    const wait = async () => {
      try {
        onDone(await calls.finish());
      } catch (error) {
        if (!isCancelled.current) await work(() => Promise.reject(error));
      }
      setCode(null);
    };
    void wait();
    return true;
  };
  const cancel = () => {
    isCancelled.current = true;
    void calls.cancel();
  };
  return { code, signIn, cancel };
}

function CodeNotice(props: {
  code: PageCode;
  site: string;
  isChange: boolean;
  work: PanelProps["work"];
  onCancel: () => void;
}) {
  const { code, site, work } = props;
  const open = async () => {
    await navigator.clipboard.writeText(code.code).catch(() => {});
    await work(() => openPage(code.page));
  };
  return (
    <div className="k-notice" role="status">
      <p>
        Your code is <strong className="can-select font-k-mono text-k-title">{code.code}</strong>
        {props.isChange && `. ${site} takes the account that your browser is signed in to.`}
      </p>
      <Button variant="primary" size="sm" onClick={() => void open()}>
        Copy and open {site}
      </Button>
      <Button size="sm" onClick={props.onCancel}>
        Cancel
      </Button>
    </div>
  );
}

/** An account, which the user can change or disconnect. */
function AccountRow(props: {
  name: string;
  about?: string;
  site: string;
  program: string;
  isBusy: boolean;
  /** Whether a sign-in goes on, here or for another account. */
  isWaiting: boolean;
  onChange: () => void;
  onDisconnect: () => Promise<void>;
  children?: React.ReactNode;
}) {
  const [isLeaving, setIsLeaving] = useState(false);
  const { isBusy, site } = props;
  return (
    <Row
      title={props.name || "Signed in"}
      about={props.about}
      badge={<Badge tone="good">Connected</Badge>}
      actions={
        !props.isWaiting &&
        !isLeaving && (
          <>
            <Button variant="ghost" size="sm" disabled={isBusy} onClick={props.onChange}>
              Change account
            </Button>
            <Button size="sm" disabled={isBusy} onClick={() => setIsLeaving(true)}>
              Disconnect
            </Button>
          </>
        )
      }
    >
      {isLeaving && (
        <div className="k-notice" role="alert">
          <p>
            This signs you out in your terminal too, as both use {site}’s program{" "}
            <code>{props.program}</code>. If Git uses it, you cannot push until you connect again.
          </p>
          <Button
            variant="danger"
            size="sm"
            disabled={isBusy}
            onClick={() => void props.onDisconnect().then(() => setIsLeaving(false))}
          >
            Disconnect
          </Button>
          <Button size="sm" disabled={isBusy} onClick={() => setIsLeaving(false)}>
            Keep
          </Button>
        </div>
      )}
      {props.children}
    </Row>
  );
}

/** Reads something now, and again when the user comes back, who may have installed a program. */
function useOnReturn(read: () => void) {
  useEffect(() => {
    read();
    window.addEventListener("focus", read);
    return () => window.removeEventListener("focus", read);
  }, [read]);
}

function GitHub({ work, workspace, isBusy }: PanelProps) {
  const [status, setStatus] = useState<GitHubStatus | null>(null);
  const read = useCallback(() => {
    // Without an answer, the button to sign in says what is wrong.
    api.githubStatus(workspace).then(setStatus, () => setStatus({ state: "signedOut" }));
  }, [workspace]);
  useOnReturn(read);
  const { code, signIn, cancel } = usePageSignIn(
    work,
    { finish: () => api.githubFinish(workspace), cancel: () => api.githubCancel(workspace) },
    setStatus,
  );
  const connect = () => void signIn(() => api.githubStart(workspace));
  const disconnect = async () => {
    const next = await work(() => api.githubSignOut(workspace));
    if (next) setStatus(next);
    else read();
  };
  const isIn = status?.state === "signedIn";
  const notice = code && (
    <CodeNotice code={code} site="GitHub" isChange={isIn} work={work} onCancel={cancel} />
  );
  return (
    <Group title="GitHub">
      <Rows>
        {[
          isIn ? (
            <AccountRow
              key="account"
              name={status.name}
              site="GitHub"
              program="gh"
              isBusy={isBusy}
              isWaiting={code !== null}
              onChange={connect}
              onDisconnect={disconnect}
            >
              {notice}
            </AccountRow>
          ) : (
            <Row
              key="none"
              title="Issues and pull requests"
              actions={
                <>
                  {status?.state === "missing" && (
                    <Button size="sm" onClick={() => void work(() => openPage("https://cli.github.com"))}>
                      Install GitHub CLI
                    </Button>
                  )}
                  {status?.state === "signedOut" && !code && (
                    <Button size="sm" disabled={isBusy} onClick={connect}>
                      Connect
                    </Button>
                  )}
                </>
              }
            >
              {notice}
            </Row>
          ),
        ]}
      </Rows>
    </Group>
  );
}

const GITLAB = "gitlab.com";

function GitLab({ work, workspace, isBusy }: PanelProps) {
  const [status, setStatus] = useState<GitLabStatus | null>(null);
  const read = useCallback(() => {
    // Without an answer, the button to sign in says what is wrong.
    const none: GitLabStatus = { state: "installed", accounts: [] };
    api.gitlabStatus(workspace).then(setStatus, () => setStatus(none));
  }, [workspace]);
  useOnReturn(read);
  /** The server that the code is for. */
  const [host, setHost] = useState("");
  const { code, signIn, cancel } = usePageSignIn(
    work,
    { finish: () => api.gitlabFinish(workspace), cancel: () => api.gitlabCancel(workspace) },
    setStatus,
  );
  const connect = (to: string) => {
    setHost(to);
    return signIn(() => api.gitlabStart(workspace, to));
  };
  const disconnect = async (from: string) => {
    const next = await work(() => api.gitlabSignOut(workspace, from));
    if (next) setStatus(next);
    else read();
  };
  const accounts = status?.state === "installed" ? status.accounts : [];
  const isKnown = accounts.some((account) => account.host === host);
  const notice = code && (
    <CodeNotice code={code} site="GitLab" isChange={isKnown} work={work} onCancel={cancel} />
  );
  const rows = accounts.map((account) => (
    <AccountRow
      key={account.host}
      name={account.name}
      about={account.host}
      site="GitLab"
      program="glab"
      isBusy={isBusy}
      isWaiting={code !== null}
      onChange={() => void connect(account.host)}
      onDisconnect={() => disconnect(account.host)}
    >
      {host === account.host && notice}
    </AccountRow>
  ));
  const isOnWebsite = accounts.some((account) => account.host === GITLAB);
  if (!isOnWebsite || (code && !isKnown)) {
    rows.push(
      <Row
        key="none"
        title="Issues and merge requests"
        about={code && !isKnown ? host : GITLAB}
        actions={
          <>
            {status?.state === "missing" && (
              <Button size="sm" onClick={() => void work(() => openPage("https://docs.gitlab.com/cli/"))}>
                Install GitLab CLI
              </Button>
            )}
            {status?.state === "installed" && !code && (
              <Button size="sm" disabled={isBusy} onClick={() => void connect(GITLAB)}>
                Connect
              </Button>
            )}
          </>
        }
      >
        {!isKnown && notice}
      </Row>,
    );
  }
  return (
    <Group title="GitLab">
      <Rows>{rows}</Rows>
      {status?.state === "installed" && !code && (
        <AddForm
          label="Connect your own server"
          isBusy={isBusy}
          fields={[{ name: "host", label: "Address of your GitLab", example: "gitlab.example.com" }]}
          onAdd={(values) => connect(values.host)}
        />
      )}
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
