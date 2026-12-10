const MAX_PENDING_PING_TIMESTAMPS = 8;

/** 单个 relay socket 的有界、按发送顺序配对的心跳计时，不收集业务或诊断日志。 */
export class RelayHeartbeatMeasurements {
  lastRelayRttMs: number | null = null;
  private readonly sentAt: number[] = [];
  private untrackedPongs = 0;
  private latestEvictedPingAt = 0;
  private readonly recentRttMs: number[] = [];

  get oldestPendingPingAt(): number | undefined {
    // 溢出的 ping 仍会收到 pong；最近被逐出的时间给出最老等待时长的保守下界。
    return this.untrackedPongs > 0 ? this.latestEvictedPingAt : this.sentAt[0];
  }

  get recentRelayRttMs(): readonly number[] {
    return this.recentRttMs;
  }

  sentPing(now: number): void {
    if (this.sentAt.length === MAX_PENDING_PING_TIMESTAMPS) {
      this.latestEvictedPingAt = this.sentAt.shift()!;
      this.untrackedPongs++;
    }
    this.sentAt.push(now);
  }

  cancelPing(sentAt: number): void {
    // 撤销未写出的尾项，但被逐出的旧 ping 已在链路上，不能撤销它的 pong 计数。
    if (this.sentAt[this.sentAt.length - 1] === sentAt) this.sentAt.pop();
  }

  receivedPong(now: number): void {
    if (this.untrackedPongs > 0) {
      this.untrackedPongs--;
      return;
    }
    const oldest = this.sentAt.shift();
    if (oldest === undefined) return;
    const rttMs = Math.max(0, Math.round(now - oldest));
    this.lastRelayRttMs = rttMs;
    this.recentRttMs.push(rttMs);
    if (this.recentRttMs.length > 5) this.recentRttMs.shift();
  }
}
