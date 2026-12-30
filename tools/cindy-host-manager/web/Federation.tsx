import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { accountName, lastAccountText, signedIn } from "./accounts";
import {
  Api,
  ApiError,
  type CachedInstance,
  type HostInfo,
  type Instance,
} from "./api";
import { errorText, type Key } from "./i18n";

interface Node {
  id: string;
  name: string;
  online: boolean;
  lastSeen: string | null;
  /** Last synced copy; the central sends it only while the node is offline. */
  inventory?: { syncedAt: string; instances: CachedInstance[] };
}
interface Enrollment {
  node: Node;
  enrollmentToken: string;
  expiresAt: string;
}
type Inventory = { instances?: Instance[]; failed?: boolean };
/** "unsupported": the node runs an older Manager without GET /api/host. */
type HostState = HostInfo | "unsupported" | "failed";
type T = (key: Key) => string;

const fill = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? ""));

function placeText(egress: NonNullable<HostInfo["egress"]>) {
  const parts = [egress.city, egress.region, egress.country].filter(
    (value, index, all) => value && all.indexOf(value) === index,
  );
  return parts.join(" · ");
}
const hostInfo = (host: HostState | undefined) =>
  host && typeof host === "object" ? host : undefined;
const gb = (bytes: number) => Math.round((bytes / 1024 ** 3) * 10) / 10;
/** Share of memory in use, or undefined for nodes that predate the usage field. */
const memoryUsedPercent = (host: HostInfo) =>
  host.memoryAvailableBytes === undefined || !host.memoryBytes
    ? undefined
    : Math.min(
        100,
        Math.max(
          0,
          Math.round(
            ((host.memoryBytes - host.memoryAvailableBytes) / host.memoryBytes) * 100,
          ),
        ),
      );
const memoryText = (host: HostInfo, t: T) => {
  const pct = memoryUsedPercent(host);
  const memory =
    pct === undefined
      ? `${gb(host.memoryBytes)} GB ${t("memory")}`
      : fill(t("memoryUsage"), {
          used: gb(host.memoryBytes - host.memoryAvailableBytes!),
          total: gb(host.memoryBytes),
          pct,
        });
  return `${host.cpus} ${t("cpuCores")} · ${memory}`;
};
function MemoryBar({ host }: { host: HostInfo }) {
  const pct = memoryUsedPercent(host);
  if (pct === undefined) return null;
  return (
    <span className="memory-bar" aria-hidden="true">
      <span style={{ width: `${pct}%` }} />
    </span>
  );
}
const failedState = (state: Instance["state"]) =>
  state === "error" || state === "missing";

const ICONS = {
  layers: (
    <>
      <path d="M12 3 3 8l9 5 9-5-9-5z" />
      <path d="m3 13 9 5 9-5" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  refresh: (
    <>
      <path d="M20 11a8 8 0 1 0-2.3 5.7" />
      <path d="M20 4v7h-7" />
    </>
  ),
  copy: (
    <>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15V6a2 2 0 0 1 2-2h9" />
    </>
  ),
  more: (
    <>
      <circle cx="5" cy="12" r="1" />
      <circle cx="12" cy="12" r="1" />
      <circle cx="19" cy="12" r="1" />
    </>
  ),
  pin: (
    <>
      <path d="M12 21s-7-6.1-7-11.5A7 7 0 0 1 19 9.5C19 14.9 12 21 12 21z" />
      <circle cx="12" cy="9.5" r="2.5" />
    </>
  ),
  grid: (
    <>
      <rect x="4" y="4" width="7" height="7" rx="1.5" />
      <rect x="13" y="4" width="7" height="7" rx="1.5" />
      <rect x="4" y="13" width="7" height="7" rx="1.5" />
      <rect x="13" y="13" width="7" height="7" rx="1.5" />
    </>
  ),
  list: <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />,
  chevron: <path d="m9 6 6 6-6 6" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  trash: (
    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
  ),
} as const;

function Icon({ name, size = 16 }: { name: keyof typeof ICONS; size?: number }) {
  return (
    <svg
      className="ui-icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      {ICONS[name]}
    </svg>
  );
}

function CopyButton({ value, t }: { value: string; t: T }) {
  return (
    <button
      type="button"
      className="copy-button"
      aria-label={t("copy")}
      title={t("copy")}
      onClick={() => void navigator.clipboard?.writeText(value)}
    >
      <Icon name="copy" size={14} />
    </button>
  );
}

/** Dropdown of node actions; closes on outside click and Escape. */
function NodeMenu({
  open,
  onToggle,
  onClose,
  t,
  children,
  large = false,
}: {
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  t: T;
  children: ReactNode;
  large?: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as globalThis.Node)) onClose();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open, onClose]);
  return (
    <div className="menu-wrap" ref={root}>
      <button
        type="button"
        className={`icon-button${large ? "" : " sm"}`}
        aria-label={t("moreActions")}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={onToggle}
      >
        <Icon name="more" />
      </button>
      {open && (
        <div className="node-menu" role="menu">
          {children}
        </div>
      )}
    </div>
  );
}

/** Public IP block of a node card. */
function EgressBlock({
  host,
  online,
  t,
}: {
  host: HostInfo;
  online: boolean;
  t: T;
}) {
  const egress = host.egress;
  return (
    <div className="egress">
      <div className="egress-label">{t("publicIp")}</div>
      <div className="egress-row">
        {egress ? (
          <>
            <span className="egress-ip">{egress.ip}</span>
            <CopyButton value={egress.ip} t={t} />
          </>
        ) : (
          <span className="egress-pending">
            {host.egressChecking && (
              <span className="spinner" aria-hidden="true" />
            )}
            {t(
              host.egressChecking
                ? "egressChecking"
                : host.egressFailed
                  ? "egressFailed"
                  : "unknown",
            )}
          </span>
        )}
      </div>
      <div className="egress-place">
        {egress && placeText(egress) ? (
          <>
            <Icon name="pin" size={14} />
            <span>{placeText(egress)}</span>
            {!online && <span className="faint">· {t("lastKnown")}</span>}
          </>
        ) : (
          <span className="faint">{t("locationPending")}</span>
        )}
      </div>
    </div>
  );
}

// The selected node lives in the URL so management is its own page: browser
// Back returns to the overview and a reload reopens the same node.
const machineHash = (id: string) => `#/machines/${encodeURIComponent(id)}`;
function machineFromHash(): string {
  const match = /^#\/machines\/([^/]+)$/.exec(location.hash);
  if (!match) return "";
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return "";
  }
}
const overviewUrl = () => location.pathname + location.search;

/** Read-only copy of an offline node's instances and accounts. */
function CachedInventoryTable({
  inventory,
  t,
}: {
  inventory: NonNullable<Node["inventory"]>;
  t: T;
}) {
  const account = (item: CachedInstance, kind: "cindy" | "provider") => {
    const state = item.authentication?.[kind];
    return signedIn(item, kind) ? (
      <span>{accountName(item.accounts?.[kind]) ?? t("accountUnavailable")}</span>
    ) : (
      <>
        <span className="muted">
          {t(state === "missing" ? "authMissing" : "unknown")}
        </span>
        <div className="cell-sub">{lastAccountText(item, kind, t)}</div>
      </>
    );
  };
  return (
    <section className="cached-inventory" aria-label={t("cachedInstances")}>
      <h2>{t("cachedInstances")}</h2>
      <p className="faint">
        {fill(t("cachedAt"), {
          time: new Date(inventory.syncedAt).toLocaleString(),
        })}
      </p>
      {inventory.instances.length ? (
        <table className="node-table static">
          <thead>
            <tr>
              <th>{t("name")}</th>
              <th>{t("cachedState")}</th>
              <th>{t("cindy")}</th>
              <th>{t("provider")}</th>
            </tr>
          </thead>
          <tbody>
            {inventory.instances.map((item) => (
              <tr key={item.id}>
                <td>
                  {item.name}
                  <div className="cell-sub">
                    {item.engine === "codex" ? "Codex" : "Claude Code"}
                  </div>
                </td>
                <td>{t(item.state)}</td>
                <td>{account(item, "cindy")}</td>
                <td>{account(item, "provider")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="faint">{t("empty")}</p>
      )}
    </section>
  );
}

/** The central keeps node metadata and a display copy of accounts; management stays node-bound. */
export function Federation({
  api,
  t,
  onSessionExpired,
  renderManager,
  railFooter,
}: {
  api: Api;
  t: T;
  onSessionExpired: () => void;
  renderManager: (api: Api) => ReactNode;
  /** Language, appearance and sign-out controls owned by the App. */
  railFooter?: ReactNode;
}) {
  const [nodes, setNodes] = useState<Node[]>([]);
  const [inventories, setInventories] = useState<Record<string, Inventory>>({});
  const [hosts, setHosts] = useState<Record<string, HostState>>({});
  const [loaded, setLoaded] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [selected, setSelected] = useState(machineFromHash);
  const [layout, setLayout] = useState<"cards" | "list">("cards");
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const mounted = useRef(true);
  const main = useRef<HTMLElement>(null);
  const managementTitle = useRef<HTMLHeadingElement>(null);
  const epoch = useRef(0);
  const reading = useRef(false);
  const callbacks = useRef({ t, onSessionExpired });
  callbacks.current = { t, onSessionExpired };
  const scopedApi = (id: string) => {
    const scoped = new Api(`/api/federation/nodes/${encodeURIComponent(id)}/api`);
    scoped.csrf = api.csrf;
    return scoped;
  };
  const binding = useMemo(
    () => (selected ? { id: selected, api: scopedApi(selected) } : null),
    [api, selected],
  );
  const node = nodes.find((value) => value.id === selected);
  const showingMachine = !!node;
  useEffect(() => {
    main.current?.scrollTo?.({ top: 0 });
    if (showingMachine) managementTitle.current?.focus({ preventScroll: true });
  }, [showingMachine, selected]);
  useEffect(() => {
    const sync = () => setSelected(machineFromHash());
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  useEffect(() => {
    // A revoked or unknown node cannot keep the management page open.
    if (loaded && selected && !nodes.some((value) => value.id === selected)) {
      history.replaceState(null, "", overviewUrl());
      setSelected("");
    }
  }, [loaded, nodes, selected]);
  function choose(id: string) {
    // Entering from the overview adds one history entry; switching nodes
    // inside the page replaces it, so Back always returns to the overview.
    const entry = { cindyMachine: id };
    if (selected) history.replaceState(entry, "", machineHash(id));
    else history.pushState(entry, "", machineHash(id));
    setSelected(id);
    setMenuFor(null);
  }
  function backToOverview() {
    if (!selected) return;
    if ((history.state as { cindyMachine?: string } | null)?.cindyMachine)
      history.back();
    else history.replaceState(null, "", overviewUrl());
    setSelected("");
    setMenuFor(null);
  }
  function failure(value: unknown) {
    if (!mounted.current) return;
    if (value instanceof ApiError && value.status === 401) {
      setEnrollment(null);
      setAdding(false);
      callbacks.current.onSessionExpired();
    } else
      setError(
        value instanceof ApiError
          ? errorText(value.code, callbacks.current.t)
          : callbacks.current.t("requestFailed"),
      );
  }
  async function refresh() {
    if (reading.current) return;
    reading.current = true;
    const current = ++epoch.current;
    const valid = () => mounted.current && current === epoch.current;
    try {
      const result = await api.request<{ nodes: Node[] }>("/federation/nodes");
      if (!valid()) return;
      setNodes(result.nodes);
      setInventories((previous) =>
        Object.fromEntries(
          result.nodes
            .filter((node) => node.online && previous[node.id])
            .map((node) => [node.id, previous[node.id]]),
        ),
      );
      setHosts((previous) =>
        Object.fromEntries(
          result.nodes
            .filter((node) => previous[node.id])
            .map((node) => [node.id, previous[node.id]]),
        ),
      );
      setLoaded(true);
      setUpdatedAt(new Date());
      setError("");
      // Publish each result independently: an unavailable node cannot block peers.
      void Promise.allSettled(
        result.nodes
          .filter((value) => value.online)
          .map(async (value) => {
            const scoped = new Api(
              `/api/federation/nodes/${encodeURIComponent(value.id)}/api`,
            );
            // Host facts are independent of the inventory; older Managers lack them.
            void scoped.request<HostInfo>("/host").then(
              (host) => {
                if (valid())
                  setHosts((previous) => ({ ...previous, [value.id]: host }));
              },
              (error) => {
                if (!valid()) return;
                setHosts((previous) => ({
                  ...previous,
                  [value.id]:
                    error instanceof ApiError && error.status === 404
                      ? "unsupported"
                      : (previous[value.id] ?? "failed"),
                }));
              },
            );
            try {
              const result = await scoped.request<{ instances: Instance[] }>(
                "/instances",
              );
              if (valid())
                setInventories((previous) => ({
                  ...previous,
                  [value.id]: { instances: result.instances },
                }));
            } catch (error) {
              if (valid()) {
                setInventories((previous) => ({
                  ...previous,
                  [value.id]: { failed: true },
                }));
                if (error instanceof ApiError && error.status === 401)
                  failure(error);
              }
            }
          }),
      );
    } catch (error) {
      if (valid()) failure(error);
    } finally {
      reading.current = false;
    }
  }
  useEffect(() => {
    mounted.current = true;
    void refresh();
    // Fleet state changes slowly; poll reads once a minute and only while the
    // page is visible. Returning to the page, focus and reconnect refresh at once.
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "hidden") void refresh();
    }, 60_000);
    const recover = () => void refresh();
    const visible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    window.addEventListener("focus", recover);
    window.addEventListener("online", recover);
    document.addEventListener("visibilitychange", visible);
    return () => {
      mounted.current = false;
      epoch.current++;
      window.clearInterval(timer);
      window.removeEventListener("focus", recover);
      window.removeEventListener("online", recover);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [api]);
  useEffect(() => {
    if (!enrollment) return;
    // The one-time code is useless after expiry; drop it from memory.
    const timer = window.setTimeout(
      () => {
        setEnrollment(null);
        setAdding(false);
      },
      Math.max(0, Date.parse(enrollment.expiresAt) - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [enrollment]);
  async function mutate(action: () => Promise<void>) {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      await action();
    } catch (error) {
      failure(error);
    } finally {
      if (mounted.current) setPending(false);
    }
  }
  function recheck(nodeId: string) {
    setMenuFor(null);
    void mutate(async () => {
      const host = await scopedApi(nodeId).request<HostInfo>(
        "/host/egress",
        "POST",
      );
      if (mounted.current)
        setHosts((previous) => ({ ...previous, [nodeId]: host }));
    });
  }
  function revoke(value: Node) {
    setMenuFor(null);
    if (!confirm(`${t("revokeConfirm")}\n${value.name}`)) return;
    void mutate(async () => {
      await api.request(
        `/federation/nodes/${encodeURIComponent(value.id)}`,
        "DELETE",
      );
      if (!mounted.current) return;
      epoch.current++;
      setNodes((previous) => previous.filter((node) => node.id !== value.id));
      setInventories((previous) => {
        const next = { ...previous };
        delete next[value.id];
        return next;
      });
    });
  }
  const closeMenu = () => setMenuFor(null);
  const closeAdd = () => {
    setAdding(false);
    setEnrollment(null);
  };

  const status = (value: Node) =>
    t(value.online ? "machineOnline" : "machineOffline");
  const menuItems = (value: Node) => (
    <>
      {value.online && hostInfo(hosts[value.id]) && (
        <button
          type="button"
          role="menuitem"
          disabled={pending || hostInfo(hosts[value.id])?.egressChecking}
          onClick={() => recheck(value.id)}
        >
          <Icon name="refresh" size={14} />
          {t("recheckEgress")}
        </button>
      )}
      <button
        type="button"
        role="menuitem"
        className="danger"
        disabled={pending}
        onClick={() => revoke(value)}
      >
        <Icon name="trash" size={14} />
        {t("revokeMachine")}
      </button>
    </>
  );

  const errorBanner = error && (
    <p role="alert" className="error fleet-error">
      {error}
    </p>
  );

  let content: ReactNode;
  if (node) {
    const host = hostInfo(hosts[node.id]);
    const egress = host?.egress;
    const cell = (label: Key, value: ReactNode, copy?: string) => (
      <div>
        <div className="node-info-label">{t(label)}</div>
        <div className="node-info-value">
          {value}
          {copy && <CopyButton value={copy} t={t} />}
        </div>
      </div>
    );
    content = (
      <section
        className="node-page"
        aria-label={`${t("manageMachine")} · ${node.name}`}
      >
        <div className="fleet-page">
          <div className="crumb">
            <button type="button" onClick={backToOverview}>
              {t("machines")}
            </button>
            <Icon name="chevron" size={12} />
            <span>{node.name}</span>
          </div>
          <div className="node-head">
            <div>
              <h1 ref={managementTitle} tabIndex={-1}>
                {node.name}
                <span className="status-pill">
                  <span className={`dot ${node.online ? "ok" : ""}`} />
                  {status(node)}
                </span>
              </h1>
              {host && (
                <p>
                  {host.hostname} · {host.os} · {host.arch}
                </p>
              )}
            </div>
            <div className="node-head-actions">
              {node.online && host && (
                <button
                  type="button"
                  disabled={pending || host.egressChecking}
                  onClick={() => recheck(node.id)}
                >
                  <Icon name="refresh" />
                  {t("recheckEgress")}
                </button>
              )}
              <NodeMenu
                large
                open={menuFor === `page:${node.id}`}
                onToggle={() =>
                  setMenuFor((value) =>
                    value === `page:${node.id}` ? null : `page:${node.id}`,
                  )
                }
                onClose={closeMenu}
                t={t}
              >
                {menuItems(node)}
              </NodeMenu>
            </div>
          </div>
          {errorBanner}
          {hosts[node.id] === "unsupported" && (
            <p className="fleet-note">{t("hostInfoUnsupported")}</p>
          )}
          {host && (
            <div className="node-info">
              {cell(
                "publicIp",
                egress ? (
                  <span className="mono strong">{egress.ip}</span>
                ) : (
                  <span className="muted">
                    {host.egressChecking && (
                      <span className="spinner" aria-hidden="true" />
                    )}
                    {t(
                      host.egressChecking
                        ? "egressChecking"
                        : host.egressFailed
                          ? "egressFailed"
                          : "unknown",
                    )}
                  </span>
                ),
                egress?.ip,
              )}
              {cell(
                "machineLocation",
                egress && placeText(egress) ? (
                  <>
                    <Icon name="pin" size={14} />
                    <span>{placeText(egress)}</span>
                  </>
                ) : (
                  <span className="faint">{t("locationPending")}</span>
                ),
              )}
              {cell(
                "lastChecked",
                <span className="muted">
                  {egress
                    ? new Date(egress.checkedAt).toLocaleString()
                    : t(host.egressChecking ? "egressChecking" : "unknown")}
                </span>,
              )}
              {cell(
                "lanIp",
                <span className="mono">
                  {host.addresses.join(", ") || t("unknown")}
                </span>,
                host.addresses[0],
              )}
              {cell("system", <span>{`${host.os} · ${host.arch}`}</span>)}
              {cell(
                "hardware",
                <span className="memory-cell">
                  <span>{memoryText(host, t)}</span>
                  <MemoryBar host={host} />
                </span>,
              )}
            </div>
          )}
          {!node.online && (
            <div className="fleet-note">
              <p role="status">{t("offlineNote")}</p>
              <p>
                {t("lastSeen")}:{" "}
                {node.lastSeen
                  ? new Date(node.lastSeen).toLocaleString()
                  : t("neverConnected")}
              </p>
            </div>
          )}
          {!node.online && node.inventory && (
            <CachedInventoryTable inventory={node.inventory} t={t} />
          )}
        </div>
        {node.online && binding?.id === node.id && (
          <div className="node-manager" key={node.id}>
            {renderManager(binding.api)}
          </div>
        )}
      </section>
    );
  } else {
    const online = nodes.filter((value) => value.online);
    const instances = online.flatMap(
      (value) => inventories[value.id]?.instances ?? [],
    );
    const running = instances.filter((item) => item.state === "running").length;
    const failed = instances.filter((item) => failedState(item.state)).length;
    const regions = new Set(
      nodes
        .map((value) => hostInfo(hosts[value.id])?.egress?.country)
        .filter(Boolean),
    ).size;
    const offline = nodes.length - online.length;
    content = (
      <section className="fleet-page" aria-label={t("machines")}>
        {!loaded ? (
          <p>{t("loading")}</p>
        ) : !nodes.length ? (
          <>
            {errorBanner}
            <div className="empty-state">
              <div className="empty-state-glyph" aria-hidden="true">
                <Icon name="layers" size={22} />
              </div>
              <h2>{t("noNodesTitle")}</h2>
              <p>{t("noNodesBody")}</p>
              <button
                type="button"
                className="primary"
                onClick={() => setAdding(true)}
              >
                <Icon name="plus" />
                {t("addFirstNode")}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="overview-bar">
              <div className="status-line" aria-label={t("nodeStatus")}>
                <span className="strong">
                  <span className="dot ok" />
                  {fill(t("nodesOnline"), { n: online.length })}
                </span>
                {offline > 0 && (
                  <span>
                    <span className="dot" />
                    {fill(t("nodesOffline"), { n: offline })}
                  </span>
                )}
                <i className="sep" />
                <span>
                  {fill(t("instancesRunning"), {
                    a: running,
                    b: instances.length,
                  })}
                </span>
                {failed > 0 && (
                  <span className="alert">
                    <span className="dot err" />
                    {fill(t("instancesFailed"), { n: failed })}
                  </span>
                )}
                {regions > 0 && (
                  <>
                    <i className="sep" />
                    <span>{fill(t("exitRegions"), { n: regions })}</span>
                  </>
                )}
                {updatedAt && (
                  <>
                    <i className="sep" />
                    <span className="faint">
                      {fill(t("updatedAt"), {
                        time: updatedAt.toLocaleTimeString(),
                      })}
                    </span>
                  </>
                )}
              </div>
              <div className="overview-actions">
                <div
                  className="segmented"
                  role="group"
                  aria-label={t("viewLabel")}
                >
                  {(["cards", "list"] as const).map((value) => (
                    <button
                      type="button"
                      key={value}
                      aria-pressed={layout === value}
                      onClick={() => setLayout(value)}
                    >
                      <Icon name={value === "cards" ? "grid" : "list"} size={14} />
                      {t(value === "cards" ? "viewCards" : "viewList")}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={t("refresh")}
                  title={t("refresh")}
                  disabled={pending}
                  onClick={() => void refresh()}
                >
                  <Icon name="refresh" />
                </button>
                <button
                  type="button"
                  className="primary"
                  onClick={() => setAdding(true)}
                >
                  <Icon name="plus" />
                  {t("addMachine")}
                </button>
              </div>
            </div>
            {errorBanner}
            {layout === "cards" ? (
              <div className="node-grid">
                {nodes.map((value) => {
                  const host = hostInfo(hosts[value.id]);
                  const inventory = inventories[value.id];
                  const list = inventory?.instances ?? [];
                  const count = (state: "running" | "stopped" | "failed") =>
                    list.filter((item) =>
                      state === "failed"
                        ? failedState(item.state)
                        : state === "stopped"
                          ? item.state === "stopped" || item.state === "archived"
                          : item.state === state,
                    ).length;
                  const total = list.length || 1;
                  return (
                    <article
                      className={`node-card${value.online ? "" : " offline"}`}
                      key={value.id}
                    >
                      <div className="node-card-top">
                        <div className="node-card-title">
                          <h3>
                            <span
                              className={`dot ${value.online ? "ok" : ""}`}
                            />
                            {value.name}
                          </h3>
                          <div className="node-card-sub">
                            {host
                              ? `${host.hostname} · ${host.os} · ${host.arch}`
                              : status(value)}
                          </div>
                        </div>
                        <NodeMenu
                          open={menuFor === value.id}
                          onToggle={() =>
                            setMenuFor((current) =>
                              current === value.id ? null : value.id,
                            )
                          }
                          onClose={closeMenu}
                          t={t}
                        >
                          {menuItems(value)}
                        </NodeMenu>
                      </div>
                      {host ? (
                        <>
                          <EgressBlock host={host} online={value.online} t={t} />
                          <dl className="node-facts">
                            <div>
                              <dt>{t("lanIp")}</dt>
                              <dd className="mono">
                                {host.addresses.join(", ") || t("unknown")}
                              </dd>
                            </div>
                            <div>
                              <dt>{t("hardware")}</dt>
                              <dd>{memoryText(host, t)}</dd>
                            </div>
                          </dl>
                        </>
                      ) : (
                        hosts[value.id] === "unsupported" && (
                          <p className="fleet-note">
                            {t("hostInfoUnsupported")}
                          </p>
                        )
                      )}
                      <div className="node-instances">
                        {!value.online ? (
                          <p className="faint">
                            {fill(t("offlineSince"), {
                              time: value.lastSeen
                                ? new Date(value.lastSeen).toLocaleString()
                                : t("neverConnected"),
                            })}
                          </p>
                        ) : inventory?.failed ? (
                          <p role="status">{t("inventoryUnavailable")}</p>
                        ) : !inventory?.instances ? (
                          <p className="faint">{t("loading")}</p>
                        ) : (
                          <>
                            <div className="instance-bar" aria-hidden="true">
                              {(["running", "failed", "stopped"] as const).map(
                                (state) =>
                                  count(state) > 0 && (
                                    <span
                                      key={state}
                                      className={state}
                                      style={{
                                        width: `${(count(state) / total) * 100}%`,
                                      }}
                                    />
                                  ),
                              )}
                            </div>
                            <div className="instance-legend">
                              <span>
                                <span className="dot ok" />
                                {count("running")} {t("running")}
                              </span>
                              <span>
                                <span className="dot" />
                                {count("stopped")} {t("stopped")}
                              </span>
                              {count("failed") > 0 && (
                                <span>
                                  <span className="dot err" />
                                  {count("failed")} {t("error")}
                                </span>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                      <div className="node-card-foot">
                        <button
                          type="button"
                          className="sm"
                          disabled={!value.online && !value.inventory}
                          onClick={() => choose(value.id)}
                        >
                          {t(
                            !value.online && value.inventory
                              ? "viewCached"
                              : "manageMachine",
                          )}
                          <Icon name="chevron" size={14} />
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <table className="node-table">
                <thead>
                  <tr>
                    <th>{t("machineName")}</th>
                    <th>{t("nodeState")}</th>
                    <th>{t("publicIp")}</th>
                    <th className="hide-narrow">{t("machineLocation")}</th>
                    <th className="hide-narrow">{t("instances")}</th>
                    <th className="hide-narrow">{t("system")}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {nodes.map((value) => {
                    const host = hostInfo(hosts[value.id]);
                    const egress = host?.egress;
                    return (
                      <tr key={value.id} onClick={() => choose(value.id)}>
                        <td>
                          <button
                            type="button"
                            className="link-button"
                            onClick={(event) => {
                              event.stopPropagation();
                              choose(value.id);
                            }}
                          >
                            {value.name}
                          </button>
                          {host?.addresses[0] && (
                            <div className="cell-sub mono">
                              {host.addresses[0]}
                            </div>
                          )}
                        </td>
                        <td>
                          <span className="status-pill">
                            <span
                              className={`dot ${value.online ? "ok" : ""}`}
                            />
                            {status(value)}
                          </span>
                        </td>
                        <td className="mono">
                          {egress?.ip ??
                            (host?.egressChecking ? t("egressChecking") : "—")}
                        </td>
                        <td className="hide-narrow">
                          {(egress && placeText(egress)) || "—"}
                        </td>
                        <td className="hide-narrow">
                          {value.online
                            ? (inventories[value.id]?.instances?.length ?? "—")
                            : "—"}
                        </td>
                        <td className="hide-narrow muted">
                          {host ? `${host.os} · ${host.arch}` : "—"}
                        </td>
                        <td className="chevron-cell">
                          <Icon name="chevron" size={14} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </>
        )}
      </section>
    );
  }

  return (
    <div className="fleet-shell federation">
      <aside className="fleet-rail">
        <div className="fleet-brand">
          <div className="fleet-brand-mark" aria-hidden="true">
            &gt;_
          </div>
          <div>
            <b>{t("title")}</b>
            <span>{t("centralBrand")}</span>
          </div>
        </div>
        <nav className="fleet-nav" aria-label={t("machines")}>
          <button
            type="button"
            className="fleet-nav-item"
            aria-current={node ? undefined : "page"}
            onClick={backToOverview}
          >
            <Icon name="layers" />
            <span className="fleet-nav-name">{t("allMachines")}</span>
            <span className="fleet-nav-count">{nodes.length}</span>
          </button>
          <div className="fleet-nav-label">
            <span>{t("machines")}</span>
            <button
              type="button"
              className="icon-button sm"
              aria-label={t("addMachine")}
              title={t("addMachine")}
              onClick={() => setAdding(true)}
            >
              <Icon name="plus" />
            </button>
          </div>
          <ul>
            {nodes.map((value) => {
              const count = inventories[value.id]?.instances?.length;
              return (
                <li key={value.id}>
                  <button
                    type="button"
                    className="fleet-nav-item"
                    aria-current={value.id === node?.id ? "page" : undefined}
                    aria-label={`${value.name} · ${status(value)}`}
                    title={value.name}
                    onClick={() => choose(value.id)}
                  >
                    <span
                      className={`dot ${value.online ? "ok" : ""}`}
                      aria-hidden="true"
                    />
                    <span className="fleet-nav-name">{value.name}</span>
                    <span className="fleet-nav-count" aria-hidden="true">
                      {value.online ? (count ?? "") : t("machineOffline")}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
        {railFooter && <div className="fleet-rail-foot">{railFooter}</div>}
      </aside>
      <main className="fleet-main" ref={main}>
        {content}
      </main>
      {adding && (
        <AddNodeDialog
          t={t}
          pending={pending}
          enrollment={enrollment}
          onClose={closeAdd}
          onSubmit={(name) =>
            void mutate(async () => {
              const result = await api.request<Enrollment>(
                "/federation/nodes",
                "POST",
                { name },
              );
              if (!mounted.current) return;
              epoch.current++;
              setNodes((previous) => [
                ...previous.filter((value) => value.id !== result.node.id),
                result.node,
              ]);
              setEnrollment(result);
            })
          }
        />
      )}
    </div>
  );
}

/** Two steps: name the node, then show the one-time connection code (memory only). */
function AddNodeDialog({
  t,
  pending,
  enrollment,
  onClose,
  onSubmit,
}: {
  t: T;
  pending: boolean;
  enrollment: Enrollment | null;
  onClose: () => void;
  onSubmit: (name: string) => void;
}) {
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [onClose]);
  const command = `read -r -s -p "${t("enrollmentToken")}: " cindyEnrollmentCode
printf '\\n'
printf '%s' "$cindyEnrollmentCode" | CINDY_MANAGER_CENTRAL_ORIGIN='${location.origin}' node dist/main.js connect
unset cindyEnrollmentCode`;
  return (
    <div
      className="modal-scrim"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="modal-panel add-node"
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-node-title"
      >
        <div className="modal-head">
          <div>
            <h3 id="add-node-title">{t("addMachine")}</h3>
            <p className="modal-sub">{t("addNodeIntro")}</p>
          </div>
          <button
            type="button"
            className="icon-button sm"
            aria-label={t("close")}
            onClick={onClose}
          >
            <Icon name="close" />
          </button>
        </div>
        <ol className="steps">
          <li className={enrollment ? "" : "on"}>
            <b>1</b>
            {t("stepName")}
          </li>
          <li className={enrollment ? "on" : ""}>
            <b>2</b>
            {t("stepConnect")}
          </li>
        </ol>
        {enrollment ? (
          <section className="enrollment" aria-label={t("enrollment")}>
            <p className="field-hint">{t("enrollmentNote")}</p>
            <p className="field-hint">
              {t("centralAddress")}: <code>{location.origin}</code>
            </p>
            <p className="field-hint">{t("enrollmentCommand")}</p>
            <div className="code-block">
              <pre>
                <code>{command}</code>
              </pre>
              <CopyButton value={command} t={t} />
            </div>
            <label>
              {t("enrollmentToken")}
              <span className="token-field">
                <input
                  readOnly
                  value={enrollment.enrollmentToken}
                  autoComplete="off"
                />
                <CopyButton value={enrollment.enrollmentToken} t={t} />
              </span>
            </label>
            <p className="field-hint">
              {t("expires")}: {new Date(enrollment.expiresAt).toLocaleString()}
            </p>
            <div className="modal-footer">
              <button type="button" onClick={onClose}>
                {t("done")}
              </button>
            </div>
          </section>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const name = String(
                new FormData(event.currentTarget).get("name") ?? "",
              ).trim();
              if (name) onSubmit(name);
            }}
          >
            <label>
              {t("machineName")}
              <input
                name="name"
                required
                maxLength={100}
                disabled={pending}
                autoFocus
              />
            </label>
            <div className="modal-footer">
              <button type="button" onClick={onClose}>
                {t("cancel")}
              </button>
              <button className="primary" disabled={pending}>
                {t("generateCode")}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
