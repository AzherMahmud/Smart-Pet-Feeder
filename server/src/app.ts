import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Db } from './db.ts';
import { configSchema, defaultConfig, defaultDoor } from './deviceConfig.ts';
import { Hub, type HubOptions } from './hub.ts';
import { COMMANDS } from './protocol.ts';
import { served, servedPerDay } from './served.ts';
import { hashPassword, newDeviceId, newDeviceKey, newToken, sha256, verifyPassword } from './secrets.ts';

const SESSION_DAYS = 60;

class HttpError extends Error {
  statusCode: number;
  constructor(statusCode: number, message: string) { super(message); this.statusCode = statusCode; }
}

const email = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address'));
const newPassword = z.string().min(8, 'Use at least 8 characters').max(200);
const deviceName = z.object({ name: z.string().trim().min(1, 'Enter a name').max(40, 'Use at most 40 characters') });

export interface AppOptions extends Partial<HubOptions> { trustProxy?: boolean; authLimit?: number }

export async function buildApp(db: Db, opts: AppOptions = {}) {
  const app = Fastify({ trustProxy: opts.trustProxy ?? false, bodyLimit: 64 * 1024 });
  const hub = new Hub(db, {
    sampleMs: opts.sampleMs ?? 15 * 60_000, offlineMs: opts.offlineMs ?? 120_000, silenceMs: opts.silenceMs ?? 20_000,
  });
  app.addHook('onClose', async () => hub.close());

  await app.register(cors, { origin: true, methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] });
  await app.register(rateLimit, { max: 300, timeWindow: '1 minute' });
  await app.register(websocket, { options: { maxPayload: 16 * 1024 } });

  app.setErrorHandler((err: any, _req, reply) => {
    if (err instanceof z.ZodError) return reply.code(400).send({ error: err.issues[0].message });
    const status = err.statusCode ?? 500;
    if (status >= 500) console.error(err);
    return reply.code(status).send({ error: status >= 500 ? 'Something went wrong on the server' : err.message });
  });

  // ---- Who is calling ----

  const sessionUser = async (token: string) => {
    const { rows } = await db.query(
      `SELECT u.id, u.email, u.password_hash FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = $1 AND s.expires_at > now()`, [sha256(token)]);
    return rows[0] as { id: string; email: string; password_hash: string } | undefined;
  };
  const bearer = (req: FastifyRequest) => req.headers.authorization?.replace(/^Bearer /, '') ?? '';
  const requireUser = async (req: FastifyRequest) => {
    const user = await sessionUser(bearer(req));
    if (!user) throw new HttpError(401, 'Please log in again');
    return user;
  };
  /** The only way a route gets a device, so nobody can reach a device they do not own. */
  const requireDevice = async (req: FastifyRequest) => {
    // One query for both checks, because the database can be far away.
    const { rows } = await db.query(
      `SELECT d.* FROM sessions s JOIN devices d ON d.user_id = s.user_id
       WHERE s.token_hash = $1 AND s.expires_at > now() AND d.id = $2`,
      [sha256(bearer(req)), (req.params as { id: string }).id]);
    if (rows[0]) return rows[0];
    await requireUser(req);
    throw new HttpError(404, 'Device not found');
  };
  const startSession = async (user: { id: string; email: string }) => {
    const token = newToken();
    await db.query(`INSERT INTO sessions VALUES ($1, $2, now() + make_interval(days => $3))`, [sha256(token), user.id, SESSION_DAYS]);
    return { token, user: { id: user.id, email: user.email } };
  };
  const view = async (d: any) => ({
    id: d.id, name: d.name, hasKey: !!d.key_hash, paired: !!d.hardware_id, hardwareId: d.hardware_id, firmware: d.firmware,
    config: { dailyLimitG: 0, door: defaultDoor, ...d.config }, configRev: d.config_rev, appliedRev: d.applied_rev, createdAt: d.created_at,
    online: hub.isOnline(d.id), lastSeen: hub.isOnline(d.id) ? new Date() : d.last_seen,
    live: hub.live(d.id) ?? d.last_telemetry, served: await served(db, d.id, d.config.tzOffsetMin),
  });

  // ---- Accounts ----

  const strict = { config: { rateLimit: { max: opts.authLimit ?? 10, timeWindow: '1 minute' } } };
  // Checked when the email is unknown, so response time does not reveal which emails exist.
  const dummyHash = await hashPassword(newToken());

  app.get('/health', async () => ({ ok: true }));

  app.post('/auth/signup', strict, async (req, reply) => {
    const body = z.object({ email, password: newPassword }).parse(req.body);
    const { rows } = await db.query(
      'INSERT INTO users (email, password_hash) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING id, email',
      [body.email, await hashPassword(body.password)]);
    if (!rows[0]) throw new HttpError(409, 'An account with this email already exists');
    return reply.code(201).send(await startSession(rows[0]));
  });

  app.post('/auth/login', strict, async (req) => {
    const body = z.object({ email, password: z.string().max(200) }).parse(req.body);
    const { rows: [user] } = await db.query('SELECT * FROM users WHERE email = $1', [body.email]);
    const ok = await verifyPassword(body.password, user?.password_hash ?? dummyHash);
    if (!user || !ok) throw new HttpError(401, 'Wrong email or password');
    return startSession(user);
  });

  app.post('/auth/logout', async (req) => {
    const hash = sha256(bearer(req));
    await db.query('DELETE FROM sessions WHERE token_hash = $1', [hash]);
    hub.dropSession(hash);
    return { ok: true };
  });

  /** Changing the password logs out every other phone. */
  app.post('/auth/password', strict, async (req) => {
    const user = await requireUser(req);
    const body = z.object({ current: z.string().max(200), next: newPassword }).parse(req.body);
    if (!await verifyPassword(body.current, user.password_hash)) throw new HttpError(403, 'Current password is wrong');
    await db.query('UPDATE users SET password_hash = $2 WHERE id = $1', [user.id, await hashPassword(body.next)]);
    const { rows } = await db.query('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2 RETURNING token_hash',
      [user.id, sha256(bearer(req))]);
    for (const r of rows) hub.dropSession(r.token_hash);
    return { ok: true };
  });

  app.get('/me', async (req) => {
    const { id, email } = await requireUser(req);
    return { id, email };
  });

  // ---- Devices ----

  app.get('/devices', async (req) => {
    const user = await requireUser(req);
    const { rows } = await db.query('SELECT * FROM devices WHERE user_id = $1 ORDER BY created_at', [user.id]);
    return Promise.all(rows.map(view));
  });

  app.post('/devices', async (req, reply) => {
    const user = await requireUser(req);
    const { name } = deviceName.parse(req.body);
    const id = newDeviceId();
    const key = newDeviceKey(id);
    const { rows } = await db.query(
      'INSERT INTO devices (id, user_id, name, key_hash, config) VALUES ($1,$2,$3,$4,$5) RETURNING *',
      [id, user.id, name, sha256(key), JSON.stringify(defaultConfig)]);
    return reply.code(201).send({ device: await view(rows[0]), key });
  });

  app.get('/devices/:id', async (req) => view(await requireDevice(req)));

  app.patch('/devices/:id', async (req) => {
    const d = await requireDevice(req);
    const { name } = deviceName.parse(req.body);
    const { rows } = await db.query('UPDATE devices SET name = $2 WHERE id = $1 RETURNING *', [d.id, name]);
    return view(rows[0]);
  });

  app.delete('/devices/:id', async (req) => {
    const d = await requireDevice(req);
    await db.query('DELETE FROM devices WHERE id = $1', [d.id]);
    hub.forget(d.id);
    return { ok: true };
  });

  /** A new key also unpairs the old board, which is how a broken ESP32 gets replaced. */
  app.post('/devices/:id/key', async (req) => {
    const d = await requireDevice(req);
    const key = newDeviceKey(d.id);
    await db.query('UPDATE devices SET key_hash = $2, hardware_id = NULL, applied_rev = 0 WHERE id = $1', [d.id, sha256(key)]);
    hub.dropDevice(d.id, 'Key replaced');
    return { key };
  });

  app.delete('/devices/:id/key', async (req) => {
    const d = await requireDevice(req);
    await db.query('UPDATE devices SET key_hash = NULL, hardware_id = NULL WHERE id = $1', [d.id]);
    hub.dropDevice(d.id, 'Key revoked');
    return { ok: true };
  });

  /** Send only the sections that changed, e.g. { "schedules": [...] }. */
  app.put('/devices/:id/config', async (req) => {
    const d = await requireDevice(req);
    const { tray, ...saved } = d.config; // feeders added before the tray sensor was removed still have this
    const config = configSchema.parse({ ...saved, ...(req.body as object) });
    // The revision check stops two phones from silently overwriting each other.
    const { rows } = await db.query(
      'UPDATE devices SET config = $2, config_rev = config_rev + 1 WHERE id = $1 AND config_rev = $3 RETURNING *',
      [d.id, JSON.stringify(config), d.config_rev]);
    if (!rows[0]) throw new HttpError(409, 'Settings were changed on another phone. Try again');
    hub.pushConfig(d.id, rows[0].config_rev, config);
    hub.notify(d.user_id, { t: 'config', id: d.id });
    return view(rows[0]);
  });

  app.post('/devices/:id/commands', async (req) => {
    const d = await requireDevice(req);
    const { name } = z.object({ name: z.enum(COMMANDS) }).parse(req.body);
    const result = await hub.command(d.id, name);
    if (!result.ok) throw new HttpError(409, result.msg);
    return result;
  });

  // ---- History ----

  const RANGES = { '24h': ['1 day', '15 minutes'], '7d': ['7 days', '2 hours'], '30d': ['30 days', '6 hours'] } as const;
  app.get('/devices/:id/readings', async (req) => {
    const d = await requireDevice(req);
    const { range } = z.object({ range: z.enum(['24h', '7d', '30d']).default('24h') }).parse(req.query);
    const [span, bucket] = RANGES[range];
    const { rows } = await db.query(
      `SELECT date_bin($3::interval, at, timestamptz '2020-01-01') AS at,
              avg(jar_g)::real AS "jarG", avg(water_pct)::real AS "waterPct", avg(temp_c)::real AS "tempC"
       FROM readings WHERE device_id = $1 AND at > now() - $2::interval GROUP BY 1 ORDER BY 1`, [d.id, span, bucket]);
    return rows;
  });

  app.get('/devices/:id/served', async (req) => {
    const d = await requireDevice(req);
    const { days } = z.object({ days: z.coerce.number().int().min(1).max(90).default(7) }).parse(req.query);
    return servedPerDay(db, d.id, d.config.tzOffsetMin, days);
  });

  app.get('/devices/:id/feeds', async (req) => {
    const d = await requireDevice(req);
    const { rows } = await db.query(
      `SELECT id, at, trigger, result, jar_before_g AS "beforeG", jar_after_g AS "afterG"
       FROM feed_events WHERE device_id = $1 ORDER BY at DESC LIMIT 50`, [d.id]);
    return rows;
  });

  app.get('/alerts', async (req) => {
    const user = await requireUser(req);
    const { rows } = await db.query(
      `SELECT a.id, a.device_id AS "deviceId", d.name AS "deviceName", a.kind, a.severity, a.message,
              a.created_at AS "createdAt", a.resolved_at AS "resolvedAt", a.read_at AS "readAt"
       FROM alerts a JOIN devices d ON d.id = a.device_id WHERE d.user_id = $1 ORDER BY a.created_at DESC LIMIT 100`, [user.id]);
    return rows;
  });

  app.post('/alerts/read', async (req) => {
    const user = await requireUser(req);
    await db.query(`UPDATE alerts SET read_at = now() WHERE read_at IS NULL AND device_id IN (SELECT id FROM devices WHERE user_id = $1)`, [user.id]);
    return { ok: true };
  });

  // ---- WebSockets ----

  app.get('/ws/device', { websocket: true }, (ws) => hub.acceptDevice(ws));

  app.get('/ws/app', { websocket: true }, (ws) => {
    const timer = setTimeout(() => ws.close(4000, 'No login'), 10_000);
    ws.on('close', () => clearTimeout(timer));
    ws.on('error', () => ws.terminate());
    // The token is sent as a message, not in the URL, so it never lands in access logs.
    ws.once('message', async (data) => {
      clearTimeout(timer);
      try {
        const token = String(JSON.parse(String(data)).token);
        const user = await sessionUser(token);
        if (!user) return ws.close(4001, 'Please log in again');
        hub.addApp(ws, user.id, sha256(token));
        ws.send(JSON.stringify({ t: 'ready' }));
      } catch { ws.close(1011, 'Login failed'); }
    });
  });

  return { app, hub };
}
