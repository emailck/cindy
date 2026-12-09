/*
 * 测试价值
 * - 生产入口与可观察结果：readClaudeRateLimits 拿到 get_usage 结果后，探测用的 claude CLI 只被要求退出
 *   （stdin EOF），不会被立刻发信号；挂死时才兜底 SIGTERM → SIGKILL。
 * - Bug 依据：2026-12-09 lax 实例「527」掉线——CLI 回完额度后正在落盘刚轮换的 OAuth 令牌，被立刻
 *   kill，新令牌只留在 tmp 文件，旧 refresh token 已作废，下一次启动续期失败并清空登录态。
 * - 现有覆盖缺口：runtime.integration.test.ts 只 mock 了整个读取器，从未覆盖子进程退出策略。
 * - 最小失败输入：CLI 回 get_usage success 后不立刻退出；旧实现同步 child.kill()。
 * - tier：unit（内存假子进程 + 假定时器，无真实进程与等待）。
 */
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readClaudeRateLimits, type ClaudeQuotaChild } from './claude-quota';

function fakeCli({ exitsOnSignal }: { exitsOnSignal: boolean }) {
  const events = new EventEmitter();
  const stdin = new PassThrough(); const stdout = new PassThrough();
  const kill = vi.fn((_signal?: NodeJS.Signals) => { if (exitsOnSignal) events.emit('close'); return true; });
  const child = Object.assign(events, { stdin, stdout, kill }) as unknown as ClaudeQuotaChild;
  const answer = () => stdout.write(JSON.stringify({ type: 'control_response', response: {
    request_id: 'cindy-quota', subtype: 'success',
    response: { subscription_type: 'team', rate_limits: { five_hour: { utilization: 1 } } } } }) + '\n');
  return { child, stdin, kill, answer, exit: () => events.emit('close') };
}

describe('readClaudeRateLimits probe exit', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
  afterEach(() => { vi.useRealTimers(); });

  it('answers without signalling the CLI, so a token refresh it is persisting can finish', async () => {
    const cli = fakeCli({ exitsOnSignal: true });
    const read = readClaudeRateLimits('claude', '/tmp', () => cli.child);
    cli.answer();
    await expect(read).resolves.toEqual({ rateLimits: { five_hour: { utilization: 1 } }, subscriptionType: 'team' });
    expect(cli.stdin.writableEnded).toBe(true);
    vi.advanceTimersByTime(29_000);
    cli.exit();
    vi.advanceTimersByTime(60_000);
    expect(cli.kill).not.toHaveBeenCalled();
  });

  it('only escalates to SIGTERM then SIGKILL when the CLI never exits', async () => {
    const cli = fakeCli({ exitsOnSignal: false });
    const read = readClaudeRateLimits('claude', '/tmp', () => cli.child);
    cli.answer();
    await read;
    vi.advanceTimersByTime(30_000);
    expect(cli.kill.mock.calls).toEqual([[]]);
    vi.advanceTimersByTime(5_000);
    expect(cli.kill.mock.calls).toEqual([[], ['SIGKILL']]);
  });
});
