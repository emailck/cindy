import { readRustTracingField, type RustTracingEvent } from './rust-tracing.js';

const TARGET = 'codex_api::responses_websocket_timing';
const MARKER = 'responses websocket timing';

/** Server-reported timing for a single Responses WebSocket response. */
export interface CodexResponseTiming {
  threadId: string;
  turnId: string;
  responseId: string;
  sampledTokensTotal: number;
  samplingMs: number;
}

/** Suppress identifiers even in malformed, truncated or oversized traces. */
export function isCodexResponseTimingLine(line: string, event?: RustTracingEvent): boolean {
  return line.includes(MARKER) || line.includes(TARGET) || event?.target === TARGET;
}

export function parseCodexResponseTiming(event: RustTracingEvent): CodexResponseTiming | undefined {
  if (event.target !== TARGET || event.message !== MARKER) return undefined;
  const warmup = event.fields.warmup;
  if (warmup !== undefined && warmup !== (event.format === 'json' ? false : 'false')) return undefined;
  if (event.format === 'text' && (event.hasSpan || event.fields.session_id !== undefined ||
      !['thread_id', 'turn_id', 'payload'].every(name => event.fields[name]?.startsWith('"')))) return undefined;
  const threadId = readRustTracingField(event, 'thread_id');
  const turnId = readRustTracingField(event, 'turn_id');
  const payload = readRustTracingField(event, 'payload');
  if (typeof threadId !== 'string' || !threadId || typeof turnId !== 'string' || !turnId ||
      typeof payload !== 'string') return undefined;
  try {
    const metrics = JSON.parse(payload)?.timing_metrics;
    const responseId: unknown = metrics?.response_id;
    const sampled: unknown = metrics?.num_sampled_tokens_total;
    const samplingMs: unknown = metrics?.critical_path?.sampling_and_stream_total_ms;
    if (typeof responseId !== 'string' || !responseId ||
        typeof sampled !== 'number' || !Number.isFinite(sampled) || sampled <= 0 ||
        typeof samplingMs !== 'number' || !Number.isFinite(samplingMs) || samplingMs <= 0) return undefined;
    return { threadId, turnId, responseId, sampledTokensTotal: Math.round(sampled), samplingMs };
  } catch {
    return undefined;
  }
}
