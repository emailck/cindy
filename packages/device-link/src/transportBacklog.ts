import type { Envelope } from './protocol.js';

/** Report frame kinds only; backlog diagnostics must not expose channels or payloads. */
export function summarizeQueuedKinds(entries: Iterable<{ envelope: Envelope }>): string {
  const counts = new Map<Envelope['kind'], number>();
  for (const { envelope: { kind } } of entries) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  return [...counts].map(([kind, count]) => `${kind}=${count}`).join(',');
}
