import type { Logger } from '@cindy/maker-core';
import { createClaudeProvider } from './claude';
import { createCodexProvider } from './codex';

/** `claudeExtraModels` applies to Claude providers only; Codex discovers its full list natively. */
export function createProvider(dataDir: string, logger: Logger, env: NodeJS.ProcessEnv = process.env,
  options: { claudeExtraModels?: readonly string[] } = {}) {
  const kind = env.CINDY_HOST_AGENT ?? 'claude-code';
  if (kind === 'claude-code') return createClaudeProvider(dataDir, logger, env, { extraModels: options.claudeExtraModels });
  if (kind === 'codex') return createCodexProvider(dataDir, logger, env);
  throw new Error('CINDY_HOST_AGENT must be claude-code or codex.');
}
