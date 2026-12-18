import { readShareUsage } from './share-usage';
import type { ProviderShareUsageStore } from '@cindy/remote-agent-host/providerShareUsageStore';
import { createHash } from 'node:crypto';
import { buildProviderShareLink, checkProviderShareGuestAccess, createProviderShareApi, parseProviderSharePeer,
  PROVIDER_SHARE_NEUTRAL_DEVICE_NAME, type ProviderShareOwned } from '@cindy/device-link';
import type { ShareCommand } from './share-control';

export class ShareListRateLimitedError extends Error {
  constructor(readonly retryAt?: number) {
    super('Share list is rate limited');
  }
}

const SHARE_LIST_MAX_COOLDOWN_MS = 5 * 60_000;
const SHARE_LIST_DEFAULT_COOLDOWN_MS = 30_000;
const ROSTER_TRUST_MS = 65_000;
// A rate-limit cooldown must still leave one retry before the trusted roster ages out (upstream 6f5865abe4).
const ROSTER_REFRESH_HEADROOM_MS = 15_000;
const ROSTER_REFRESH_MIN_DELAY_MS = 5_000;
// Direct-add servers admit guests without an owner request, so the first frame of a new member
// may arrive before the 5s background throttle allows a read. Guest-forced reads are bounded like
// upstream's on-demand peer check (one per 5s across all guests) and once a minute per member.
const UNKNOWN_MEMBER_REFRESH_PER_MEMBER_MS = 60_000;
const UNKNOWN_MEMBER_REFRESH_MIN_INTERVAL_MS = 5_000;
const UNKNOWN_MEMBER_TRACK_LIMIT = 256;

export function createShareManager(options: {
  providerId: string; providerName: string; deviceId(): string | null; current(): boolean; enabled(): boolean;
  request(path: string, body?: unknown, identity?: boolean): Promise<unknown>;
  ledger?: ProviderShareUsageStore; ownerScope?: string;
  server: string; notify(text: string): void;
  retire?(match: (peer: string) => boolean): void;
  revoke(match: (peer: string) => boolean, purge: boolean): Promise<void>;
}) {
  let shares: ProviderShareOwned[] = [];
  let fetched = false; let refreshedAt = -Infinity; let lastAttempt = -Infinity;
  let listRetryAfter = -Infinity;
  let inflight: Promise<void> | undefined;
  let mutationEpoch = 0;
  const known = new Set<string>();
  const knownMembers = new Set<string>();
  let membersBaseline = false;
  const unknownSeen = new Map<string, number>();
  let lastUnknownRefresh = -Infinity;
  const blocked = new Set<string>();
  const memberMatch = (shareId: string, memberId: string) => (peer: string) => {
    const value = parseProviderSharePeer(peer);
    return value?.role === 'guest' && value.shareId === shareId && value.memberId === memberId;
  };
  const api = createProviderShareApi({ captureScope: () => ({ isCurrent: options.current }),
    request: (path, request) => {
      if (!request.isCurrent()) throw new Error('Account changed');
      return options.request(path, request.method === 'POST' ? request.body ?? {} : undefined);
    },
  });
  const valid = () => options.current() && options.enabled() && fetched && performance.now() - refreshedAt < ROSTER_TRUST_MS;
  function access(peer: string) {
    const checked = checkProviderShareGuestAccess(peer, { running: true, current: valid(), selfDeviceId: options.deviceId(),
      shares, fetched, remoteControlEnabled: options.enabled(), memberReady: (shareId, memberId) => !blocked.has(`${shareId}:${memberId}`) && (!options.ledger || options.ledger.memberGenerationReady({ ownerScope: options.ownerScope!, ownerDeviceId: options.deviceId()!, shareId, memberId }, shares.find(share => share.shareId === shareId)!.members.find(member => member.memberId === memberId)!.joinedAt)),
      providerAllowed: id => id === options.providerId });
    return 'access' in checked ? checked.access : null;
  }
  async function refresh(force = false) {
    try {
      await refreshOwned(force);
    } catch (error) {
      // Background and guest callers fall back to the existing snapshot's
      // trust window. Owner commands still require a fresh read before writing.
      if (force || !(error instanceof ShareListRateLimitedError)) throw error;
    }
  }
  /** Guest-frame admission: refreshes the roster, immediately for a member the snapshot has never listed. */
  async function admit(peer: string) {
    if (access(peer)) return;
    const value = parseProviderSharePeer(peer);
    if (value?.role !== 'guest') return refresh();
    const key = `${value.shareId}:${value.memberId}`;
    const listed = shares.some(share => share.shareId === value.shareId
      && share.members.some(member => member.memberId === value.memberId));
    const now = performance.now();
    if (!fetched || listed || blocked.has(key)
      || now - (unknownSeen.get(key) ?? -Infinity) < UNKNOWN_MEMBER_REFRESH_PER_MEMBER_MS
      || now - lastUnknownRefresh < UNKNOWN_MEMBER_REFRESH_MIN_INTERVAL_MS) return refresh();
    for (const [seen, at] of unknownSeen) {
      if (unknownSeen.size < UNKNOWN_MEMBER_TRACK_LIMIT && now - at < UNKNOWN_MEMBER_REFRESH_PER_MEMBER_MS) break;
      unknownSeen.delete(seen);
    }
    unknownSeen.delete(key); unknownSeen.set(key, now); lastUnknownRefresh = now;
    try { await refreshOwned(true); }
    catch (error) { if (!(error instanceof ShareListRateLimitedError)) throw error; }
  }
  async function refreshOwned(force: boolean) {
    if (inflight) return inflight;
    const now = performance.now();
    if (now < listRetryAfter) throw new ShareListRateLimitedError();
    if (!force && now - lastAttempt < 5000) return;
    lastAttempt = performance.now();
    const epoch = mutationEpoch;
    inflight = (async () => {
      const owned = await api.listOwned().catch(error => {
        if (error instanceof ShareListRateLimitedError) {
          const delay = error.retryAt === undefined ? SHARE_LIST_DEFAULT_COOLDOWN_MS : error.retryAt - Date.now();
          let cooldown = Math.min(SHARE_LIST_MAX_COOLDOWN_MS, Math.max(5_000, delay));
          const trustLeft = refreshedAt + ROSTER_TRUST_MS - performance.now();
          if (fetched && trustLeft > 0) {
            cooldown = Math.min(cooldown, Math.max(ROSTER_REFRESH_MIN_DELAY_MS, trustLeft - ROSTER_REFRESH_HEADROOM_MS));
          }
          listRetryAfter = performance.now() + cooldown;
        }
        throw error;
      });
      const next = owned.filter(share => share.hostDeviceId === options.deviceId() && share.providerId === options.providerId);
      if (!options.current() || epoch !== mutationEpoch) throw new Error('Account or share state changed');
      const invalidated = [];
      for (const share of shares) for (const member of share.members) {
        const updated = next.find(item => item.shareId === share.shareId)?.members.find(item => item.memberId === member.memberId);
        const purge = !updated || updated.joinedAt !== member.joinedAt;
        if (!purge && updated.status === 'active') continue;
        const match = memberMatch(share.shareId, member.memberId);
        blocked.add(`${share.shareId}:${member.memberId}`);
        options.retire?.(match);
        invalidated.push({ match, purge, shareId: share.shareId, memberId: member.memberId });
      }
      const pending = options.ledger
        ? await options.ledger.reconcileMemberGenerations(options.ownerScope!, options.deviceId()!, next) : [];
      for (const member of pending) {
        const match = memberMatch(member.shareId, member.memberId);
        options.retire?.(match);
        try { await options.revoke(match, true); }
        catch {
          // Keep the durable fence and try again on the next refresh. Other
          // members can still use the new authoritative snapshot.
          continue;
        }
        if (!options.current() || epoch !== mutationEpoch) throw new Error('Account or share state changed');
        await options.ledger!.acknowledgeMemberCleanup(member);
      }
      const cleanedByLedger = (shareId: string, memberId: string) => pending.some(member => member.shareId === shareId && member.memberId === memberId);
      // These members are already retired above and absent or inactive in `next`, so a
      // failed purge only leaves data behind. Strict cleanup may reject (e.g. EBUSY); that
      // must not fail this refresh, or the trusted roster ages out and every other member
      // is refused. The orphan sweep below retries the purge on every refresh.
      for (const member of invalidated) {
        if (!cleanedByLedger(member.shareId, member.memberId)) {
          await options.revoke(member.match, member.purge).catch(() => undefined);
        }
      }
      // On restart also remove deleted members' retained guest data.
      const orphaned = (peer: string) => {
        const value = parseProviderSharePeer(peer);
        return value?.role === 'guest' && !cleanedByLedger(value.shareId, value.memberId)
          && !next.some(share => share.shareId === value.shareId && share.members.some(member => member.memberId === value.memberId));
      };
      options.retire?.(orphaned);
      await options.revoke(orphaned, true).catch(() => undefined);
      if (!options.current() || epoch !== mutationEpoch) throw new Error('Account or share state changed');
      shares = next; fetched = true; refreshedAt = performance.now(); blocked.clear();
      for (const share of shares) for (const request of share.requests) if (!known.has(request.requestId)) {
        known.add(request.requestId);
        options.notify(`Provider share request: ${JSON.stringify({ requestId: request.requestId, name: request.displayName, expiresAt: request.expiresAt })}`);
      }
      // Direct-add servers (f1398c6387) admit members without a request; tell the owner who joined.
      for (const share of shares) for (const member of share.members) {
        const key = `${share.shareId}:${member.memberId}:${member.joinedAt}`;
        if (knownMembers.has(key)) continue;
        knownMembers.add(key);
        if (membersBaseline && member.status === 'active') {
          options.notify(`Provider share member joined: ${JSON.stringify({ memberId: member.memberId, name: member.displayName, joinedAt: member.joinedAt })}`);
        }
      }
      membersBaseline = true;
    })().finally(() => { inflight = undefined; });
    return inflight;
  }
  async function execute(command: ShareCommand) {
    if (command.action === 'usage' || command.action === 'quota') throw new Error('Share quota and usage settings are handled by the host.');
    if (command.action === 'revoke-link') {
      // Revoking an unused link needs no roster read, so a rate-limited list cannot block it, and
      // a failed follow-up read must not report a revocation the server already made (upstream
      // applies it locally and refreshes in the background). Allowed while serving is disabled.
      if (!options.current()) throw new Error('Sharing unavailable');
      mutationEpoch++;
      try { await api.revokeLink(command.id!); } finally { mutationEpoch++; }
      shares = shares.map(share => share.links ? { ...share, links: share.links.filter(item => item.linkId !== command.id) } : share);
      void refresh(true).catch(() => undefined);
      return { ok: true };
    }
    await refresh(true);
    if (!options.current()) throw new Error('Sharing unavailable');
    if (['link', 'approve', 'resume'].includes(command.action) && !options.enabled()) throw new Error('Sharing is disabled');
    if (command.action === 'list') return { shares, usage: options.ledger?.query(new Set(shares.map(share => share.shareId)), 'all') ?? [] };
    if (command.action === 'link') {
      const deviceId = options.deviceId();
      if (!deviceId) throw new Error('Host is offline');
      const nonce = createHash('sha256').update(`${deviceId}:${options.providerId}`).digest('hex');
      const identity = await options.request('/api/me/identity-card', { audience: 'cindy-provider-share', purpose: 'share-link', nonce }, true) as { card?: unknown };
      if (typeof identity.card !== 'string') throw new Error('Identity unavailable');
      const link = await api.createLink({ providerId: options.providerId, providerLabel: options.providerName,
        deviceName: PROVIDER_SHARE_NEUTRAL_DEVICE_NAME, identityCard: identity.card });
      return { url: buildProviderShareLink(link.invitation, options.server), expiresAt: link.expiresAt };
    }
    if (command.action === 'approve' || command.action === 'reject') {
      const request = shares.flatMap(share => share.requests).find(item => item.requestId === command.id);
      if (!request || Date.parse(request.expiresAt) <= Date.now()) throw new Error('Request unavailable');
      if (command.action === 'approve') {
        if (request.pairingCode !== command.code) throw new Error('Pairing code mismatch');
        mutationEpoch++; await api.approve(request.requestId); mutationEpoch++;
      } else { mutationEpoch++; await api.reject(request.requestId); mutationEpoch++; }
    } else {
      const share = shares.find(item => item.members.some(member => member.memberId === command.id));
      if (!share || !command.id) throw new Error('Member unavailable');
      mutationEpoch++; await api.setMember(command.id, command.action); mutationEpoch++;
      if (command.action !== 'resume') {
        blocked.add(`${share.shareId}:${command.id}`);
        shares = shares.map(item => ({ ...item, members: item.members.flatMap(member => member.memberId !== command.id ? [member] : command.action === 'remove' ? [] : [{ ...member, status: 'paused' as const }]) }));
        const match = memberMatch(share.shareId, command.id);
        options.retire?.(match);
        if (command.action === 'remove' && options.ledger) {
          await options.ledger.reconcileMemberGenerations(options.ownerScope!, options.deviceId()!, shares);
        }
        await options.revoke(match, command.action === 'remove');
      }
    }
    if (inflight) await inflight.catch(() => undefined);
    await refresh(true);
    return { ok: true };
  }
  return { access, refresh, admit, execute, async usage(peer: string) {
    const grant = access(peer);
    const share = grant && shares.find(s => s.shareId === grant.shareId);
    if (!grant || !share || !options.ledger) throw new Error('Share usage unavailable');
    return readShareUsage(options.ledger, share, grant.memberId, options.providerId);
  }, quotaAccess(peer: string) {
    const grant = access(peer);
    if (!grant) return null;
    const share = shares.find(s => s.shareId === grant.shareId);
    // History contains every current member; any roster change invalidates an in-flight reply.
    return share ? JSON.stringify([grant, share.members, mutationEpoch]) : null;
  } };
}
