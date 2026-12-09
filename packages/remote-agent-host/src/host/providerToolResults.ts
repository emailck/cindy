import { constants } from 'node:fs';
import fsp, { type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';

import {
  claudeToolResultPathsInCommand,
  claudeToolResultReadGuidance,
  normalizedExistingPath,
  parseClaudeToolResultPath,
} from '@cindy/maker-core';

import type { TunnelHttpRequest, TunnelHttpResponse } from './tunnel.js';

const FULL_READ_BYTES = 256 * 1024;
const MAX_LINES = 2000;
const MAX_LINE_CHARS = 2000;

function toolCall(request: TunnelHttpRequest) {
  if (request.method !== 'POST' || request.path.split('?')[0] !== '/mcp/cindy_exec' || !request.body) return null;
  try {
    const msg = JSON.parse(request.body.toString('utf8'));
    const args: Record<string, unknown> = msg?.params?.arguments;
    const name: unknown = msg?.params?.name;
    const id: unknown = msg?.id;
    if (msg?.jsonrpc === '2.0' && msg.method === 'tools/call'
      && (typeof id === 'string' || typeof id === 'number')
      && (name === 'Read' || name === 'Bash') && args && typeof args === 'object' && !Array.isArray(args)) {
      return { id, name, args };
    }
  } catch { /* Let the controller handle malformed requests. */ }
  return null;
}

function positiveInteger(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(1, Math.floor(value) || fallback) : fallback;
}

async function readSpillover(file: FileHandle, size: bigint, args: Record<string, unknown>, signal: AbortSignal) {
  if (size === 0n) return '<system-reminder>Warning: the file exists but the contents are empty.</system-reminder>';
  const hasRange = [args.offset, args.limit].some(value => typeof value === 'number' && Number.isFinite(value));
  if (!hasRange && size > FULL_READ_BYTES) {
    return null;
  }
  const start = positiveInteger(args.offset, 1);
  const limit = Math.min(positiveInteger(args.limit, MAX_LINES), MAX_LINES);
  const stream = file.createReadStream({ encoding: 'utf8', autoClose: false, signal });
  const reader = readline.createInterface({ input: stream, crlfDelay: Infinity });
  const lines: string[] = [];
  let lineNo = 0;
  try {
    for await (const line of reader) {
      if (++lineNo < start) continue;
      lines.push(`${lineNo}\t${line.slice(0, MAX_LINE_CHARS)}`);
      if (lines.length === limit) break;
    }
  } finally {
    reader.close();
    stream.destroy();
  }
  return lines.length ? lines.join('\n')
    : `<system-reminder>Warning: the file exists but is shorter than the provided offset (${start}). The file has ${lineNo} lines.</system-reminder>`;
}

/** The run's Claude process can read its own spilled text. No other provider-side file or shell access. */
export function createProviderToolResultsInterceptor(options: {
  shadowDir: string;
  configDirs: ReadonlySet<string>;
  sessionId(): string | undefined;
  isAuthorized(): boolean;
}) {
  return async (request: TunnelHttpRequest, signal: AbortSignal): Promise<TunnelHttpResponse | null> => {
    const call = toolCall(request);
    const sessionId = options.sessionId();
    if (!call || !sessionId || !options.configDirs.size) return null;
    const { args, name, id } = call;
    const targets = name === 'Read'
      ? (typeof args.file_path === 'string' && args.file_path.includes('tool-results') ? [args.file_path] : [])
      : (typeof args.command === 'string' ? claudeToolResultPathsInCommand(args.command) : []);
    if (!targets.length) return null;

    const reply = (text: string, isError = false): TunnelHttpResponse => ({
      status: 200,
      headers: [['content-type', 'application/json']],
      body: Buffer.from(JSON.stringify({
        jsonrpc: '2.0', id, result: { content: [{ type: 'text', text }], ...(isError ? { isError } : {}) },
      })),
    });
    const authorized = () => !signal.aborted && options.sessionId() === sessionId && options.isAuthorized();
    const denied = () => reply('Access denied: this run is no longer authorized.', true);

    const shadowCwds = [options.shadowDir, await normalizedExistingPath(options.shadowDir)];
    for (const config of options.configDirs) {
      const realConfig = await fsp.realpath(config).catch(() => null);
      for (const target of targets) {
        const match = parseClaudeToolResultPath(target, realConfig ? [config, realConfig] : [config], shadowCwds, sessionId);
        if (!match) continue;
        if (!authorized()) return denied();
        if (name === 'Bash') return reply(claudeToolResultReadGuidance(target), true);
        if (!realConfig) return reply('The Claude tool-results directory is unavailable on the remote model host.', true);

        const dir = path.join(realConfig, path.relative(match.configDir, match.toolResultsDir));
        const file = path.join(dir, match.relativeFile);
        const unsafe = () => reply('Access denied: the spillover path does not resolve to its expected tool-results location.', true);
        try {
          // Ensure no project/session directory redirects, and no symlink or junction redirects the file.
          const sameLocation = async (expected: string) => path.relative(expected, await fsp.realpath(expected)) === '';
          if (!await sameLocation(dir) || !await sameLocation(file)) return unsafe();
          const before = await fsp.lstat(file, { bigint: true });
          if (!before.isFile()) return reply('Cannot read a non-file entry in tool-results.', true);
          if (before.nlink !== 1n) return unsafe();
          if (!authorized()) return denied();

          // Read the same descriptor we validate. Recheck the path after open for platforms without O_NOFOLLOW.
          const handle = await fsp.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
          let text: string | null;
          try {
            const opened = await handle.stat({ bigint: true });
            if (!opened.isFile() || opened.nlink !== 1n || opened.dev !== before.dev || opened.ino !== before.ino
              || !await sameLocation(file)) return unsafe();
            if (!authorized()) return denied();
            text = await readSpillover(handle, opened.size, args, signal);
          } finally {
            await handle.close();
          }
          if (!authorized()) return denied();
          return text === null ? reply('File exceeds the 256KB full Read limit. Use offset and limit to read portions of it.', true) : reply(text);
        } catch (error) {
          if (!authorized()) return denied();
          const code = (error as NodeJS.ErrnoException).code;
          if (code === 'ELOOP') return unsafe();
          return reply(code === 'ENOENT' || code === 'ENOTDIR'
            ? 'Spillover file not found on the remote model host.'
            : 'Unable to read the spillover file on the remote model host.', true);
        }
      }
    }
    return null;
  };
}
