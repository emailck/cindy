import { readClaudeQuota, readClaudeRateLimits } from './claude-quota';
import { createClaudeSubscriptionUsageReader } from './claude-subscription-usage';
import { requestClaudeApiModels } from './claude-api-request';
import { emptyQuota } from '../share-quota';
import { randomBytes } from 'node:crypto';
import type { RemoteAgentHostDeps } from '@cindy/remote-agent-host';
import { execFile } from 'node:child_process';
import { access, constants } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { ClaudeCodeAgent, cleanProcessEnv, stripSensitiveAnthropicEnv, type AuthAdapter, type Logger, type ModelDescriptor } from '@cindy/maker-core';
import { BUNDLED_CATALOG, normalizeClaudeCatalogModelId, resolveClaudeSdkModelId, resolveModelMetadata, type CatalogModel, type Effort } from '@cindy/model-providers';

const run = promisify(execFile);
export interface ClaudeProviderSettings { binary: string; auth: 'native' | 'api-key' }

export function claudeProviderSettings(env: NodeJS.ProcessEnv = process.env): ClaudeProviderSettings {
  const binary = env.CINDY_HOST_CLAUDE_BINARY;
  if (!binary || !path.isAbsolute(binary)) throw new Error('Set CINDY_HOST_CLAUDE_BINARY to the absolute Claude executable path.');
  const auth = env.CINDY_HOST_CLAUDE_AUTH;
  if (auth !== 'native' && auth !== 'api-key') throw new Error('Set CINDY_HOST_CLAUDE_AUTH to native or api-key.');
  return { binary, auth };
}

/** Native auth stays in Claude's credential store; only its public status is read. */
export async function createClaudeProvider(dataDir: string, logger: Logger, env: NodeJS.ProcessEnv = process.env) {
  // Injected env supplies provider settings only. Status and SDK share the ambient execution identity.
  const nativeExecutionEnv = cleanProcessEnv(process.env);
  env = {
    CINDY_HOST_CLAUDE_BINARY: env.CINDY_HOST_CLAUDE_BINARY,
    CINDY_HOST_CLAUDE_AUTH: env.CINDY_HOST_CLAUDE_AUTH,
    ANTHROPIC_API_KEY: env.ANTHROPIC_API_KEY,
    ANTHROPIC_BASE_URL: env.ANTHROPIC_BASE_URL,
  };
  // The SDK merges process.env again; use the existing host boot scrub after capturing explicit API input.
  stripSensitiveAnthropicEnv();
  const settings = claudeProviderSettings(env);
  await access(settings.binary, constants.X_OK);
  const id = settings.auth === 'native' ? 'anthropic' : 'cli-anthropic-api';
  const auth: AuthAdapter = {
    async getState() {
      if (settings.auth === 'api-key') return { authenticated: !!env.ANTHROPIC_API_KEY, authSource: 'api-key' };
      try {
        const { stdout } = await run(settings.binary, ['auth', 'status', '--json'], {
          env: nativeExecutionEnv, timeout: 10_000, maxBuffer: 64 * 1024, windowsHide: true,
        });
        const value = JSON.parse(stdout) as Record<string, unknown>;
        const authenticated = value.loggedIn === true && value.authMethod === 'claude.ai'
          && !value.apiKeySource && (!value.apiProvider || value.apiProvider === 'firstParty');
        return { authenticated, authSource: 'oauth' };
      } catch { return { authenticated: false, errorReason: 'native_cli_not_authenticated' }; }
    },
    async triggerLogin() { throw new Error('Authenticate using the native Claude CLI before starting serve.'); },
    async logout() { throw new Error('Manage Claude authentication using the native Claude CLI.'); },
    async getAuthEnv(): Promise<Record<string, string>> {
      return settings.auth === 'api-key' && env.ANTHROPIC_API_KEY ? { ANTHROPIC_API_KEY: env.ANTHROPIC_API_KEY } : {};
    },
  };
  if (!(await auth.getState()).authenticated) throw new Error('Claude authentication is unavailable. Run the native Claude login or provide ANTHROPIC_API_KEY for api-key mode.');
  const catalog = BUNDLED_CATALOG.providers.find(provider => provider.id === 'anthropic');
  if (!catalog) throw new Error('The bundled Claude catalog is unavailable.');
  const makeAgent = (availableModels: ModelDescriptor[] = []) => new ClaudeCodeAgent({
    auth, binaryPath: settings.binary, logger,
    runtimeConfig: { userDataPath: dataDir, ...(settings.auth === 'api-key' && env.ANTHROPIC_BASE_URL ? { endpoint: env.ANTHROPIC_BASE_URL } : {}) },
    capabilityAdditions: { availableModels },
  });
  let models: CatalogModel[] = [];
  if (settings.auth === 'native') {
    await makeAgent().refreshLocalModels({ onSupportedModels: raw => { models = mapClaudeModels(raw); } });
  } else {
    const base = new URL(env.ANTHROPIC_BASE_URL ?? 'https://api.anthropic.com');
    if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password) throw new Error('Invalid Anthropic API base URL.');
    let after: string | undefined;
    const entries: unknown[] = [];
    do {
      const url = new URL(`${base.href.replace(/\/$/, '')}/v1/models`);
      url.searchParams.set('limit', '100');
      if (after) url.searchParams.set('after_id', after);
      const body = await requestClaudeApiModels(url, env.ANTHROPIC_API_KEY!) as { data?: unknown[]; has_more?: boolean; last_id?: string };
      if (!Array.isArray(body.data)) throw new Error('Invalid Anthropic model discovery response.');
      entries.push(...body.data.map(value => {
        const entry = value as { id?: string; display_name?: string };
        return { value: entry.id, displayName: entry.display_name };
      }));
      const next = body.has_more ? body.last_id : undefined;
      if (next && (next === after || entries.length > 10_000)) throw new Error('Invalid Anthropic model discovery pagination.');
      after = next;
    } while (after);
    models = mapClaudeModels(entries);
  }
  if (!models.length) throw new Error('Claude returned no supported models. Check native CLI authentication and model discovery.');
  const state = createClaudeModelState(models, list => makeAgent(list.map(model => ({ id: model.id, displayName: model.name,
    contextWindow: model.contextWindow ?? 0, efforts: model.efforts, defaultEffort: model.defaultEffort,
    supportsFastMode: model.supportsFastMode,
  }))));
  // Native only: the subscription directory is server-driven. The probe runs in a clean directory without
  // the session whitelist, so it sees the account's full list; session-init captures are whitelist-filtered
  // echoes of the current list and are deliberately not used. Throttled and fire-and-forget: the read that
  // notices a stale list answers with the current one, the next read sees the refresh.
  let checkedAt = Date.now();
  let probing = false;
  const refreshModels = () => {
    if (settings.auth !== 'native' || probing || Date.now() - checkedAt < CLAUDE_MODEL_REFRESH_MS) return;
    probing = true; checkedAt = Date.now();
    void state.agent.refreshLocalModels({ onSupportedModels: raw => { state.apply(raw); } })
      .catch(() => false).finally(() => { probing = false; });
  };
  return {
    kind: 'claude-code' as const, id, get agent() { return state.agent; }, modelIds: state.modelIds,
    sharing: settings.auth === 'native' ? createNativeClaudeSharing(id, state.modelIds, async () => (await auth.getState()).authenticated) : undefined,
    readQuota: async () => settings.auth === 'native' ? readClaudeQuota(settings.binary, dataDir) : emptyQuota('unsupported'),
    // Same-account settings/quota cards (Desktop `maker:usage:claude-subscription`); API keys have no plan.
    readSubscriptionUsage: settings.auth === 'native'
      ? createClaudeSubscriptionUsageReader(() => readClaudeRateLimits(settings.binary, dataDir)).read
      : undefined,
    dispose: async () => {},
    async isAuthenticated() { return (await auth.getState()).authenticated; },
    view(enabled: boolean) {
      // Model-list reads (provider list, capabilities, a guest's refresh) are when a stale list is seen.
      refreshModels();
      return { id, name: settings.auth === 'native' ? catalog.name : 'Anthropic API', source: catalog.source,
        agents: ['claude-code'], auth: { method: settings.auth === 'native' ? 'oauth' : 'api-key' },
        models: { 'claude-code': state.models }, connected: true, remoteInvocationEnabled: enabled,
        routing: {},
      };
    },
  };
}

/** Claude Code refreshes its server-side model directory on its own schedule; re-probe at most this often. */
const CLAUDE_MODEL_REFRESH_MS = 15 * 60_000;

/**
 * Live Claude model list. Claude Code's directory is server-driven (cached under ~/.claude/cache/model-catalog)
 * and changes while `serve` runs; the host used to keep its startup snapshot, so guests of a host started on
 * 2026-11-20 still saw that day's four aliases on 11-30. Sessions already started keep their agent; new
 * sessions get an agent whose Claude Code whitelist matches the new list. `modelIds` changes in place because
 * share bindings hold it for live model admission. Empty and degenerate snapshots keep the current list.
 */
export function createClaudeModelState<Agent>(initial: CatalogModel[], build: (models: CatalogModel[]) => Agent) {
  let models = initial;
  let agent = build(initial);
  const modelIds = new Set(initial.map(model => model.id));
  return {
    modelIds,
    get models() { return models; },
    get agent() { return agent; },
    /** Applies a raw SDK `supportedModels()` snapshot; true when the advertised list changed. */
    apply(raw: unknown[]): boolean {
      const next = mapClaudeModels(raw);
      if (!next.length || isDegenerateShrink(models.length, next.length)) return false;
      if (JSON.stringify(next) === JSON.stringify(models)) return false;
      models = next;
      agent = build(next);
      modelIds.clear();
      for (const model of next) modelIds.add(model.id);
      return true;
    },
  };
}

/**
 * A successful snapshot that drops 2+ models at once and falls below half of the current list is treated
 * as a degenerate response and not applied; removing one model at a time is always accepted. Same rule as
 * the official Desktop's Anthropic discovery (isDegenerateModelListShrink), kept local to the CLI host.
 */
function isDegenerateShrink(previous: number, next: number): boolean {
  if (previous === 0 || next >= previous || previous - next <= 1) return false;
  return next < Math.max(2, Math.ceil(previous / 2));
}

const VERSIONED_NAME = /^(?:Claude\s+)?([A-Za-z]+)\s+(\d+)(?:\.(\d+))?(?![\w.])/;

/**
 * SDK entry → catalog id. The shared resolver reads an alias's version from its description
 * ("Sonnet 5 · …"). Claude Code 2.1.321 moved the version to displayName ("Sonnet 5.5") and left a
 * versionless description, so fable/sonnet/haiku were dropped and only `default` survived. When the
 * description declares no version at all, read displayName for the alias's own family only (`default`
 * says "Default (recommended)" and never matches). A description naming another family still wins.
 */
function resolveSdkModelId(entry: { value: string; description?: unknown; displayName?: unknown }): string | null {
  const resolved = resolveClaudeSdkModelId(entry.value, entry.description);
  if (resolved || (typeof entry.description === 'string' && VERSIONED_NAME.test(entry.description.trim()))) return resolved;
  const alias = normalizeClaudeCatalogModelId(entry.value).toLowerCase();
  const match = typeof entry.displayName === 'string' ? VERSIONED_NAME.exec(entry.displayName.trim()) : null;
  return match && match[1]!.toLowerCase() === alias
    ? `claude-${alias}-${match[2]}${match[3] !== undefined ? `-${match[3]}` : ''}` : null;
}

/**
 * "claude-fable-5-2" → "Fable 5.2" for versions newer than the bundled catalog, the same rule as
 * Desktop's Anthropic discovery (labelFromClaudeModelId). Ids not shaped claude-<family>-<major>[-<minor>]
 * return null and keep the raw id.
 */
function claudeModelLabel(id: string): string | null {
  const match = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?$/.exec(id);
  if (!match) return null;
  const family = match[1]!;
  return `${family[0]!.toUpperCase()}${family.slice(1)} ${match[3] !== undefined ? `${match[2]}.${match[3]}` : match[2]}`;
}

/** SDK membership is authoritative; registry supplies metadata only, never extra members. */
export function mapClaudeModels(raw: unknown[]): CatalogModel[] {
  const result = new Map<string, CatalogModel>();
  for (const value of raw) {
    if (!value || typeof value !== 'object') continue;
    const entry = value as Record<string, unknown>;
    if (typeof entry.value !== 'string') continue;
    const id = resolveSdkModelId({ value: entry.value, description: entry.description, displayName: entry.displayName });
    if (!id) continue;
    if (result.has(id)) continue;
    const metadata = resolveModelMetadata(BUNDLED_CATALOG.modelRegistry, 'anthropic', id, undefined, undefined, 'claude-code');
    const allowedEfforts = new Set(['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra']);
    const efforts: Effort[] = entry.supportsEffort === false ? [] : Array.isArray(entry.supportedEffortLevels)
      ? entry.supportedEffortLevels.filter((effort): effort is Effort => typeof effort === 'string' && allowedEfforts.has(effort))
      : metadata.efforts ?? [];
    result.set(id, { ...metadata, id, name: metadata.name ?? claudeModelLabel(id) ?? id, contextWindow: metadata.contextWindow ?? 0, efforts,
      defaultEffort: efforts.includes('high') ? 'high' : efforts.at(-1) ?? null,
      ...(typeof entry.supportsFastMode === 'boolean' ? { supportsFastMode: entry.supportsFastMode } : {}),
      status: 'active',
    });
  }
  return [...result.values()];
}

/** Runtime logs may contain user content and credentials: expose fixed lifecycle events only. */
export function quietRuntimeLogger(startup?: (message: string, fields?: Record<string, unknown>) => void): Logger {
  const noop = () => undefined;
  const diagnostic: Logger['info'] = (message, fields) => {
    if (message === 'remote agent startup timing') startup?.(message, fields);
  };
  const logger: Logger = { trace: noop, debug: diagnostic, info: diagnostic, warn: noop, error: noop, fatal: noop, child: () => logger };
  return logger;
}

/** Native Claude owns credentials; this binding only carries member/model authority. */
export function createNativeClaudeSharing(id: string, modelIds: ReadonlySet<string>, authenticated: () => Promise<boolean>) {
  return {
    supported: true,
    async prepare() { if (!(await authenticated())) throw new Error('Native Claude login is unavailable.'); },
    bind: async (input: Parameters<NonNullable<RemoteAgentHostDeps['bindGuestProviderRoute']>>[0]) => {
      if (input.kind !== 'claude-code' || input.providerId !== id || !input.isCurrent()) return null;
      let released = false;
      return { routeToken: randomBytes(32).toString('hex'), modelIds: [...modelIds],
        allowsModel: async (model: string) => !released && input.isCurrent() && modelIds.has(model),
        release() { released = true; } };
    },
  };
}
