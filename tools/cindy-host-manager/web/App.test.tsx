// @vitest-environment jsdom
// Tier: unit. Frozen API requires provider/Google logins without an empty email;
// saved authentication from check must remain observable after refreshing inventory.
// Gap: new web entry had no behavioral coverage. Minimal input: stopped instance,
// Google login (empty email), check result with saved credentials, recipient code.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { App } from "./App";
const terminalEvents = vi.hoisted(() => ({
  autoExit: null as number | null,
  lastExit: undefined as undefined | ((code: number) => void),
}));
vi.mock("./Terminal", async () => {
  const { useLayoutEffect } = await import("react");
  return {
    LoginTerminal: ({
      onClose,
      onExit,
    }: {
      onClose: () => void;
      onExit?: (code: number) => void;
    }) => {
      terminalEvents.lastExit = onExit;
      useLayoutEffect(() => {
        if (terminalEvents.autoExit !== null) {
          const code = terminalEvents.autoExit;
          terminalEvents.autoExit = null;
          onExit?.(code);
        }
      }, [onExit]);
      return (
        <>
          <button onClick={onClose}>Close login</button>
          <button onClick={() => onExit?.(0)}>Finish login</button>
          <button onClick={() => onExit?.(130)}>Interrupt login</button>
        </>
      );
    },
  };
});
const calls: {
  path: string;
  body?: Record<string, unknown>;
  method: string;
}[] = [];
let state = "stopped";
let providerStatus = "authenticated";
let checkGate: Promise<void> | undefined;
let checkGateId: string | undefined;
let failedCheckId = "";
let created = false;
let omitAuthentication = false;
let accountSnapshots: Record<string, unknown> = {};
// Saved login summary the node returns in the instance list.
let listSummary: Record<string, unknown> | undefined;
let includeOther = false;
let authenticated = true;
let savedProxyUrl: string | null = null;
let proxyTestFails = false;
let proxyTestGate: Promise<void> | undefined;
let networkList: unknown[] = [];
beforeEach(() => {
  calls.length = 0;
  state = "stopped";
  providerStatus = "authenticated";
  checkGate = undefined;
  checkGateId = undefined;
  failedCheckId = "";
  created = false;
  omitAuthentication = false;
  accountSnapshots = {};
  listSummary = undefined;
  includeOther = false;
  authenticated = true;
  savedProxyUrl = null;
  proxyTestFails = false;
  proxyTestGate = undefined;
  networkList = [];
  terminalEvents.autoExit = null;
  terminalEvents.lastExit = undefined;
  Object.defineProperty(navigator, "language", {
    value: "en",
    configurable: true,
  });
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, options: RequestInit) => {
      const method = options.method ?? "GET";
      const body = options.body ? JSON.parse(String(options.body)) : undefined;
      calls.push({ path, method, body });
      const instance = {
        id: path.includes("/other/")
          ? "other"
          : path.includes("/created/")
            ? "created"
            : "test",
        name: path.includes("/other/")
          ? "Other CLI"
          : path.includes("/created/")
            ? "Created CLI"
            : "My CLI",
        engine: "codex",
        proxyMode: "none",
        createdAt: "2026-01-01",
        state,
      };
      let data: unknown;
      if (path === "/api/session") {
        if (method === "DELETE") authenticated = false;
        data = { authenticated, csrfToken: "test-csrf" };
      } else if (path === "/api/settings")
        data = { image: "test-image", proxyConfigured: !!savedProxyUrl, proxyUrl: savedProxyUrl, gatewayImage: "gateway:test" };
      else if (path === "/api/networks" && method === "GET")
        data = { networks: networkList };
      else if (path === "/api/networks" && method === "POST") {
        const network = {
          id: "11111111-1111-4111-8111-111111111111",
          name: body.name,
          subnet: "172.30.0.0/24",
          gateway: "172.30.0.1",
          proxyUrl: body.proxyUrl,
          proxyAuthConfigured: !!body.proxyPassword,
          directDomains: String(body.directDomains).split(/,\s*/),
          createdAt: "2026-01-01",
          state: "running",
          instances: [],
        };
        networkList = [network];
        data = { network };
      }
      else if (path === "/api/proxy/test") {
        if (proxyTestGate) await proxyTestGate;
        if (proxyTestFails) return { ok: false, status: 502, json: async () => ({ error: { code: "PROXY_TEST_FAILED" } }) };
        data = { ip: '203.0.113.7', country: 'Fixture', region: 'Region', city: 'City' };
      }
      else if (path === "/api/instances" && method === "POST") {
        created = true;
        data = {
          instance: { ...instance, id: "created", name: "Created CLI" },
        };
      } else if (path === "/api/instances")
        data = {
          instances: [
            { ...instance, ...listSummary },
            ...(created
              ? [{ ...instance, id: "created", name: "Created CLI" }]
              : []),
            ...(includeOther
              ? [
                  {
                    ...instance,
                    id: "other",
                    name: "Other CLI",
                    engine: "claude-code",
                  },
                ]
              : []),
          ],
        };
      else if (path.endsWith("/login")) data = { loginId: "temporary" };
      else if (path.endsWith("/actions")) {
        if (body.action === "start") state = "running";
        if (
          body.action === "check" &&
          checkGate &&
          (!checkGateId || checkGateId === instance.id)
        )
          await checkGate;
        if (body.action === "check" && failedCheckId === instance.id)
          return {
            ok: false,
            status: 401,
            json: async () => ({
              error: {
                code: "UNAUTHENTICATED",
                message: "synthetic stale expiry",
              },
            }),
          };
        data = {
          instance: {
            ...instance,
            state,
            ...(accountSnapshots[instance.id] === undefined
              ? {}
              : { accounts: accountSnapshots[instance.id] }),
            ...(omitAuthentication
              ? {}
              : {
                  authentication: { cindy: "stored", provider: providerStatus },
                }),
            ...(body.action === "hello"
              ? {
                  providerTest: {
                    ok: true,
                    reply: `Hello from ${instance.id}`,
                    durationMs: 1500,
                    checkedAt: "2026-01-01T00:00:00Z",
                  },
                }
              : body.action === "usage"
                ? {
                    providerUsage: {
                      state: "ready",
                      plan: "plus",
                      windows: [
                        { kind: "session", usedPercent: 30, windowMinutes: 300 },
                      ],
                      checkedAt: "2026-01-01T00:00:00Z",
                    },
                  }
                : {}),
          },
        };
      } else if (path.endsWith("/share"))
        data = {
          result:
            body.action === "list"
              ? {
                  shares: [
                    {
                      shareId: "share",
                      providerLabel: "Codex",
                      requests: [
                        {
                          requestId: "request",
                          displayName: "Guest",
                          expiresAt: "2099-01-01",
                        },
                      ],
                      members: [],
                    },
                  ],
                  usage: [],
                }
              : { ok: true },
        };
      else throw new Error(`Unexpected ${path}`);
      return { ok: true, json: async () => data };
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
});
async function openInstance() {
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: /My CLI/ }));
  await screen.findByText(
    `Cindy: Saved · Provider: ${providerStatus === "missing" ? "No saved login" : "Saved"}`,
  );
}
it("sends native Google and provider login bodies without empty email", async () => {
  await openInstance();
  fireEvent.click(screen.getByRole("button", { name: "Log in" }));
  await screen.findByRole("button", { name: "Close login" });
  const probes = calls.filter((call) => call.body?.action === "check").length;
  fireEvent(window, new Event("focus"));
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  expect(calls.filter((call) => call.body?.action === "check")).toHaveLength(
    probes,
  );
  expect(calls.find((call) => call.path.endsWith("/login"))?.body).toEqual({
    target: "cindy",
    method: "google",
  });
  fireEvent.click(screen.getByRole("button", { name: "Close login" }));
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Log in" }).hasAttribute("disabled"),
    ).toBe(false),
  );
  const selects = screen.getAllByRole("combobox");
  const target = selects.find(
    (node) => node.getAttribute("name") === "target",
  )!;
  fireEvent.change(target, { target: { value: "provider" } });
  fireEvent.click(screen.getByRole("button", { name: "Log in" }));
  await waitFor(() =>
    expect(calls.filter((call) => call.path.endsWith("/login"))).toHaveLength(
      2,
    ),
  );
  expect(calls.filter((call) => call.path.endsWith("/login"))[1].body).toEqual({
    target: "provider",
  });
});
it("preserves saved authentication from check and submits recipient pairing code", async () => {
  await openInstance();
  fireEvent.click(screen.getByRole("button", { name: "Check saved login" }));
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Start" }).hasAttribute("disabled"),
    ).toBe(false),
  );
  expect(calls.filter((call) => call.body?.action === "check")).toHaveLength(2);
  expect(screen.getByText("Cindy: Saved · Provider: Saved")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Start" }));
  await screen.findByRole("button", { name: "Create invitation link" });
  const buttons = screen.getAllByRole("button", { name: "Refresh" });
  fireEvent.click(buttons[buttons.length - 1]);
  await screen.findByText("Guest");
  const code = screen.getByLabelText("Pairing code from recipient");
  expect((code as HTMLInputElement).value).toBe("");
  fireEvent.change(code, { target: { value: "1234" } });
  fireEvent.click(screen.getByRole("button", { name: "Approve" }));
  await waitFor(() =>
    expect(
      calls.some(
        (call) =>
          call.body?.action === "approve" &&
          call.body.code === "1234" &&
          call.body.id === "request",
      ),
    ).toBe(true),
  );
  fireEvent.click(screen.getByRole("button", { name: /Back to instances/ }));
  expect(
    screen.getByText("Select an instance to manage its accounts and sharing."),
  ).toBeTruthy();
});

// Tier: unit. Native exit is not proof of saved provider login. The real parent
// must check its bound API, retain terminal output, and ignore stale completions.
it.each([0, 130])(
  "checks actual saved authentication on native exit %i without closing terminal",
  async (code) => {
    providerStatus = "missing";
    terminalEvents.autoExit = code;
    await openInstance();
    expect(
      screen
        .getAllByRole("option", { name: "Codex" })
        .find((option) => option.getAttribute("value") === "provider"),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Log in" }));
    await screen.findByRole("button", { name: "Close login" });
    await waitFor(() =>
      expect(
        calls.filter((call) => call.body?.action === "check"),
      ).toHaveLength(2),
    );
    await waitFor(() =>
      expect(screen.queryByText("Checking saved login…")).toBeNull(),
    );
    expect(
      screen.getByText("Cindy: Saved · Provider: No saved login"),
    ).toBeTruthy();
    expect(
      calls.filter(
        (call) =>
          call.path === "/api/instances/test/actions" &&
          call.body?.action === "check",
      ),
    ).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Close login" }));
    expect(
      screen.getByText("Cindy: Saved · Provider: No saved login"),
    ).toBeTruthy();
  },
);
it("discards old terminal completions after switching instance and in-flight checks after logout", async () => {
  includeOther = true;
  await openInstance();
  fireEvent.click(screen.getByRole("button", { name: "Log in" }));
  await screen.findByRole("button", { name: "Close login" });
  const oldExit = terminalEvents.lastExit;
  fireEvent.click(screen.getByRole("button", { name: "Close login" }));
  fireEvent.click(screen.getByRole("button", { name: /Other CLI/ }));
  expect(
    screen
      .getAllByRole("option", { name: "Claude Code" })
      .find((option) => option.getAttribute("value") === "provider"),
  ).toBeTruthy();
  await screen.findByText("Cindy: Saved · Provider: Saved");
  act(() => oldExit?.(0));
  expect(calls.filter((call) => call.body?.action === "check")).toHaveLength(2);
  let resolve!: () => void;
  checkGate = new Promise<void>((done) => {
    resolve = done;
  });
  fireEvent.click(screen.getByRole("button", { name: "Log in" }));
  fireEvent.click(await screen.findByRole("button", { name: "Finish login" }));
  await screen.findByText("Checking saved login…");
  expect(
    calls.some(
      (call) =>
        call.path === "/api/instances/other/actions" &&
        call.body?.action === "check",
    ),
  ).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
  await screen.findByRole("button", { name: "Sign in" });
  await act(async () => resolve());
  expect(screen.queryByText(/Cindy: Saved/)).toBeNull();
  expect(screen.getByRole("button", { name: "Sign in" })).toBeTruthy();
});

// Tier: unit. Inventory contains container metadata, not authentication. Opening
// detail must probe the selected real API once; refresh/focus must re-probe that
// instance only. No saved status may be inferred from absent metadata.
it("loads saved login on detail open and updates it on explicit/focus refresh", async () => {
  includeOther = true;
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: /My CLI/ }));
  await screen.findByText("Cindy: Saved · Provider: Saved");
  expect(calls.filter((call) => call.body?.action === "check")).toHaveLength(1);
  providerStatus = "missing";
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  await screen.findByText("Cindy: Saved · Provider: No saved login");
  providerStatus = "authenticated";
  fireEvent(window, new Event("focus"));
  await screen.findByText("Cindy: Saved · Provider: Saved");
  expect(calls.filter((call) => call.body?.action === "check")).toHaveLength(3);
  expect(
    calls.some((call) => call.path === "/api/instances/other/actions"),
  ).toBe(false);
  omitAuthentication = true;
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  await screen.findByText("Cindy: Unknown · Provider: Unknown");
  expect(
    screen.queryByText("Cindy: No saved login · Provider: No saved login"),
  ).toBeNull();
  expect(calls.filter((call) => call.body?.action === "check")).toHaveLength(4);
});
// Account test / quota buttons: the page must POST the native probe action for the selected
// instance only, show its result, and never show one instance's result on another instance.
it("runs hi test and quota read for the selected instance and keeps results per instance", async () => {
  includeOther = true;
  await openInstance();
  fireEvent.click(screen.getByRole("button", { name: "Send hi test" }));
  await screen.findByText("Hello from test");
  expect(screen.getByText("Working")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Check plan and quota" }));
  await screen.findByText("Plan: plus");
  expect(screen.getByText("5-hour window")).toBeTruthy();
  expect(screen.getByText("30% used")).toBeTruthy();
  expect(
    calls
      .filter((call) => ["hello", "usage"].includes(String(call.body?.action)))
      .map((call) => [call.path, call.body?.action]),
  ).toEqual([
    ["/api/instances/test/actions", "hello"],
    ["/api/instances/test/actions", "usage"],
  ]);
  fireEvent.click(screen.getByRole("button", { name: /Other CLI/ }));
  await waitFor(() => expect(screen.queryByText("Hello from test")).toBeNull());
  expect(screen.queryByText("Plan: plus")).toBeNull();
});
// Networks: the operator creates a shared exit, then puts a new instance on it. Guards the
// request contract (network body with credentials only on write; instance with
// proxyMode "network" + networkId) through the real page controls.
it("creates a network and places a new instance on it", async () => {
  render(<App />);
  await screen.findByRole("button", { name: /My CLI/ });
  fireEvent.click(screen.getByText(/Networks \(0\)/, { selector: "summary" }));
  fireEvent.click(screen.getByRole("button", { name: "New network" }));
  const form = screen.getByRole("heading", { name: "New network" }).closest("section")!.querySelector("form")!;
  fireEvent.change(within(form).getByLabelText("Name"), { target: { value: "HK exit" } });
  fireEvent.change(within(form).getByLabelText("Upstream HTTP proxy"), { target: { value: "http://172.17.0.1:7890" } });
  fireEvent.change(within(form).getByLabelText("Proxy password"), { target: { value: "invalid-network-secret" } });
  fireEvent.click(within(form).getByRole("button", { name: "Save" }));
  await screen.findByText(/Networks \(1\)/, { selector: "summary" });
  expect(calls.find((call) => call.path === "/api/networks" && call.method === "POST")?.body).toEqual({
    name: "HK exit",
    proxyUrl: "http://172.17.0.1:7890",
    proxyPassword: "invalid-network-secret",
    directDomains: "cindy.app, cindy.com.cn",
  });
  fireEvent.click(screen.getByText("Create instance", { selector: "summary" }));
  const create = screen.getByRole("button", { name: "Create instance" }).closest("form")!;
  fireEvent.change(within(create).getByLabelText("Name"), { target: { value: "Created CLI" } });
  fireEvent.change(within(create).getByLabelText("HTTP Proxy"), { target: { value: "network" } });
  expect(within(create).getByLabelText("Networks")).toHaveProperty("value", "11111111-1111-4111-8111-111111111111");
  fireEvent.click(within(create).getByRole("button", { name: "Create instance" }));
  await waitFor(() =>
    expect(calls.find((call) => call.path === "/api/instances" && call.method === "POST")?.body).toMatchObject({
      name: "Created CLI",
      proxyMode: "network",
      networkId: "11111111-1111-4111-8111-111111111111",
    }),
  );
});

it("checks a newly created selected instance even while create is settling", async () => {
  render(<App />);
  await screen.findByRole("button", { name: /My CLI/ });
  fireEvent.click(screen.getByText("Create instance", { selector: "summary" }));
  fireEvent.change(screen.getByLabelText("Name"), {
    target: { value: "Created CLI" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Create instance" }));
  await screen.findByText("Cindy: Saved · Provider: Saved");
  expect(
    calls.filter(
      (call) =>
        call.path === "/api/instances/created/actions" &&
        call.body?.action === "check",
    ),
  ).toHaveLength(1);
});

it("ignores stale detail probe failures after selection changes", async () => {
  includeOther = true;
  accountSnapshots.test = {
    cindy: { displayName: "Synthetic previous owner" },
    provider: null,
  };
  accountSnapshots.other = {
    cindy: { displayName: "Synthetic selected owner" },
    provider: null,
  };
  providerStatus = "missing";
  checkGateId = "test";
  failedCheckId = "test";
  let resolve!: () => void;
  checkGate = new Promise<void>((done) => {
    resolve = done;
  });
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: /My CLI/ }));
  await screen.findByText("Checking saved login…");
  fireEvent.click(screen.getByRole("button", { name: /Other CLI/ }));
  await screen.findByText("Cindy: Saved · Provider: No saved login");
  await act(async () => resolve());
  expect(screen.getByRole("heading", { name: "Other CLI" })).toBeTruthy();
  expect(screen.getByText("Synthetic selected owner")).toBeTruthy();
  expect(screen.queryByText("Synthetic previous owner")).toBeNull();
  expect(
    screen.getByText("Cindy: Saved · Provider: No saved login"),
  ).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
});
it("deduplicates a reopened pending probe and drops its result after logout", async () => {
  includeOther = true;
  checkGateId = "test";
  let resolve!: () => void;
  checkGate = new Promise<void>((done) => {
    resolve = done;
  });
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: /My CLI/ }));
  await screen.findByText("Checking saved login…");
  fireEvent.click(screen.getByRole("button", { name: /Other CLI/ }));
  await screen.findByText("Cindy: Saved · Provider: Saved");
  fireEvent.click(screen.getByRole("button", { name: /My CLI/ }));
  await screen.findByText("Checking saved login…");
  expect(
    calls.filter(
      (call) =>
        call.path === "/api/instances/test/actions" &&
        call.body?.action === "check",
    ),
  ).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
  await screen.findByRole("button", { name: "Sign in" });
  await act(async () => resolve());
  expect(screen.queryByText(/Cindy: Saved/)).toBeNull();
  expect(screen.getByRole("button", { name: "Sign in" })).toBeTruthy();
});

// Tier: unit. Saved authentication is distinct from account identity. Render
// native allowlisted fields only, clear explicit null/missing snapshots and never
// expose extra response fields or masked keys through the production detail UI.
it("shows allowlisted account identities and clears null/unverified snapshots", async () => {
  accountSnapshots.test = {
    cindy: {
      displayName: "Synthetic Owner",
      email: "owner@example.test",
      loginMethod: "cindy",
      plan: "Pro",
      organization: "Synthetic team",
      token: "synthetic-secret-token",
      accountId: "synthetic-secret-id",
      avatarUrl: "synthetic-secret-avatar",
    },
    provider: {
      displayName: "provider@example.test",
      email: "provider@example.test",
      loginMethod: "chatgpt",
      plan: "Plus",
      rawResponse: "synthetic-secret-response",
    },
  };
  await openInstance();
  expect(screen.getByText("Synthetic Owner")).toBeTruthy();
  expect(screen.getByText("owner@example.test")).toBeTruthy();
  expect(screen.getAllByText("provider@example.test")).toHaveLength(1);
  expect(screen.getByText("Cindy account")).toBeTruthy();
  expect(screen.getByText("ChatGPT account")).toBeTruthy();
  expect(screen.getByText("Pro")).toBeTruthy();
  expect(screen.getByText("Plus")).toBeTruthy();
  expect(screen.getByText("Synthetic team")).toBeTruthy();
  expect(document.body.textContent).not.toContain("synthetic-secret");
  accountSnapshots.test = {
    cindy: { displayName: "Synthetic switched owner", loginMethod: "cindy" },
    provider: { loginMethod: "claude" },
  };
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  await screen.findByText("Synthetic switched owner");
  expect(screen.queryByText("Synthetic Owner")).toBeNull();
  expect(screen.getByText("Claude account")).toBeTruthy();
  accountSnapshots.test = { cindy: null, provider: null };
  let resolve!: () => void;
  checkGate = new Promise<void>((done) => {
    resolve = done;
  });
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  await screen.findByText("Checking saved login…");
  expect(screen.getByText("Synthetic switched owner")).toBeTruthy();
  await act(async () => resolve());
  checkGate = undefined;
  await waitFor(() =>
    expect(screen.getAllByText("Account information unavailable")).toHaveLength(
      2,
    ),
  );
  expect(screen.queryByText("Synthetic Owner")).toBeNull();
  expect(screen.getByText("Cindy: Saved · Provider: Saved")).toBeTruthy();
  accountSnapshots.test = {
    cindy: { loginMethod: "cindy" },
    provider: { loginMethod: "chatgpt", plan: "Pro" },
  };
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  await screen.findByText("Pro");
  expect(screen.getByText("Cindy account")).toBeTruthy();
  expect(screen.getByText("ChatGPT account")).toBeTruthy();
  expect(screen.getAllByText("Account information unavailable")).toHaveLength(
    2,
  );
  accountSnapshots.test = {
    cindy: { displayName: "Stale Owner" },
    provider: { displayName: "Stale Provider" },
  };
  omitAuthentication = true;
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  await screen.findByText("Cindy: Unknown · Provider: Unknown");
  expect(screen.queryByText("Stale Owner")).toBeNull();
  expect(screen.queryByText("Stale Provider")).toBeNull();
});
it("shows only API Key login method and clears the account when authentication disappears", async () => {
  accountSnapshots.test = {
    cindy: null,
    provider: {
      loginMethod: "api-key",
      displayName: "synthetic-masked-key",
      email: "synthetic-key-fragment",
      plan: "synthetic-key-plan",
      apiKey: "synthetic-secret-key",
    },
  };
  await openInstance();
  expect(screen.getByText("API Key")).toBeTruthy();
  expect(document.body.textContent).not.toContain("synthetic-masked-key");
  expect(document.body.textContent).not.toContain("synthetic-key-fragment");
  expect(document.body.textContent).not.toContain("synthetic-key-plan");
  expect(document.body.textContent).not.toContain("synthetic-secret-key");
  providerStatus = "missing";
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  await screen.findByText("Cindy: Saved · Provider: No saved login");
  expect(screen.queryByText("API Key")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
  await screen.findByRole("button", { name: "Sign in" });
  expect(screen.queryByText("Account information unavailable")).toBeNull();
});

// Unit: custom-proxy creation and draft testing are user-visible behaviors absent
// from the original default-only form. Testing must not create/save an instance.
it("lets a new instance test and save its own proxy without changing the default", async () => {
  render(<App />);
  await screen.findByText("My CLI");
  const createButton = screen.getByRole("button", { name: "Create instance", hidden: true });
  const form = createButton.closest("form")!;
  fireEvent.change(within(form).getByLabelText("HTTP Proxy"), { target: { value: "custom" } });
  fireEvent.change(within(form).getByLabelText("Proxy URL for this instance"), { target: { value: "http://fixture.invalid:8080" } });
  fireEvent.change(within(form).getByLabelText("Proxy username"), { target: { value: "fake" } });
  fireEvent.change(within(form).getByLabelText("Proxy password"), { target: { value: "invalid-secret" } });
  fireEvent.click(within(form).getByRole("button", { name: "Test Proxy", hidden: true }));
  await waitFor(() => expect(within(form).getByRole("status", { hidden: true }).textContent).toContain("203.0.113.7"));
  expect(calls.find(c => c.path === "/api/proxy/test")?.body).toMatchObject({ proxyMode: "custom", proxyUrl: "http://fixture.invalid:8080", proxyPassword: "invalid-secret" });
  expect(calls.some(c => c.path === "/api/settings" && c.method === "PUT")).toBe(false);
  fireEvent.change(within(form).getByLabelText("Name"), { target: { value: "Custom CLI" } });
  fireEvent.submit(form);
  await waitFor(() => expect(calls.find(c => c.path === "/api/instances" && c.method === "POST")?.body).toMatchObject({ proxyMode: "custom", proxyUrl: "http://fixture.invalid:8080" }));
});

// Rule (saved login summaries), tier unit: the list shows the node's saved
// method/plan summary and its age without opening the instance; a check made in
// this page (with names) outranks the summary when the list refreshes.
it("shows saved login summaries in the list and prefers a live check", async () => {
  listSummary = {
    authentication: { cindy: "stored", provider: "authenticated" },
    accounts: {
      cindy: { loginMethod: "cindy" },
      provider: { loginMethod: "chatgpt", plan: "Pro" },
    },
    accountsCheckedAt: new Date(Date.now() - 3 * 3_600_000).toISOString(),
  };
  render(<App />);
  let row = await screen.findByRole("button", { name: /My CLI/ });
  await within(row).findByText("ChatGPT Pro");
  expect(within(row).getByText("Checked 3 hours ago")).toBeTruthy();
  accountSnapshots.test = {
    cindy: { loginMethod: "cindy", displayName: "Live owner" },
    provider: { loginMethod: "chatgpt", plan: "Plus", displayName: "live@example.test" },
  };
  fireEvent.click(row);
  await screen.findByText("Live owner");
  fireEvent.click(screen.getByRole("button", { name: /Back to instances/ }));
  const reads = () =>
    calls.filter((call) => call.path === "/api/instances" && call.method === "GET").length;
  const before = reads();
  fireEvent.click(await screen.findByRole("button", { name: /Refresh/ }));
  await waitFor(() => expect(reads()).toBeGreaterThan(before));
  row = await screen.findByRole("button", { name: /My CLI/ });
  await within(row).findByText("ChatGPT Plus");
  expect(within(row).getByText("live@example.test")).toBeTruthy();
  expect(within(row).queryByText(/Checked/)).toBeNull();
});

// Rule, tier unit: after a login expires the operator still sees which account to use
// again, in the list and the detail page. Minimal input: missing provider with a last account.
it("shows the last account once a provider login has expired", async () => {
  listSummary = {
    authentication: { cindy: "stored", provider: "missing" },
    accounts: { cindy: { displayName: "Synthetic Owner" }, provider: null },
    accountsCheckedAt: new Date().toISOString(),
    lastAccounts: {
      cindy: { displayName: "Old owner", seenAt: "2026-01-01T00:00:00.000Z" },
      provider: { email: "last@example.test", seenAt: "2026-01-01T00:00:00.000Z" },
    },
  };
  render(<App />);
  const row = await screen.findByRole("button", { name: /My CLI/ });
  await within(row).findByText("Last account: last@example.test");
  // A signed-in slot shows its current account only.
  expect(within(row).getByText("Synthetic Owner")).toBeTruthy();
  expect(row.textContent).not.toContain("Old owner");
  providerStatus = "missing";
  fireEvent.click(row);
  await screen.findByText(/Last account: last@example\.test · last confirmed/);
});

// Regression, tier unit: the list row used to print provider.displayName, which for
// an API Key login is the masked key. Minimal input: API Key account checked in the
// detail page, then back to the list. The row must show only the login method.
it("keeps API Key accounts masked in the instance list", async () => {
  accountSnapshots.test = {
    cindy: null,
    provider: {
      loginMethod: "api-key",
      displayName: "synthetic-masked-key",
      plan: "synthetic-key-plan",
    },
  };
  await openInstance();
  await screen.findByText("API Key");
  fireEvent.click(screen.getByRole("button", { name: /Back to instances/ }));
  const row = await screen.findByRole("button", { name: /My CLI/ });
  expect(within(row).getByText("API Key")).toBeTruthy();
  expect(row.textContent).not.toContain("synthetic-masked-key");
  expect(row.textContent).not.toContain("synthetic-key-plan");
});

// Regression: choosing the default gave no explanation of which address was used
// or that none had been saved. Cover observable feedback on the real creation form.
it.each([null, "http://saved-proxy.invalid:8080"])("shows the selected default %s and the test outcome", async (url) => {
  savedProxyUrl = url;
  render(<App />);
  await screen.findByText("My CLI");
  const form = screen.getByRole("button", { name: "Create instance", hidden: true }).closest("form")!;
  fireEvent.change(within(form).getByLabelText("HTTP Proxy"), { target: { value: "default" } });
  if (url) expect(within(form).getByText(url, { exact: false })).toBeTruthy();
  else expect(within(form).getByText("No default Proxy saved. Enter its address in Settings and save first.")).toBeTruthy();
  fireEvent.click(within(form).getByRole("button", { name: "Test Proxy", hidden: true }));
  if (url) {
    await waitFor(() => expect(within(form).getByRole("status", { hidden: true }).textContent).toContain("203.0.113.7"));
    expect(calls.find(c => c.path === "/api/proxy/test")?.body).toEqual({ proxyMode: "default" });
    proxyTestFails = true;
    fireEvent.click(within(form).getByRole("button", { name: "Test Proxy", hidden: true }));
    await waitFor(() => expect(within(form).getByRole("alert", { hidden: true }).textContent).toContain("Proxy test failed"));
  } else {
    expect(within(form).getByRole("alert", { hidden: true }).textContent).toContain("Configure the selected Proxy first");
    expect(calls.some(c => c.path === "/api/proxy/test")).toBe(false);
  }
});

// Left Settings reports progress while the network is pending and tests its draft
// without requiring Save. The default-only selector tests do not cover this form.
it("shows progress and the result when testing an unsaved default in left Settings", async () => {
  let finish!: () => void;
  proxyTestGate = new Promise<void>(resolve => { finish = resolve; });
  render(<App />);
  await screen.findByText("My CLI");
  const input = screen.getByLabelText("Default Proxy URL");
  const form = input.closest("form")!;
  fireEvent.change(input, { target: { value: "http://draft.invalid:17890" } });
  fireEvent.click(within(form).getByRole("button", { name: "Test Proxy", hidden: true }));
  expect(within(form).getByRole("status", { hidden: true }).textContent).toContain("Checking the Proxy exit");
  expect(calls.find(c => c.path === "/api/proxy/test")?.body).toEqual({ proxyMode: "default", proxyUrl: "http://draft.invalid:17890" });
  await act(async () => { finish(); });
  await waitFor(() => expect(within(form).getByRole("status", { hidden: true }).textContent).toContain("203.0.113.7"));
  expect(calls.some(c => c.path === "/api/settings" && c.method === "PUT")).toBe(false);
});

// FED-004, tier unit: mount the production App to protect central routing, node
// isolation and offline recovery. Existing standalone tests cannot expose two
// computers with the same instance ID. Minimal input: A/B, ID=test, delayed A
// authentication followed by selecting B. Enrollment fixture values are fake.
function centralFixture() {
  const nodes = [
    {
      id: "alpha",
      name: "Alpha computer",
      online: true,
      lastSeen: null as string | null,
      inventory: undefined as unknown,
    },
    {
      id: "beta",
      name: "Beta computer",
      online: true,
      lastSeen: null as string | null,
    },
  ];
  const requests: {
    path: string;
    method: string;
    body?: any;
    csrf?: string;
  }[] = [];
  let failAlphaInventory = false;
  let waitForAlpha: Promise<void> | undefined;
  let signedIn = true;
  const base = (node: string) => ({
    id: "test",
    name: `${node} instance`,
    engine: "codex",
    state: "stopped",
    proxyMode: "none",
    createdAt: "2026-01-01",
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, options: RequestInit) => {
      const method = options.method ?? "GET";
      const body = options.body ? JSON.parse(String(options.body)) : undefined;
      requests.push({
        path,
        method,
        body,
        csrf: (options.headers as Record<string, string>)["X-CSRF-Token"],
      });
      let data: unknown;
      if (path === "/api/session") {
        if (method === "DELETE") signedIn = false;
        data = {
          authenticated: signedIn,
          mode: "central",
          csrfToken: "fake-central-csrf",
        };
      } else if (path === "/api/federation/nodes") {
        data =
          method === "POST"
            ? {
                node: {
                  id: "new",
                  name: body.name,
                  online: false,
                  lastSeen: null,
                },
                enrollmentToken: "fake-one-time-token",
                expiresAt: new Date(Date.now() + 60_000).toISOString(),
              }
            : { nodes: nodes.map((node) => ({ ...node })) };
      } else if (
        path === "/api/federation/nodes/alpha" &&
        method === "DELETE"
      ) {
        nodes.splice(
          nodes.findIndex((node) => node.id === "alpha"),
          1,
        );
        data = {};
      } else {
        const match = path.match(
          /^\/api\/federation\/nodes\/(alpha|beta)\/api(.*)$/,
        );
        if (!match) throw new Error(`Unexpected central route ${path}`);
        const [, node, route] = match;
        if (route === "/instances" && node === "alpha" && failAlphaInventory)
          return { ok: false, status: 503, json: async () => ({ error: { code: "NODE_OFFLINE" } }) };
        if (route === "/instances") data = { instances: [base(node)] };
        // Beta runs an older Manager without host facts.
        else if (route.startsWith("/host") && node === "beta")
          return {
            ok: false,
            status: 404,
            json: async () => ({ error: { code: "NOT_FOUND", message: "" } }),
          };
        else if (route === "/host" || route === "/host/egress")
          data = {
            hostname: "alpha-host",
            os: "Linux 6.8",
            arch: "x64",
            cpus: 8,
            memoryBytes: 16 * 1024 ** 3,
            memoryAvailableBytes: 4 * 1024 ** 3,
            addresses: ["192.0.2.10"],
            egress: {
              ip: "198.51.100.20",
              country: "Fixture Country",
              region: "Fixture Region",
              city: "Fixture City",
              checkedAt: "2026-01-01T00:00:00.000Z",
            },
            egressChecking: route === "/host/egress",
            egressFailed: false,
          };
        else if (route === "/settings")
          data = { image: "fake", proxyConfigured: false, proxyUrl: null };
        else if (route.endsWith("/actions")) {
          if (node === "alpha" && waitForAlpha) await waitForAlpha;
          data = {
            instance: {
              ...base(node),
              authentication: { cindy: "stored", provider: "authenticated" },
              accounts: {
                cindy: { displayName: `${node} owner` },
                provider: null,
              },
            },
          };
        } else if (route === "/proxy/test")
          data = {
            ip: "203.0.113.8",
            country: "Fixture",
            region: "",
            city: "",
          };
        else if (route.endsWith("/login")) data = { loginId: "fake-login" };
        // Older federated managers have no networks endpoint; the page must keep working.
        else if (route === "/networks")
          return {
            ok: false,
            status: 404,
            json: async () => ({ error: { code: "NOT_FOUND", message: "" } }),
          };
        else throw new Error(`Unexpected scoped route ${route}`);
      }
      return { ok: true, json: async () => data };
    }),
  );
  return {
    nodes,
    requests,
    failAlphaInventory: () => { failAlphaInventory = true; },
    delayAlpha: (promise: Promise<void>) => {
      waitForAlpha = promise;
    },
  };
}

it("binds real account and Proxy pages using central CSRF despite a peer inventory failure", async () => {
  const fixture = centralFixture();
  fixture.failAlphaInventory();
  render(<App />);
  await screen.findByText("Instance overview unavailable. Refresh to check again.");
  const management = await screen.findAllByRole("button", {
    name: "Manage node",
  });
  fireEvent.click(management[1]);
  const manager = screen.getByRole("region", {
    name: "Manage node · Beta computer",
  });
  await within(manager).findByText("beta instance");
  // Management replaces the card overview instead of expanding below it.
  expect(location.hash).toBe("#/machines/beta");
  expect(screen.queryByRole("button", { name: "Revoke access" })).toBeNull();
  const proxy = within(manager).getByLabelText("Default Proxy URL");
  fireEvent.change(proxy, { target: { value: "http://fixture.invalid:8080" } });
  fireEvent.click(
    within(proxy.closest("form")!).getByRole("button", {
      name: "Test Proxy",
      hidden: true,
    }),
  );
  await waitFor(() =>
    expect(
      within(manager).getByRole("status", { hidden: true }).textContent,
    ).toContain("203.0.113.8"),
  );
  expect(
    fixture.requests.find((request) => request.path.endsWith("/proxy/test")),
  ).toMatchObject({
    path: "/api/federation/nodes/beta/api/proxy/test",
    csrf: "fake-central-csrf",
    method: "POST",
  });
  expect(
    fixture.requests.some(
      (request) =>
        request.path === "/api/settings" ||
        request.path.includes("/api/session", 5),
    ),
  ).toBe(false);
  fireEvent.click(within(manager).getByRole("button", { name: /Manage/ }));
  await within(manager).findByText("beta owner");
  expect(
    fixture.requests.find((request) => request.path.endsWith("/actions")),
  ).toMatchObject({
    path: "/api/federation/nodes/beta/api/instances/test/actions",
    csrf: "fake-central-csrf",
  });
  fireEvent.click(screen.getByRole("button", { name: /All nodes/ }));
  await waitFor(() =>
    expect(
      screen.queryByRole("region", { name: "Manage node · Beta computer" }),
    ).toBeNull(),
  );
  await waitFor(() => expect(location.hash).toBe(""));
  expect(
    screen.getAllByRole("button", { name: "Manage node" }),
  ).toHaveLength(2);
});

it("discards delayed account results when switching computers with the same instance ID", async () => {
  const fixture = centralFixture();
  let finish!: () => void;
  fixture.delayAlpha(
    new Promise<void>((resolve) => {
      finish = resolve;
    }),
  );
  render(<App />);
  fireEvent.click(
    (await screen.findAllByRole("button", { name: "Manage node" }))[0],
  );
  const alpha = screen.getByRole("region", {
    name: "Manage node · Alpha computer",
  });
  await within(alpha).findByText("alpha instance");
  fireEvent.click(within(alpha).getByRole("button", { name: /Manage/ }));
  fireEvent.click(
    within(screen.getByRole("navigation", { name: "Nodes" })).getByRole(
      "button",
      { name: "Beta computer · Online" },
    ),
  );
  const beta = screen.getByRole("region", {
    name: "Manage node · Beta computer",
  });
  await within(beta).findByText("beta instance");
  fireEvent.click(within(beta).getByRole("button", { name: /Manage/ }));
  await within(beta).findByText("beta owner");
  await act(async () => finish());
  expect(screen.queryByText("alpha owner")).toBeNull();
  expect(within(beta).getByText("beta owner")).toBeTruthy();
  fixture.nodes[1].online = false;
  fireEvent(window, new Event("focus"));
  await waitFor(() =>
    expect(within(beta).queryByText("beta owner")).toBeNull(),
  );
  expect(within(beta).getByRole("status").textContent).toContain(
    "may still be running",
  );
  fixture.nodes[1].online = true;
  fireEvent(window, new Event("online"));
  await within(beta).findByText("beta instance");
});

// Host facts are a new optional node endpoint: older Managers answer 404 and the
// fleet page must degrade per computer. Recheck is a write through the central CSRF.
it("shows each computer's IP and location and degrades for older Managers", async () => {
  const fixture = centralFixture();
  render(<App />);
  const cards = await screen.findAllByRole("article");
  await within(cards[0]).findByText("198.51.100.20");
  expect(
    within(cards[0]).getByText("Fixture City · Fixture Region · Fixture Country"),
  ).toBeTruthy();
  expect(within(cards[0]).getByText("192.0.2.10")).toBeTruthy();
  expect(
    within(cards[0]).getByText("8 cores · 12 / 16 GB memory (75%)"),
  ).toBeTruthy();
  await within(cards[1]).findByText(/Update this node's Manager/);
  fireEvent.click(
    within(cards[0]).getByRole("button", { name: "Manage node" }),
  );
  const alpha = screen.getByRole("region", {
    name: "Manage node · Alpha computer",
  });
  expect(within(alpha).getByText(/alpha-host/)).toBeTruthy();
  fireEvent.click(within(alpha).getByRole("button", { name: "Check again" }));
  await waitFor(() =>
    expect(
      fixture.requests.find((request) => request.path.endsWith("/host/egress")),
    ).toMatchObject({
      path: "/api/federation/nodes/alpha/api/host/egress",
      method: "POST",
      csrf: "fake-central-csrf",
    }),
  );
  await waitFor(() =>
    expect(
      (within(alpha).getByRole("button", { name: "Check again" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true),
  );
});

it("shows enrollment only in memory and revokes a computer without stopping instances", async () => {
  const fixture = centralFixture();
  vi.stubGlobal("confirm", () => true);
  render(<App />);
  await screen.findAllByText("Alpha computer");
  fireEvent.click(screen.getAllByRole("button", { name: "Add node" })[0]);
  fireEvent.change(screen.getByLabelText("Node name"), {
    target: { value: "New computer" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Generate connection code" }),
  );
  const token = (await screen.findByLabelText(
    "One-time connection code",
  )) as HTMLInputElement;
  expect(token.value).toBe("fake-one-time-token");
  expect(
    fixture.requests.find((request) => request.method === "POST"),
  ).toMatchObject({
    path: "/api/federation/nodes",
    csrf: "fake-central-csrf",
    body: { name: "New computer" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(screen.queryByDisplayValue("fake-one-time-token")).toBeNull();
  fireEvent.click(screen.getAllByRole("button", { name: "More actions" })[0]);
  fireEvent.click(screen.getByRole("menuitem", { name: "Revoke access" }));
  await waitFor(() => expect(screen.queryByText("Alpha computer")).toBeNull());
  expect(
    fixture.requests.find((request) => request.method === "DELETE"),
  ).toMatchObject({
    path: "/api/federation/nodes/alpha",
    csrf: "fake-central-csrf",
  });
  expect(
    fixture.requests.some((request) => request.body?.action === "stop"),
  ).toBe(false);
});

// Rule, tier unit: an offline node shows the central's last synced copy, read-only.
// Minimal input: offline node with one instance whose provider login had expired.
it("shows the last synced instances and accounts of an offline node", async () => {
  const fixture = centralFixture();
  Object.assign(fixture.nodes[0], {
    online: false,
    inventory: {
      syncedAt: "2026-01-01T00:00:00.000Z",
      instances: [
        {
          id: "test",
          name: "Cached CLI",
          engine: "claude-code",
          state: "running",
          authentication: { cindy: "stored", provider: "missing" },
          accounts: { cindy: { displayName: "Cached owner" }, provider: null },
          lastAccounts: {
            cindy: null,
            provider: { email: "last@example.test", seenAt: "2026-01-01T00:00:00.000Z" },
          },
        },
      ],
    },
  });
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "View last sync" }));
  const cached = await screen.findByRole("region", { name: "Instances at last sync" });
  expect(within(cached).getByText("Cached CLI")).toBeTruthy();
  expect(within(cached).getByText("Cached owner")).toBeTruthy();
  expect(within(cached).getByText("Last account: last@example.test")).toBeTruthy();
  expect(within(cached).queryByRole("button")).toBeNull();
  expect(
    fixture.requests.some((request) => request.path.includes("/nodes/alpha/api")),
  ).toBe(false);
});
