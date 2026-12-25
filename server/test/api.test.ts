import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { WebSocket } from 'ws';
import { buildApp } from '../src/app.ts';
import { migrate, type Db } from '../src/db.ts';
import { configSchema, defaultConfig } from '../src/deviceConfig.ts';

// Runs on an in-memory PostgreSQL. The real Neon database is never touched.
let base = '', pg: PGlite, server: Awaited<ReturnType<typeof buildApp>>;

before(async () => {
  pg = new PGlite();
  await migrate(pg as unknown as Db);
  server = await buildApp(pg as unknown as Db, { sampleMs: 0, offlineMs: 200, silenceMs: 60_000, authLimit: 1000 });
  base = await server.app.listen({ port: 0, host: '127.0.0.1' });
});
after(async () => { await server.app.close(); await pg.close(); });

async function api(method: string, path: string, token = '', body?: unknown) {
  const res = await fetch(base + path, {
    method, headers: { authorization: `Bearer ${token}`, ...(body !== undefined && { 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() as any };
}
let n = 0;
const signup = async () => (await api('POST', '/auth/signup', '', { email: `u${++n}@example.com`, password: 'correct horse' })).body.token as string;
const addDevice = async (token: string) => (await api('POST', '/devices', token, { name: 'Kitchen' })).body as { device: any; key: string };

/** A WebSocket that remembers messages, so a test can wait for one of a given type. */
async function socket(path: string, first: object) {
  const ws = new WebSocket(base.replace('http', 'ws') + path);
  const inbox: any[] = []; const waiting: (() => void)[] = [];
  const wake = () => waiting.splice(0).forEach((f) => f());
  let closed = false;
  ws.on('message', (d) => { inbox.push(JSON.parse(String(d))); wake(); });
  ws.on('close', () => { closed = true; wake(); });
  await new Promise((r) => ws.once('open', r));
  ws.send(JSON.stringify(first));
  return {
    ws, send: (m: object) => ws.send(JSON.stringify(m)),
    closed: async () => { while (!closed) await new Promise<void>((r) => waiting.push(r)); },
    async next(t: string) {
      const deadline = setTimeout(() => ws.terminate(), 5000);
      try {
        for (;;) {
          const i = inbox.findIndex((m) => m.t === t);
          if (i >= 0) return inbox.splice(i, 1)[0];
          assert.ok(!closed, `closed or timed out while waiting for "${t}"`);
          await new Promise<void>((r) => waiting.push(r));
        }
      } finally { clearTimeout(deadline); }
    },
  };
}
const device = (key: string, hw = 'AA:BB', rev = 0) => socket('/ws/device', { t: 'hello', key, hw, fw: '1.0', rev });
const phone = async (token: string) => { const s = await socket('/ws/app', { token }); await s.next('ready'); return s; };
const tele = (over = {}) => ({
  t: 'tele', jar: { mm: 100, g: 900, pct: 60, st: 'ok' },
  water: { raw: 1800, pct: 60, st: 'ok' }, temp: 26.5, gate: 'closed', jarFood: true, trayFood: false, tank: true, refill: 'off', cooling: true, clock: true,
  status: 'Ready', rssi: -60, ip: '10.0.0.2', ssid: 'home', up: 10, ...over,
});

test('accounts: signup, login, wrong password, duplicates, logout', async () => {
  const creds = { email: 'Owner@Example.com', password: 'correct horse' };
  assert.equal((await api('POST', '/auth/signup', '', creds)).status, 201);
  assert.equal((await api('POST', '/auth/signup', '', creds)).status, 409);
  assert.equal((await api('POST', '/auth/signup', '', { email: 'nope', password: 'correct horse' })).status, 400);
  assert.equal((await api('POST', '/auth/signup', '', { email: 'a@b.co', password: 'short' })).status, 400);
  assert.equal((await api('POST', '/auth/login', '', { ...creds, password: 'wrong' })).status, 401);
  assert.equal((await api('POST', '/auth/login', '', { email: 'ghost@b.co', password: 'wrong' })).status, 401);
  const { token } = (await api('POST', '/auth/login', '', { ...creds, email: 'owner@example.com' })).body;
  assert.equal((await api('GET', '/me', token)).body.email, 'owner@example.com');
  await api('POST', '/auth/logout', token);
  assert.equal((await api('GET', '/me', token)).status, 401);
});

test('changing the password logs out other phones only', async () => {
  const email = 'pw@example.com', password = 'correct horse';
  const a = (await api('POST', '/auth/signup', '', { email, password })).body.token;
  const b = (await api('POST', '/auth/login', '', { email, password })).body.token;
  assert.equal((await api('POST', '/auth/password', a, { current: 'bad', next: 'new password' })).status, 403);
  assert.equal((await api('POST', '/auth/password', a, { current: password, next: 'new password' })).status, 200);
  assert.equal((await api('GET', '/me', a)).status, 200);
  assert.equal((await api('GET', '/me', b)).status, 401);
  assert.equal((await api('POST', '/auth/login', '', { email, password: 'new password' })).status, 200);
});

test('the database holds no plaintext password, key or session token', async () => {
  const token = await signup();
  const { key } = await addDevice(token);
  const dump = JSON.stringify(await Promise.all(['users', 'sessions', 'devices'].map((t) => pg.query(`SELECT * FROM ${t}`))));
  for (const secret of ['correct horse', key, key.slice(12), token]) assert.ok(!dump.includes(secret));
});

test('one user cannot see or change another user\'s device', async () => {
  const [alice, bob] = [await signup(), await signup()];
  const { device: d } = await addDevice(alice);
  assert.deepEqual((await api('GET', '/devices', bob)).body, []);
  for (const [method, path, body] of [
    ['GET', ''], ['PATCH', '', { name: 'x' }], ['DELETE', ''], ['POST', '/key'], ['DELETE', '/key'],
    ['PUT', '/config', { intervalMin: 5 }], ['POST', '/commands', { name: 'feed' }], ['GET', '/readings'], ['GET', '/feeds'], ['GET', '/served'],
  ] as const) assert.equal((await api(method, `/devices/${d.id}${path}`, bob, body)).status, 404, `${method} ${path}`);
  assert.equal((await api('GET', `/devices/${d.id}`)).status, 401);
});

test('one device\'s key gives no access to another device', async () => {
  const token = await signup();
  const [one, two] = [await addDevice(token), await addDevice(token)];
  const mixed = `PF-${two.device.id}-${one.key.slice(12)}`; // device two's ID with device one's secret
  assert.equal((await (await device(mixed)).next('denied')).error, 'Invalid key');
  await (await device(one.key)).next('welcome');
  assert.equal((await api('GET', `/devices/${one.device.id}`, token)).body.online, true);
  assert.equal((await api('GET', `/devices/${two.device.id}`, token)).body.online, false);
});

test('bad keys are refused, and a key works on one board only', async () => {
  const token = await signup();
  const { key } = await addDevice(token);
  for (const bad of ['', 'PF-AAAAAAAA-' + 'A'.repeat(32), "' OR 1=1 --"]) await (await device(bad)).next('denied');
  await (await device(key, 'board-1')).next('welcome');
  assert.equal((await (await device(key, 'board-2')).next('denied')).error, 'Key used by another ESP32');
});

test('replacing or revoking a key disconnects the device at once', async () => {
  const token = await signup();
  const { device: d, key } = await addDevice(token);
  const link = await device(key); await link.next('welcome');
  const { key: fresh } = (await api('POST', `/devices/${d.id}/key`, token)).body;
  await link.next('denied'); await link.closed();
  await (await device(key)).next('denied');
  const replaced = await device(fresh, 'new-board'); await replaced.next('welcome');
  await api('DELETE', `/devices/${d.id}/key`, token);
  await replaced.next('denied');
  await (await device(fresh, 'new-board')).next('denied');
});

test('live data reaches the owner only', async () => {
  const [alice, bob] = [await signup(), await signup()];
  const { device: d, key } = await addDevice(alice);
  const [a, b] = [await phone(alice), await phone(bob)];
  const link = await device(key); await link.next('welcome');
  link.send(tele());
  const m = await a.next('live');
  assert.equal(m.id, d.id); assert.equal(m.live.jar.g, 900);
  const got: unknown[] = []; b.ws.on('message', (x) => got.push(x));
  link.send(tele()); await a.next('live');
  assert.equal(got.length, 0);
  const { body } = await api('GET', `/devices/${d.id}/readings?range=24h`, alice);
  assert.equal(body.length, 1); assert.equal(body[0].jarG, 900);
});

test('the default settings pass their own validation, and new feeders get the jar calibration', async () => {
  assert.deepEqual(configSchema.parse(defaultConfig), defaultConfig);
  const { device: d } = await addDevice(await signup());
  assert.deepEqual(d.config.jar.points.find((p: any) => p.g === 400), { mm: 84, g: 400 });
});

test('settings are validated, sent to the device and acknowledged', async () => {
  const token = await signup();
  const { device: d, key } = await addDevice(token);
  const app = await phone(token);
  const link = await device(key);
  assert.equal((await link.next('welcome')).rev, 1);
  const put = (body: object) => api('PUT', `/devices/${d.id}/config`, token, body);
  const points = [{ mm: 200, g: 0 }, { mm: 120, g: 500 }, { mm: 60, g: 1000 }];
  assert.equal((await put({ jar: { points, lowPct: 20, emptyPct: 5 } })).status, 200);
  const cfg = await link.next('cfg');
  assert.equal(cfg.rev, 2); assert.deepEqual(cfg.cfg.jar.points, points);
  link.send({ t: 'cfgAck', rev: 2 });
  while ((await app.next('applied')).rev !== 2);
  assert.equal((await api('GET', `/devices/${d.id}`, token)).body.appliedRev, 2);

  for (const bad of [
    { jar: { points: [points[0]], lowPct: 20, emptyPct: 5 } },
    { jar: { points: [{ mm: 100, g: 0 }, { mm: 150, g: 500 }], lowPct: 20, emptyPct: 5 } },
    { jar: { points: [], lowPct: 5, emptyPct: 20 } },
    { schedules: [{ enabled: true, hour: 24, minute: 0 }] },
    { water: { ...d.config.water, points: [400, 300, 500, 600, 700] } },
    { targetTempC: 'hot' }, { unknown: 1 },
  ]) assert.equal((await put(bad)).status, 400, JSON.stringify(bad));
  // A board that already has the current settings is not sent them again.
  assert.equal((await (await device(key, 'AA:BB', 2)).next('welcome')).cfg, undefined);
});

test('commands wait for the device\'s own answer', async () => {
  const token = await signup();
  const { device: d, key } = await addDevice(token);
  const run = (name: string) => api('POST', `/devices/${d.id}/commands`, token, { name });
  assert.equal((await run('feed')).body.error, 'The feeder is offline');
  const link = await device(key); await link.next('welcome');
  let pending = run('feed');
  link.send({ t: 'cmdAck', id: (await link.next('cmd')).id, ok: true, msg: 'OK' });
  assert.equal((await pending).status, 200);
  pending = run('feed');
  link.send({ t: 'cmdAck', id: (await link.next('cmd')).id, ok: false, msg: 'Jar empty' });
  assert.equal((await pending).body.error, 'Jar empty');
  assert.equal((await run('explode')).status, 400);
});

test('commands over the live connection reach only the owner\'s feeder', async () => {
  const token = await signup();
  const { device: d, key } = await addDevice(token);
  const app = await phone(token), stranger = await phone(await signup());
  const ask = (from: typeof app, rid: string, name = 'door_open') => from.send({ t: 'cmd', rid, id: d.id, name });
  ask(app, '1');
  assert.deepEqual(await app.next('cmdResult'), { t: 'cmdResult', rid: '1', ok: false, msg: 'The feeder is offline' });
  const link = await device(key); await link.next('welcome');
  ask(stranger, '2');
  assert.equal((await stranger.next('cmdResult')).ok, false);
  ask(app, '3', 'explode'); // ignored
  ask(app, '4');
  const cmd = await link.next('cmd'); // the first one to arrive, so nothing came from the stranger
  assert.equal(cmd.name, 'door_open');
  link.send({ t: 'cmdAck', id: cmd.id, ok: true, msg: 'OK' });
  assert.deepEqual(await app.next('cmdResult'), { t: 'cmdResult', rid: '4', ok: true, msg: 'OK' });
});

test('the cage door is reported, optional for old firmware, and has its own angles', async () => {
  const token = await signup();
  const { device: d, key } = await addDevice(token);
  const app = await phone(token), link = await device(key); await link.next('welcome');
  link.send(tele());
  assert.equal('door' in (await app.next('live')).live, false);
  for (const door of [null, 'open', 'closed']) {
    link.send(tele({ door }));
    assert.equal((await app.next('live')).live.door, door);
  }
  const put = (door: object) => api('PUT', `/devices/${d.id}/config`, token, { door });
  assert.equal((await put({ closedDeg: 50, openDeg: 50 })).status, 400);
  assert.equal((await put({ closedDeg: 10, openDeg: 200 })).status, 400);
  assert.equal((await put({ closedDeg: 10, openDeg: 120 })).status, 200);
  assert.deepEqual((await link.next('cfg')).cfg.door, { closedDeg: 10, openDeg: 120 });
  await pg.query("UPDATE devices SET config = config - 'door' WHERE id = $1", [d.id]); // saved before the door existed
  assert.deepEqual((await api('GET', `/devices/${d.id}`, token)).body.config.door, { closedDeg: 0, openDeg: 90 });
  assert.equal((await api('PUT', `/devices/${d.id}/config`, token, { targetTempC: 20 })).status, 200);
});

test('feeds are stored once, and a failed one raises an alert', async () => {
  const token = await signup();
  const { device: d, key } = await addDevice(token);
  const link = await device(key); await link.next('welcome');
  const feed = { t: 'feed', id: 'e1', at: 1_766_000_000, trigger: 'A', result: 'jar_empty', before: 10, after: 10 };
  link.send(feed); await link.next('ack');
  link.send(feed); await link.next('ack');
  assert.equal((await api('GET', `/devices/${d.id}/feeds`, token)).body.length, 1);
  assert.deepEqual((await api('GET', '/alerts', token)).body.map((a: any) => a.kind), ['feed_failed']);
});

test('food served is worked out from the drop in the jar', async () => {
  const token = await signup();
  const { device: d, key } = await addDevice(token);
  assert.deepEqual([d.served.todayG, d.served.totalG, d.served.lastG], [0, 0, null]);
  const app = await phone(token);
  const link = await device(key); await link.next('welcome');
  const now = Math.floor(Date.now() / 1000), DAY = 86_400;
  const feed = async (id: string, at: number, before: number | null, after: number | null, over = {}) => {
    link.send({ t: 'feed', id, at, trigger: 'manual', result: 'done', before, after, ...over });
    return (await app.next('feed')).served;
  };
  let s = await feed('old', now - 3 * DAY, 700, 650);
  assert.deepEqual([s.todayG, s.totalG], [0, 50]);
  s = await feed('a', now - 2, 650, 610);
  assert.deepEqual([s.todayG, s.totalG, s.lastG], [40, 90, 40]);
  s = await feed('b', now - 1, 610, 585, { trigger: 'gate' }); // opened by hand
  assert.deepEqual([s.todayG, s.totalG, s.lastG], [65, 115, 25]);
  s = await feed('c', now, 585, 740); // the jar was refilled during the feed
  assert.deepEqual([s.todayG, s.totalG, s.lastG], [65, 115, 0]);
  s = await feed('d', now + 1, null, null, { result: 'done_unchecked' });
  assert.deepEqual([s.todayG, s.totalG, s.lastG], [65, 115, null]);
  assert.equal((await api('GET', `/devices/${d.id}`, token)).body.served.totalG, 115);
  const days = async (n: number) => (await api('GET', `/devices/${d.id}/served?days=${n}`, token)).body.map((x: any) => [x.g, x.feeds]);
  assert.deepEqual(await days(1), [[65, 4]]);
  assert.deepEqual(await days(7), [[65, 4], [50, 1]]);
});

test('a stuck feed raises an alert that the next good feed closes', async () => {
  const token = await signup();
  const { device: d, key } = await addDevice(token);
  const app = await phone(token);
  const link = await device(key); await link.next('welcome');
  const feed = (id: string, over: object) => link.send({ t: 'feed', id, at: Math.floor(Date.now() / 1000), trigger: 'A', result: 'done', before: 400, after: 350, ...over });
  feed('s1', { result: 'stuck', after: 399 });
  assert.equal((await app.next('alert')).kind, 'feed_stuck');
  feed('s2', { result: 'limit', after: 400 }); feed('s3', { trigger: 'gate' }); // neither shows that feeding works
  await link.next('ack'); await link.next('ack'); await link.next('ack');
  assert.equal((await api('GET', '/alerts', token)).body[0].resolvedAt, null);
  feed('s4', {});
  assert.equal((await app.next('alertResolved')).kind, 'feed_stuck');
  assert.equal((await api('GET', `/devices/${d.id}/feeds`, token)).body.length, 4);
});

test('the daily limit is off by default, saved, sent and validated', async () => {
  const token = await signup();
  const { device: d, key } = await addDevice(token);
  assert.equal(d.config.dailyLimitG, 0);
  await pg.query("UPDATE devices SET config = config - 'dailyLimitG' WHERE id = $1", [d.id]); // a feeder added earlier
  assert.equal((await api('GET', `/devices/${d.id}`, token)).body.config.dailyLimitG, 0);
  const link = await device(key); await link.next('welcome');
  const put = (dailyLimitG: unknown) => api('PUT', `/devices/${d.id}/config`, token, { dailyLimitG });
  assert.equal((await put(200)).status, 200);
  assert.equal((await link.next('cfg')).cfg.dailyLimitG, 200);
  for (const bad of [-1, 6000, 1.5, 'x']) assert.equal((await put(bad)).status, 400);
});

test('the on/off jar sensor alone raises the empty alert', async () => {
  const token = await signup();
  const { key } = await addDevice(token);
  const app = await phone(token);
  const link = await device(key); await link.next('welcome');
  for (let i = 0; i < 3; i++) link.send(tele({ jarFood: false }));
  assert.equal((await app.next('alert')).kind, 'jar_empty');
});

test('a feeder saved with the old tray settings can still be changed', async () => {
  const token = await signup();
  const { device: d } = await addDevice(token);
  await pg.query(`UPDATE devices SET config = config || '{"tray":{"points":[],"lowPct":25,"emptyPct":10},"water":{"points":[400,1400,1950,2020,2175],"lowPct":25,"refillEnabled":true}}' WHERE id = $1`, [d.id]);
  const res = await api('PUT', `/devices/${d.id}/config`, token, { intervalMin: 60 });
  assert.equal(res.status, 200); assert.equal(res.body.config.tray, undefined);
  assert.equal(res.body.config.water.refillEnabled, undefined);
});

test('alerts open after repeated readings, resolve, and cover offline', async () => {
  const token = await signup();
  const { key } = await addDevice(token);
  const app = await phone(token);
  const link = await device(key); await link.next('welcome');
  const low = tele({ jar: { mm: 1, g: 150, pct: 10, st: 'ok' } });
  link.send(low); link.send(tele()); link.send(low); link.send(low); // not three in a row
  for (let i = 0; i < 4; i++) await app.next('live');
  assert.equal((await api('GET', '/alerts', token)).body.length, 0);
  link.send(low); assert.equal((await app.next('alert')).kind, 'jar_low');
  // A missing reading must not count as "fixed".
  for (let i = 0; i < 4; i++) link.send(tele({ jar: { mm: null, g: null, pct: null, st: 'uncal' } }));
  for (let i = 0; i < 5; i++) await app.next('live');
  assert.equal((await api('GET', '/alerts', token)).body[0].resolvedAt, null);
  for (let i = 0; i < 3; i++) link.send(tele());
  assert.equal((await app.next('alertResolved')).kind, 'jar_low');
  link.ws.close();
  assert.equal((await app.next('alert')).kind, 'offline');
  await (await device(key)).next('welcome');
  assert.equal((await app.next('alertResolved')).kind, 'offline');
});

test('malformed device messages are ignored without dropping the connection', async () => {
  const token = await signup();
  const { key } = await addDevice(token);
  const app = await phone(token);
  const link = await device(key); await link.next('welcome');
  link.ws.send('not json'); link.send({ t: 'tele', jar: 'x' }); link.send({ t: 'zzz' });
  link.send(tele());
  assert.equal((await app.next('live')).live.temp, 26.5);
});
