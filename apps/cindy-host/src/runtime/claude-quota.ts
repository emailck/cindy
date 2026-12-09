import { spawn } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';
import { cleanProcessEnv, stripSensitiveAnthropicEnv } from '@cindy/maker-core';
import { claudeQuota, emptyQuota, type QuotaAccount } from '../share-quota';

/** Raw `get_usage` body; `empty` only when the CLI explicitly reports no plan limits. */
export type ClaudeRateLimitsRead = 'empty' | { rateLimits: unknown; subscriptionType: string | null };

/** Minimal child surface so the exit policy can be driven without a real CLI. */
export interface ClaudeQuotaChild {
  readonly stdin: Writable;
  readonly stdout: Readable;
  kill(signal?: NodeJS.Signals): boolean;
  on(event: 'error', listener: (error: Error) => void): unknown;
  on(event: 'close', listener: () => void): unknown;
}
export type SpawnClaudeQuota = (binary: string, args: string[], options: { cwd: string; env: NodeJS.ProcessEnv }) => ClaudeQuotaChild;

const spawnClaudeQuota: SpawnClaudeQuota = (binary, args, { cwd, env }) =>
  spawn(binary, args, { cwd, env, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });

const RESPONSE_TIMEOUT_MS = 15_000;
/**
 * The probe CLI may refresh the OAuth token while answering and persist the rotated pair after the
 * response (tmp file + rename). Signalling it right after the answer lost the new pair while the
 * server had already revoked the old refresh token, logging the account out on the next start.
 * So the CLI is only asked to exit (stdin EOF); signals are a last resort for a hung process.
 */
const EXIT_GRACE_MS = 30_000;
const FORCE_KILL_MS = 5_000;

/** Share projection of the native read; a body without limits stays "unavailable" as before. */
export async function readClaudeQuota(binary: string, cwd: string): Promise<QuotaAccount> {
  const read = await readClaudeRateLimits(binary, cwd);
  return read === 'empty' ? emptyQuota('unsupported') : claudeQuota(read.rateLimits);
}

/** Same native get_usage control request as Desktop. Never read subscription credentials. */
export async function readClaudeRateLimits(binary: string, cwd: string, spawnProcess: SpawnClaudeQuota = spawnClaudeQuota): Promise<ClaudeRateLimitsRead> {
  const env = cleanProcessEnv(process.env);
  stripSensitiveAnthropicEnv(env);
  delete env.CLAUDE_CONFIG_DIR;
  delete env.CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST;
  return new Promise((resolve, reject) => {
    const child = spawnProcess(binary, ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json',
      '--verbose', '--no-session-persistence', '--strict-mcp-config', '--setting-sources', 'user'], { cwd, env });
    let settled = false; let exited = false; let buffer = '';
    let graceTimer: ReturnType<typeof setTimeout> | undefined;
    let killTimer: ReturnType<typeof setTimeout> | undefined;
    const release = () => {
      if (exited) return;
      child.stdin.end();
      graceTimer = setTimeout(() => {
        child.kill();
        killTimer = setTimeout(() => child.kill('SIGKILL'), FORCE_KILL_MS); killTimer.unref();
      }, EXIT_GRACE_MS);
      graceTimer.unref();
    };
    const finish = (value?: ClaudeRateLimitsRead) => {
      if (settled) return;
      settled = true; clearTimeout(timer); buffer = '';
      if (value) resolve(value); else reject(new Error('Native Claude quota is unavailable.'));
      release();
    };
    const timer = setTimeout(() => finish(), RESPONSE_TIMEOUT_MS);
    child.on('error', () => finish());
    // EPIPE when the CLI exits early; also keeps a late EPIPE after stdin EOF from going unhandled.
    child.stdin.on('error', () => finish());
    child.stdout.on('error', () => finish());
    child.on('close', () => {
      exited = true; clearTimeout(graceTimer); clearTimeout(killTimer);
      finish();
    });
    // Keep draining after settling so a still-running CLI never blocks on a full pipe.
    child.stdout.on('data', chunk => {
      if (settled) return;
      buffer += chunk.toString();
      if (buffer.length > 1024 * 1024) { finish(); return; }
      let newline;
      while (!settled && (newline = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newline); buffer = buffer.slice(newline + 1);
        try {
          const row = JSON.parse(line);
          if (row.type !== 'control_response' || row.response?.request_id !== 'cindy-quota') continue;
          if (row.response.subtype !== 'success') { finish(); return; }
          const body = row.response.response;
          const plan = typeof body?.subscription_type === 'string' ? body.subscription_type.trim() : '';
          finish(body?.rate_limits_available === false ? 'empty' : { rateLimits: body?.rate_limits, subscriptionType: plan || null });
        } catch { /* Ignore non-protocol diagnostics; never expose raw output. */ }
      }
    });
    child.stdin.write(JSON.stringify({ type: 'control_request', request_id: 'cindy-init', request: { subtype: 'initialize' } }) + '\n');
    child.stdin.write(JSON.stringify({ type: 'control_request', request_id: 'cindy-quota', request: { subtype: 'get_usage', skip_behaviors: true } }) + '\n');
  });
}
