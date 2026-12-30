/** 测试价值：MGR-002 全新后端无已有覆盖。生产 HTTP/WS + service + SQLite，fake Docker。
 * 最小失败输入：匿名写入、跨源 WS、旧登录取消与新登录交错、一次 create 失败。
 * 可观察结果：认证/CSRF/所有权拒绝，秘密不回显，持久化与锁一致。tier: integration。
 * 单文件耗时见交付记录；不使用真实账号、外部网络或 Docker。 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { Store } from './store.js';
import { Auth, DEFAULT_SESSION_LIFETIME_MS, parseSessionLifetimeMs } from './auth.js';
import { ManagerService } from './service.js';
import { createManagerServer } from './server.js';
import type { DockerRuntime, ProbeKind, RuntimeInstance, RuntimeInspection, RuntimeLogin, RuntimeNetwork, RuntimeProxy } from './runtime-types.js';
class FakeLogin implements RuntimeLogin {
    cancelled = false;
    inputData = '';
    outputs = new Set<(data: string) => void>();
    exits = new Set<(code: number) => void>();
    input(data: string) { this.inputData += data; }
    async resize() { }
    async cancel() { this.cancelled = true; }
    onOutput(fn: (data: string) => void) { this.outputs.add(fn); return () => { this.outputs.delete(fn); }; }
    onExit(fn: (code: number) => void) { this.exits.add(fn); return () => { this.exits.delete(fn); }; }
    output(data: string) { this.outputs.forEach(fn => fn(data)); }
    exit() { this.exits.forEach(fn => fn(0)); }
}
class FakeRuntime implements DockerRuntime {
    async testProxy(proxy: RuntimeProxy | null) { this.proxies.push(proxy); return { ip: '203.0.113.7', country: 'Fixture', region: 'Region', city: 'City' }; }
    states = new Map<string, RuntimeInspection['state']>();
    logins: FakeLogin[] = [];
    failCreate = false;
    failStop = false;
    proxies: (RuntimeProxy | null | undefined)[] = [];
    async create(instance: RuntimeInstance, proxy?: RuntimeProxy | null) { if (this.failCreate) {
        this.failCreate = false;
        throw new Error('RAW_DOCKER_SECRET');
    } this.states.set(instance.id, 'stopped'); this.proxies.push(proxy); }
    async inspect(instance: RuntimeInstance): Promise<RuntimeInspection> { return { state: this.states.get(instance.id) ?? 'missing' }; }
    async start(instance: RuntimeInstance, proxy?: RuntimeProxy | null) { this.states.set(instance.id, 'running'); this.proxies.push(proxy); this.targets.push(instance); }
    async stop(instance: RuntimeInstance) {if(this.failStop){this.failStop=false;throw Object.assign(new Error('raw error'),{code:'STOP_TIMEOUT'});} this.states.set(instance.id, 'stopped'); }
    archived: string[] = [];
    async archive(instance: RuntimeInstance) { this.archived.push(instance.id); this.states.delete(instance.id); }
    checks = 0;
    checkGate?: Promise<void>;
    accounts?: RuntimeInspection['accounts'];
    authentication: NonNullable<RuntimeInspection['authentication']> = { cindy: 'stored', provider: 'authenticated' };
    async check(instance: RuntimeInstance) { this.checks++; await this.checkGate; return { ...await this.inspect(instance), authentication: this.authentication, ...(this.accounts ? { accounts: this.accounts } : {}) }; }
    async share() { return { shares: { requests: [], members: [] }, usage: {} }; }
    probes: { kind: ProbeKind; proxy?: RuntimeProxy | null }[] = [];
    probeGate?: Promise<void>;
    async probe(_instance: RuntimeInstance, kind: ProbeKind, proxy?: RuntimeProxy | null) {
        this.probes.push({ kind, proxy }); await this.probeGate;
        return kind === 'hello' ? { ok: true, reply: 'Hi there', durationMs: 5, checkedAt: '2026-01-01T00:00:00.000Z' }
            : { state: 'ready' as const, plan: 'pro', windows: [{ kind: 'session' as const, usedPercent: 12 }], checkedAt: '2026-01-01T00:00:00.000Z' };
    }
    async openLogin() { const login = new FakeLogin(); this.logins.push(login); return login; }
    networks = new Map<string, RuntimeNetwork>();
    targets: RuntimeInstance[] = [];
    async allocateSubnet(used: string[]) { for (let i = 0; ; i++) if (!used.includes(`172.30.${i}.0/24`)) return `172.30.${i}.0/24`; }
    async applyNetwork(network: RuntimeNetwork) { this.networks.set(network.id, network); }
    async inspectNetwork(network: RuntimeNetwork) { return this.networks.has(network.id) ? 'running' as const : 'missing' as const; }
    async removeNetwork(network: RuntimeNetwork) { this.networks.delete(network.id); }
    async testNetwork() { return { ip: '198.51.100.9', country: 'Fixture', region: '', city: '' }; }
}
const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => { for (const cleanup of cleanups.splice(0).reverse())
    await cleanup(); });
async function fixture(options: { heartbeatMs?: number } = {}) {
    const directory = mkdtempSync(join(tmpdir(), 'cindy-manager-test-'));
    let now = Date.now();
    const store = new Store(directory), auth = new Auth(store, 60000, () => now), runtime = new FakeRuntime(), service = new ManagerService(store, runtime, 'test:local');
    auth.initialize('invalid-test-password');
    writeFileSync(join(directory, 'index.html'), '<html>fixture</html>');
    const app = createManagerServer({ service, auth, origin: 'http://manager.test', webDirectory: directory, heartbeatMs: options.heartbeatMs });
    await new Promise<void>(done => app.server.listen(0, '127.0.0.1', done));
    const address = app.server.address();
    if (!address || typeof address === 'string')
        throw new Error('Address missing');
    const port = address.port;
    cleanups.push(async () => { await app.close(); store.close(); rmSync(directory, { recursive: true, force: true }); });
    function call(method: string, path: string, data?: unknown, headers: Record<string, string> = {}) {
        return new Promise<{
            status: number;
            body: any;
            headers: Record<string, any>;
        }>((done, reject) => {
            const req = request({ host: '127.0.0.1', port, path, method, headers: { Host: 'manager.test', ...(data === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers } }, res => {
                const chunks: Buffer[] = [];
                res.on('data', chunk => chunks.push(Buffer.from(chunk)));
                res.on('end', () => { const raw = Buffer.concat(chunks).toString(); let body: unknown; try {
                    body = JSON.parse(raw);
                }
                catch {
                    body = raw;
                } done({ status: res.statusCode!, body, headers: res.headers }); });
            });
            req.on('error', reject);
            req.end(data === undefined ? undefined : JSON.stringify(data));
        });
    }
    async function signIn() { const result = await call('POST', '/api/session', { password: 'invalid-test-password' }, { Origin: 'http://manager.test' }); expect(result.status).toBe(200); return { Cookie: result.headers['set-cookie'][0].split(';')[0], Origin: 'http://manager.test', 'X-CSRF-Token': result.body.csrfToken } as Record<string, string>; }
    async function create(headers: Record<string, string>) { const result = await call('POST', '/api/instances', { name: 'Test host', engine: 'codex', proxyMode: 'none' }, headers); expect(result.status).toBe(201); return result.body.instance.id as string; }
    function socket(loginId: string, headers: Record<string, string>, autoPong = true) { return new WebSocket(`ws://127.0.0.1:${port}/api/logins/${loginId}`, { headers: { Host: 'manager.test', ...headers }, autoPong }); }
    return { directory, store, auth, runtime, service, call, signIn, create, socket, expire: () => { now += 60001; } };
}
describe('host manager production HTTP and login security', () => {
    it('requires session, trusted origin and CSRF; logout revokes cookie', async () => {
        const f = await fixture();
        expect((await f.call('GET', '/api/instances')).status).toBe(401);
        expect((await f.call('POST', '/api/session', { password: 'invalid-test-password' }, { Origin: 'http://evil.test' })).status).toBe(403);
        const h = await f.signIn();
        expect((await f.call('POST', '/api/instances', { name: 'x', engine: 'codex', proxyMode: 'none' }, { Cookie: h.Cookie!, Origin: h.Origin! })).status).toBe(403);
        expect((await f.call('GET', '/api/instances', undefined, { ...h, Host: 'evil.test' })).status).toBe(403);
        const id = await f.create(h);
        expect((await f.call('GET', `/api/instances/${id}`, undefined, h)).body.instance.state).toBe('stopped');
        expect((await f.call('DELETE', '/api/session', undefined, h)).status).toBe(200);
        expect((await f.call('GET', '/api/instances', undefined, h)).status).toBe(401);
    });
    it('encrypts proxy credentials, persists records and applies proxy overrides on next start', async () => {
        const f = await fixture(), h = await f.signIn(), id = await f.create(h);
        const proxy = { proxyUrl: 'http://proxy.test:8080', proxyUsername: 'invalid-user', proxyPassword: 'invalid-proxy-secret' };
        expect((await f.call('PUT', '/api/settings', proxy, h)).body).toEqual({ image: 'test:local', proxyConfigured: true, proxyUrl: 'http://proxy.test:8080', gatewayImage: null });
        expect(readFileSync(join(f.directory, 'manager.sqlite')).includes(Buffer.from(proxy.proxyPassword))).toBe(false);
        for (const proxyUrl of ['http://user:secret@proxy.test:8080', 'https://proxy.test:8080'])
            expect((await f.call('PUT', '/api/settings', { proxyUrl }, h)).status).toBe(400);
        const reopened = new Store(f.directory);
        expect(reopened.instance(id)?.name).toBe('Test host');
        expect(reopened.proxy()?.password).toBe(proxy.proxyPassword);
        reopened.close();
        await f.call('POST', `/api/instances/${id}/actions`, { action: 'start' }, h);
        expect(f.runtime.proxies.at(-1)).toBeNull();
        expect((await f.call('PATCH', `/api/instances/${id}`, { proxyMode: 'default' }, h)).status).toBe(409);
        await f.call('POST', `/api/instances/${id}/actions`, { action: 'stop' }, h);
        await f.call('PATCH', `/api/instances/${id}`, { proxyMode: 'default' }, h);
        await f.call('POST', `/api/instances/${id}/actions`, { action: 'start' }, h);
        expect(f.runtime.proxies.at(-1)?.password).toBe(proxy.proxyPassword);
        await f.call('PUT', '/api/settings', { proxyUrl: null }, h);
        expect(f.service.settings().proxyConfigured).toBe(false);
    });
    // Integration: production HTTP routes + encrypted SQLite. A custom proxy must
    // survive reopen, stay isolated from defaults/other instances, and reach runtime
    // operations without returning credentials. Existing tests cover only the global proxy.
    it('isolates custom proxies, preserves blank credentials and tests drafts without saving', async () => {
        const f = await fixture(), h = await f.signIn();
        const missing = await f.call('POST', '/api/proxy/test', { proxyMode: 'default' }, h);
        expect(missing.status).toBe(400);
        expect(missing.body.error.code).toBe('PROXY_NOT_CONFIGURED');
        const first = await f.call('POST', '/api/instances', { name: 'Custom', engine: 'claude-code', proxyMode: 'custom',
            proxyUrl: 'http://first.invalid:8080', proxyUsername: 'fixture-user', proxyPassword: 'invalid-custom-secret' }, h);
        expect(first.status).toBe(201);
        const id = first.body.instance.id;
        expect(first.body.instance).toMatchObject({ proxyMode: 'custom', proxyUrl: 'http://first.invalid:8080', proxyAuthConfigured: true });
        expect(JSON.stringify(first.body)).not.toContain('invalid-custom-secret');
        expect(readFileSync(join(f.directory, 'manager.sqlite')).includes(Buffer.from('invalid-custom-secret'))).toBe(false);
        const reopened = new Store(f.directory);
        try { expect(reopened.proxy(id)?.password).toBe('invalid-custom-secret'); expect(reopened.proxy()).toBeNull(); }
        finally { reopened.close(); }
        await f.call('PUT', '/api/settings', { proxyUrl: 'http://default.invalid:8080' }, h);
        const other = await f.create(h);
        await f.call('POST', `/api/instances/${id}/actions`, { action: 'start' }, h);
        expect(f.runtime.proxies.at(-1)?.password).toBe('invalid-custom-secret');
        expect((await f.call('PATCH', `/api/instances/${id}`, { proxyUrl: 'http://changed.invalid' }, h)).status).toBe(409);
        const draft = { proxyMode: 'custom', instanceId: id, proxyUrl: 'http://first.invalid:8080', proxyPassword: '' };
        expect((await f.call('POST', '/api/proxy/test', draft, h)).body.ip).toBe('203.0.113.7');
        expect(f.runtime.proxies.at(-1)?.password).toBe('invalid-custom-secret');
        expect((await f.call('POST', '/api/proxy/test', draft, { Cookie: h.Cookie!, Origin: h.Origin! })).status).toBe(403);
        await f.call('POST', '/api/proxy/test', { ...draft, proxyUrl: 'http://draft.invalid:8080' }, h);
        expect(f.runtime.proxies.at(-1)?.password).toBeUndefined();
        expect(f.service.store.proxy(id)?.url).toBe('http://first.invalid:8080');
        await f.call('POST', `/api/instances/${id}/actions`, { action: 'stop' }, h);
        await f.call('PATCH', `/api/instances/${id}`, { proxyPassword: '' }, h);
        expect(f.service.store.proxy(id)?.password).toBe('invalid-custom-secret');
        await f.call('PATCH', `/api/instances/${id}`, { proxyClearAuth: true }, h);
        expect(f.service.store.proxy(id)).toEqual({ url: 'http://first.invalid:8080' });
        await f.call('POST', `/api/instances/${other}/actions`, { action: 'start' }, h);
        expect(f.runtime.proxies.at(-1)).toBeNull();
    });
    it('keeps the new login lock after cancelling an old completed login', async () => {
        const f = await fixture(), h = await f.signIn(), id = await f.create(h);
        const first = await f.call('POST', `/api/instances/${id}/login`, { target: 'provider' }, h);
        expect(first.status).toBe(201);
        expect((await f.call('POST', `/api/instances/${id}/actions`, { action: 'start' }, h)).status).toBe(409);
        f.runtime.logins[0]!.exit();
        expect((await f.call('POST', `/api/instances/${id}/login`, { target: 'provider' }, h)).status).toBe(201);
        await f.service.cancelLogin(f.service.logins.get(first.body.loginId)!);
        expect((await f.call('POST', `/api/instances/${id}/actions`, { action: 'start' }, h)).status).toBe(409);
        await f.call('DELETE', '/api/session', undefined, h);
        expect(f.runtime.logins[1]!.cancelled).toBe(true);
    });
    it('binds terminal to creator and origin, streams native output, cancels on disconnect', async () => {
        const f = await fixture(), owner = await f.signIn(), other = await f.signIn(), id = await f.create(owner);
        const login = await f.call('POST', `/api/instances/${id}/login`, { target: 'provider' }, owner), loginId = login.body.loginId;
        for (const h of [other, { ...owner, Origin: 'http://evil.test' }]) {
            const ws = f.socket(loginId, h);
            ws.on('error', () => { });
            const [, res] = await once(ws, 'unexpected-response');
            expect([403, 404]).toContain(res.statusCode);
            res.resume();
            ws.terminate();
        }
        const ws = f.socket(loginId, owner);
        await once(ws, 'open');
        const output = once(ws, 'message');
        f.runtime.logins[0]!.output('native login output');
        expect(JSON.parse((await output)[0].toString())).toEqual({ type: 'output', data: 'native login output' });
        ws.send(JSON.stringify({ type: 'answer', value: 'invalid-test-answer' }));
        ws.close();
        await once(ws, 'close');
        expect(f.runtime.logins[0]!.cancelled).toBe(true);
        expect(f.runtime.logins[0]!.inputData).toBe('invalid-test-answer\r');
    });
    // 测试价值：登录链接生成后终端长时间无输出，反向代理按空闲超时切断 WebSocket，
    // 连接关闭即取消登录，前端显示「已断开」。服务端心跳保活；不回 pong 的死连接才终止。
    // 缺口：相邻用例只有客户端主动 ping，服务端从不发心跳。最小失败输入：打开终端后无任何输出。
    // tier：integration（真实 socket，心跳间隔注入 20ms，无固定等待）。
    it('keeps an idle login terminal alive with server pings and cancels only an unresponsive one', async () => {
        const f = await fixture({ heartbeatMs: 20 }), h = await f.signIn();
        const live = await f.call('POST', `/api/instances/${await f.create(h)}/login`, { target: 'provider' }, h);
        const ws = f.socket(live.body.loginId, h);
        await once(ws, 'open');
        for (let i = 0; i < 3; i++) await once(ws, 'ping');
        expect(ws.readyState).toBe(WebSocket.OPEN);
        expect(f.runtime.logins[0]!.cancelled).toBe(false);
        const dead = await f.call('POST', `/api/instances/${await f.create(h)}/login`, { target: 'provider' }, h);
        const silent = f.socket(dead.body.loginId, h, false);
        await once(silent, 'open');
        await once(silent, 'close');
        await vi.waitFor(() => expect(f.runtime.logins[1]!.cancelled).toBe(true));
        expect(f.runtime.logins[0]!.cancelled).toBe(false);
        ws.close();
        await once(ws, 'close');
    });
    // MGR-010: the terminal is output-only. Only an explicit single-line answer
    // may reach native stdin; rejected values must never be reflected to the browser.
    it('rejects control characters and legacy raw input without forwarding or echoing the answer', async () => {
        const f = await fixture(), h = await f.signIn(), id = await f.create(h);
        for (const message of [
            { type: 'answer', value: '' },
            { type: 'answer', value: 'x'.repeat(4097) },
            { type: 'answer', value: 'invalid-secret\nsecond-line' },
            { type: 'answer', value: 'invalid-secret\x1b' },
            { type: 'answer', value: 'invalid-secret\x7f' },
            { type: 'input', data: '\x03invalid-secret' },
        ]) {
            const result = await f.call('POST', `/api/instances/${id}/login`, { target: 'provider' }, h);
            const runtime = f.runtime.logins.at(-1)!;
            const ws = f.socket(result.body.loginId, h);
            await once(ws, 'open');
            const replies: unknown[] = [];
            ws.on('message', data => { replies.push(JSON.parse(data.toString())); });
            const closed = once(ws, 'close');
            const barrier = Promise.race([once(ws, 'pong'), closed]);
            ws.send(JSON.stringify(message));
            ws.ping();
            await barrier;
            expect(runtime.inputData).toBe('');
            expect(replies).toEqual([{ type: 'error', message: 'Invalid terminal message.' }]);
            expect(JSON.stringify(replies)).not.toContain('invalid-secret');
            ws.close();
            await closed;
        }
    });
    // Regression: Docker removed an exit-0 login container while a terminal resize
    // was in flight; the late rejection must not replace the native login result.
    it('keeps exit zero final when an in-flight resize rejects and ignores later terminal input', async () => {
        const f = await fixture(), h = await f.signIn(), id = await f.create(h);
        const result = await f.call('POST', `/api/instances/${id}/login`, { target: 'provider' }, h);
        const runtime = f.runtime.logins[0]!;
        let resizeCalls = 0;
        let resizeStarted!: () => void;
        let rejectResize!: (error: Error) => void;
        const started = new Promise<void>(resolve => { resizeStarted = resolve; });
        const pendingResize = new Promise<void>((_resolve, reject) => { rejectResize = reject; });
        runtime.resize = () => { resizeCalls++; resizeStarted(); return pendingResize; };
        const ws = f.socket(result.body.loginId, h);
        await once(ws, 'open');
        const messages: unknown[] = [];
        ws.on('message', data => { messages.push(JSON.parse(data.toString())); });
        ws.send(JSON.stringify({ type: 'resize', cols: 80, rows: 24 }));
        await started;
        const exit = once(ws, 'message');
        runtime.exit();
        expect(JSON.parse((await exit)[0].toString())).toEqual({ type: 'exit', code: 0 });
        rejectResize(new Error('fake container already removed'));
        ws.send(JSON.stringify({ type: 'answer', value: 'must not reach completed login' }));
        ws.send(JSON.stringify({ type: 'input', data: 'legacy input must also be ignored after exit' }));
        ws.send(JSON.stringify({ type: 'resize', cols: 100, rows: 30 }));
        // Ping is a socket ordering barrier; no timers or arbitrary wait are needed.
        const pong = once(ws, 'pong');
        ws.ping();
        await pong;
        expect(messages).toEqual([{ type: 'exit', code: 0 }]);
        expect(runtime.inputData).toBe('');
        expect(resizeCalls).toBe(1);
        ws.close();
        await once(ws, 'close');
    });
    it('reports active terminal resize failure as an advisory warning', async () => {
        const f = await fixture(), h = await f.signIn(), id = await f.create(h);
        const result = await f.call('POST', `/api/instances/${id}/login`, { target: 'provider' }, h);
        const runtime = f.runtime.logins[0]!;
        runtime.resize = async () => { throw new Error('fake resize failure'); };
        const ws = f.socket(result.body.loginId, h);
        await once(ws, 'open');
        const warning = once(ws, 'message');
        ws.send(JSON.stringify({ type: 'resize', cols: 80, rows: 24 }));
        expect(JSON.parse((await warning)[0].toString())).toEqual({
            type: 'warning', code: 'TERMINAL_RESIZE_FAILED', message: 'Terminal resize failed.'
        });
        const exit = once(ws, 'message');
        runtime.exit();
        expect(JSON.parse((await exit)[0].toString())).toEqual({ type: 'exit', code: 0 });
        ws.close();
        await once(ws, 'close');
    });
    it('revokes terminal output immediately at session expiry and logout', async () => {
        for (const reason of ['expiry', 'logout']) {
            const f = await fixture(), h = await f.signIn(), id = await f.create(h);
            const result = await f.call('POST', `/api/instances/${id}/login`, { target: 'provider' }, h);
            const ws = f.socket(result.body.loginId, h);
            await once(ws, 'open');
            const messages: unknown[] = [];
            ws.on('message', data => messages.push(JSON.parse(data.toString())));
            const closed = once(ws, 'close');
            if (reason === 'expiry') {
                f.expire();
                f.runtime.logins[0]!.output('must not reach expired session');
            }
            else
                await f.call('DELETE', '/api/session', undefined, h);
            await closed;
            expect(messages).toEqual([]);
            expect(f.runtime.logins[0]!.cancelled).toBe(true);
        }
    });
    it('keeps login locked after cancellation failure and releases it after timeout retry',async()=>{
        const f=await fixture(),h=await f.signIn(),id=await f.create(h);
        const result=await f.call('POST',`/api/instances/${id}/login`,{target:'provider'},h);
        const login=f.service.logins.get(result.body.loginId)!;
        f.runtime.logins[0]!.cancel=async()=>{throw new Error('fake stop failure');};
        await expect(f.service.cancelLogin(login)).rejects.toThrow('fake stop failure');
        expect((await f.call('POST',`/api/instances/${id}/actions`,{action:'start'},h)).status).toBe(409);
        login.expiresAt=0;
        f.runtime.logins[0]!.cancel=async()=>{f.runtime.logins[0]!.cancelled=true;};
        await f.service.sweep(()=>true);
        expect(f.runtime.logins[0]!.cancelled).toBe(true);
        expect((await f.call('POST',`/api/instances/${id}/actions`,{action:'start'},h)).body.instance.state).toBe('running');
    });
    it('returns safe errors and retries failed provisioning under the persisted identity', async () => {
        const f = await fixture(), h = await f.signIn();
        f.runtime.failCreate = true;
        const failed = await f.call('POST', '/api/instances', { name: 'Retry', engine: 'claude-code', proxyMode: 'none' }, h);
        expect(failed.status).toBe(500);
        expect(JSON.stringify(failed.body)).not.toContain('RAW_DOCKER_SECRET');
        const id = f.store.list()[0]!.id;
        expect((await f.call('POST', `/api/instances/${id}/actions`, { action: 'start' }, h)).body.instance.state).toBe('running');
        expect(f.store.list()).toHaveLength(1);
        expect((await f.call('POST', `/api/instances/${id}/login`, { target: 'provider' }, h)).body.error.code).toBe('STOP_REQUIRED');
        expect((await f.call('POST', `/api/instances/${id}/actions`, { action: 'shell', command: 'whoami' }, h)).status).toBe(400);
    });
    // Archive via the production action: requires stop, shows "archived" with the saved login summary,
    // never runs native commands on the removed container, and start restores it and clears the mark.
    it('archives a stopped instance, keeps its saved summary and restores it on start',async()=>{
        const f=await fixture(),h=await f.signIn(),id=await f.create(h);
        const act=(action:string)=>f.call('POST',`/api/instances/${id}/actions`,{action},h);
        await act('start');
        expect((await act('archive')).body.error.code).toBe('ARCHIVE_STOP_REQUIRED');
        await act('stop');await act('check');
        const archived=(await act('archive')).body.instance;
        expect(archived.state).toBe('archived');expect(archived.archivedAt).toBeDefined();expect(archived.authentication).toBeDefined();
        expect(f.runtime.archived).toEqual([id]);
        const checks=f.runtime.checks;
        expect((await act('check')).body.instance.state).toBe('archived');expect(f.runtime.checks).toBe(checks);
        expect((await act('hello')).body.error.code).toBe('INSTANCE_ARCHIVED');
        expect((await f.call('POST',`/api/instances/${id}/login`,{target:'provider'},h)).body.error.code).toBe('INSTANCE_ARCHIVED');
        expect((await f.call('GET',`/api/instances/${id}`,undefined,h)).body.instance.authentication).toBeDefined();
        expect((await act('start')).body.instance.state).toBe('running');
        await act('stop');
        expect((await f.call('GET',`/api/instances/${id}`,undefined,h)).body.instance.state).toBe('stopped');
    });
    it('preserves running state after a failed stop so the operator can retry',async()=>{
        const f=await fixture(),h=await f.signIn(),id=await f.create(h);
        await f.call('POST',`/api/instances/${id}/actions`,{action:'start'},h);
        f.runtime.failStop=true;
        const failed=await f.call('POST',`/api/instances/${id}/actions`,{action:'stop'},h);
        expect(failed.status).toBe(409);expect(failed.body.error.code).toBe('STOP_TIMEOUT');
        const view=(await f.call('GET',`/api/instances/${id}`,undefined,h)).body.instance;
        expect(view.state).toBe('running');expect(view.error).toBeDefined();
        expect((await f.call('POST',`/api/instances/${id}/actions`,{action:'stop'},h)).body.instance.state).toBe('stopped');
    });
    // Provider test / quota buttons: the POST action is the production entry. Guards that results
    // come back on the instance, the instance lock blocks concurrent start/stop, and the instance's
    // proxy reaches the in-container probe (no proxy bypass).
    it('runs provider hello and usage probes under the instance lock with its proxy', async () => {
        const f = await fixture(), h = await f.signIn(), id = await f.create(h);
        await f.call('PUT', '/api/settings', { proxyUrl: 'http://proxy.test:8080' }, h);
        await f.call('PATCH', `/api/instances/${id}`, { proxyMode: 'default' }, h);
        let release!: () => void; f.runtime.probeGate = new Promise(done => { release = done; });
        const hello = f.call('POST', `/api/instances/${id}/actions`, { action: 'hello' }, h);
        await vi.waitFor(() => expect(f.runtime.probes).toHaveLength(1));
        expect((await f.call('POST', `/api/instances/${id}/actions`, { action: 'start' }, h)).body.error.code).toBe('INSTANCE_BUSY');
        release();
        expect((await hello).body.instance).toMatchObject({ id, state: 'stopped', providerTest: { ok: true, reply: 'Hi there' } });
        expect((await f.call('POST', `/api/instances/${id}/actions`, { action: 'usage' }, h)).body.instance.providerUsage).toMatchObject({ state: 'ready', plan: 'pro' });
        expect(f.runtime.probes.map(probe => [probe.kind, probe.proxy?.url])).toEqual([['hello', 'http://proxy.test:8080'], ['usage', 'http://proxy.test:8080']]);
        f.runtime.states.delete(id);
        expect((await f.call('POST', `/api/instances/${id}/actions`, { action: 'usage' }, h)).body.error.code).toBe('INSTANCE_MISSING');
    });
    // Forced-egress networks through the production HTTP API. Guards: upstream credentials are
    // encrypted and never returned; instances on a network reach the runtime with that network
    // (and no proxy variables of their own); a network in use cannot be deleted; switching
    // networks requires a stopped instance.
    it('manages shared networks and runs instances through their gateway', async () => {
        const f = await fixture(), h = await f.signIn();
        const created = await f.call('POST', '/api/networks', { name: 'HK exit', proxyUrl: 'http://proxy.test:7890', proxyUsername: 'net-user', proxyPassword: 'invalid-network-secret', directDomains: 'cindy.app, *.cindy.com.cn' }, h);
        expect(created.status).toBe(201);
        const network = created.body.network;
        expect(network).toMatchObject({ name: 'HK exit', subnet: '172.30.0.0/24', gateway: '172.30.0.1', proxyUrl: 'http://proxy.test:7890', proxyAuthConfigured: true, directDomains: ['cindy.app', 'cindy.com.cn'], state: 'running', instances: [] });
        expect(JSON.stringify((await f.call('GET', '/api/networks', undefined, h)).body)).not.toContain('invalid-network-secret');
        expect(readFileSync(join(f.directory, 'manager.sqlite')).includes(Buffer.from('invalid-network-secret'))).toBe(false);
        expect((await f.call('POST', '/api/networks', { name: 'Bad', proxyUrl: 'http://proxy.test:7890', directDomains: 'not a domain' }, h)).status).toBe(400);
        expect((await f.call('POST', '/api/instances', { name: 'Nowhere', engine: 'codex', proxyMode: 'network', networkId: '00000000-0000-4000-8000-000000000000' }, h)).status).toBe(404);
        const a = (await f.call('POST', '/api/instances', { name: 'A', engine: 'claude-code', proxyMode: 'network', networkId: network.id }, h)).body.instance;
        const b = (await f.call('POST', '/api/instances', { name: 'B', engine: 'codex', proxyMode: 'network', networkId: network.id }, h)).body.instance;
        expect(a).toMatchObject({ proxyMode: 'network', networkId: network.id, networkName: 'HK exit' });
        await f.call('POST', `/api/instances/${a.id}/actions`, { action: 'start' }, h);
        expect(f.runtime.proxies.at(-1)).toBeNull();
        expect(f.runtime.targets.at(-1)?.network).toEqual({ id: network.id, subnet: '172.30.0.0/24', proxy: { url: 'http://proxy.test:7890', username: 'net-user', password: 'invalid-network-secret' }, directDomains: ['cindy.app', 'cindy.com.cn'] });
        expect((await f.call('GET', '/api/networks', undefined, h)).body.networks[0].instances.map((item: { name: string }) => item.name)).toEqual(['A', 'B']);
        expect((await f.call('DELETE', `/api/networks/${network.id}`, undefined, h)).body.error.code).toBe('NETWORK_IN_USE');
        expect((await f.call('PATCH', `/api/instances/${a.id}`, { proxyMode: 'none' }, h)).body.error.code).toBe('STOP_REQUIRED');
        // Editing the network keeps saved credentials when the address is unchanged.
        await f.call('PATCH', `/api/networks/${network.id}`, { name: 'HK exit 2', proxyUrl: 'http://proxy.test:7890', directDomains: 'cindy.app' }, h);
        expect(f.runtime.networks.get(network.id)).toMatchObject({ proxy: { password: 'invalid-network-secret' }, directDomains: ['cindy.app'] });
        await f.call('POST', `/api/instances/${a.id}/actions`, { action: 'stop' }, h);
        await f.call('PATCH', `/api/instances/${a.id}`, { proxyMode: 'none' }, h);
        await f.call('PATCH', `/api/instances/${b.id}`, { proxyMode: 'none' }, h);
        expect((await f.call('GET', `/api/instances/${a.id}`, undefined, h)).body.instance.networkId).toBeUndefined();
        expect((await f.call('DELETE', `/api/networks/${network.id}`, undefined, h)).body).toEqual({ deleted: true });
        expect(f.runtime.networks.size).toBe(0);
        expect((await f.call('GET', '/api/networks', undefined, h)).body.networks).toEqual([]);
    });
    // Host facts (fleet page IP/location): new endpoint. Minimal input: two reads then a
    // forced recheck. Observable: one direct (no proxy) egress probe until refreshed, and
    // the refresh is a CSRF-guarded write.
    it('reports host facts and probes direct egress once until a guarded recheck', async () => {
        const f = await fixture();
        const h = await f.signIn();
        expect((await f.call('GET', '/api/host')).status).toBe(401);
        const first = await f.call('GET', '/api/host', undefined, h);
        expect(first.status).toBe(200);
        expect(typeof first.body.hostname).toBe('string');
        expect(Array.isArray(first.body.addresses)).toBe(true);
        expect(first.body.memoryAvailableBytes).toBeGreaterThanOrEqual(0);
        expect(first.body.memoryAvailableBytes).toBeLessThanOrEqual(first.body.memoryBytes);
        expect(first.body).toMatchObject({ egress: null, egressChecking: true });
        await vi.waitFor(async () => expect((await f.call('GET', '/api/host', undefined, h)).body.egress)
            .toMatchObject({ ip: '203.0.113.7', country: 'Fixture', region: 'Region', city: 'City' }));
        expect(f.runtime.proxies).toEqual([null]);
        expect((await f.call('POST', '/api/host/egress', undefined, { Cookie: h.Cookie!, Origin: h.Origin! })).status).toBe(403);
        expect(f.runtime.proxies).toEqual([null]);
        expect((await f.call('POST', '/api/host/egress', undefined, h)).body.egressChecking).toBe(true);
        expect(f.runtime.proxies).toEqual([null, null]);
    });
    // Rule (saved login summaries): name, email, method and plan are kept encrypted, never the
    // organization; a login clears the summary but not the last known account, and background re-checks run one running instance at a time and drop a
    // result that raced a user operation. Minimal input: two instances, synthetic
    // identities with names/emails, fake clock values passed to refreshDueAccount.
    it('saves login identities, keeps the last known account and re-checks one running instance at a time', async () => {
        const f = await fixture();
        const h = await f.signIn();
        const a = await f.create(h), b = await f.create(h);
        f.runtime.accounts = {
            cindy: { displayName: 'Synthetic Owner', email: 'owner@example.test', loginMethod: 'cindy', plan: 'Pro', organization: 'Synthetic org' },
            provider: { displayName: 'provider@example.test', email: 'provider@example.test', loginMethod: 'chatgpt', plan: 'Plus' },
        };
        expect((await f.call('POST', `/api/instances/${a}/actions`, { action: 'check' }, h)).status).toBe(200);
        const listed = async (id: string) => (await f.call('GET', '/api/instances', undefined, h)).body.instances.find((item: any) => item.id === id);
        const saved = await listed(a);
        expect(saved.accounts).toEqual({ cindy: { displayName: 'Synthetic Owner', email: 'owner@example.test', loginMethod: 'cindy', plan: 'Pro' },
            provider: { displayName: 'provider@example.test', email: 'provider@example.test', loginMethod: 'chatgpt', plan: 'Plus' } });
        expect(saved.authentication).toEqual({ cindy: 'stored', provider: 'authenticated' });
        expect(typeof saved.accountsCheckedAt).toBe('string');
        expect(JSON.stringify(f.store.secret(`account-summary:${a}`))).not.toContain('Synthetic org');
        for (const key of ['account-summary', 'last-accounts']) expect(f.store.get(`${key}:${a}`)).not.toMatch(/example\.test|Synthetic/);
        expect((await f.call('POST', `/api/instances/${a}/login`, { target: 'provider' }, h)).status).toBe(201);
        expect((await listed(a)).accountsCheckedAt).toBeUndefined();
        expect((await listed(a)).lastAccounts.provider).toMatchObject({ email: 'provider@example.test', seenAt: saved.accountsCheckedAt });

        f.runtime.states.set(b, 'running');
        const now = Date.now(), checks = f.runtime.checks;
        expect(await f.service.refreshDueAccount(now)).toBeUndefined();
        const later = now + 31 * 60_000;
        expect(await f.service.refreshDueAccount(later)).toBe(b);
        expect(await f.service.refreshDueAccount(later)).toBeUndefined();
        expect(f.runtime.checks).toBe(checks + 1);
        const checkedAt = (await listed(b)).accountsCheckedAt;
        expect(checkedAt).toEqual(expect.any(String));

        let release!: () => void;
        f.runtime.checkGate = new Promise<void>(done => { release = done; });
        const pending = f.service.refreshDueAccount(later + 6 * 3_600_000);
        await vi.waitFor(() => expect(f.runtime.checks).toBe(checks + 2));
        expect((await f.call('POST', `/api/instances/${b}/actions`, { action: 'stop' }, h)).status).toBe(200);
        release();
        expect(await pending).toBeUndefined();
        expect((await listed(b)).accountsCheckedAt).toBe(checkedAt);
        // Expired provider login: the check reports no identity; the last known one must survive.
        // An API Key login then replaces it with the method only.
        f.runtime.checkGate = undefined;
        f.runtime.authentication = { cindy: 'stored', provider: 'missing' };
        f.runtime.accounts = { cindy: null, provider: null };
        const expired = (await f.call('POST', `/api/instances/${b}/actions`, { action: 'check' }, h)).body.instance;
        expect(expired).toMatchObject({ authentication: { provider: 'missing' }, accounts: { provider: null },
            lastAccounts: { cindy: { displayName: 'Synthetic Owner' }, provider: { email: 'provider@example.test', seenAt: checkedAt } } });
        f.runtime.accounts = { cindy: null, provider: { loginMethod: 'api-key', displayName: 'synthetic-masked-key', plan: 'key-plan' } };
        await f.call('POST', `/api/instances/${b}/actions`, { action: 'check' }, h);
        expect((await listed(b)).lastAccounts.provider).toEqual({ loginMethod: 'api-key', seenAt: expect.any(String) });
    });
    it('contains static paths and sets security headers', async () => {
        const f = await fixture(), html = await f.call('GET', '/');
        expect(html.status).toBe(200);
        expect(html.headers['content-security-policy']).toContain("frame-ancestors 'none'");
        symlinkSync('/etc/hostname', join(f.directory, 'escape'));
        expect((await f.call('GET', '/escape')).status).toBe(404);
        expect((await f.call('GET', '/..%2f..%2fetc%2fhostname')).status).toBe(404);
    });
    // 测试价值：覆盖 CINDY_MANAGER_SESSION_HOURS 解析与默认 30 天管理员会话 Cookie Max-Age。
    // 最小失败输入：空值/自定义小时/越界与非法字符串，以及默认构造的 Auth 登录响应头。
    it('defaults admin sessions to 30 days and validates CINDY_MANAGER_SESSION_HOURS', async () => {
        expect(parseSessionLifetimeMs(undefined)).toBe(DEFAULT_SESSION_LIFETIME_MS);
        expect(parseSessionLifetimeMs('  ')).toBe(DEFAULT_SESSION_LIFETIME_MS);
        expect(parseSessionLifetimeMs('1')).toBe(3_600_000);
        expect(parseSessionLifetimeMs('24')).toBe(86_400_000);
        expect(parseSessionLifetimeMs('8760')).toBe(365 * 24 * 3_600_000);
        for (const bad of ['0', '-1', '1.5', '8761', '24h', 'abc'])
            expect(() => parseSessionLifetimeMs(bad)).toThrow(/CINDY_MANAGER_SESSION_HOURS/);

        const directory = mkdtempSync(join(tmpdir(), 'cindy-manager-session-'));
        const store = new Store(directory), auth = new Auth(store), runtime = new FakeRuntime(), service = new ManagerService(store, runtime, 'test:local');
        auth.initialize('invalid-test-password');
        writeFileSync(join(directory, 'index.html'), '<html>fixture</html>');
        const app = createManagerServer({ service, auth, origin: 'http://manager.test', webDirectory: directory });
        await new Promise<void>(done => app.server.listen(0, '127.0.0.1', done));
        const address = app.server.address();
        if (!address || typeof address === 'string')
            throw new Error('Address missing');
        cleanups.push(async () => { await app.close(); store.close(); rmSync(directory, { recursive: true, force: true }); });
        const login = await new Promise<{ status: number; headers: Record<string, any> }>((resolve, reject) => {
            const payload = JSON.stringify({ password: 'invalid-test-password' });
            const req = request({
                hostname: '127.0.0.1',
                port: address.port,
                path: '/api/session',
                method: 'POST',
                headers: { Host: 'manager.test', Origin: 'http://manager.test', 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) },
            }, res => {
                res.resume();
                res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers }));
            });
            req.on('error', reject);
            req.end(payload);
        });
        expect(login.status).toBe(200);
        expect(String(login.headers['set-cookie'])).toContain(`Max-Age=${30 * 24 * 60 * 60}`);
    });
});
