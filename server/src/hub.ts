import { randomUUID } from 'node:crypto';
import type { WebSocket } from 'ws';
import { alertConditions, type AlertDef } from './alerts.ts';
import type { Db } from './db.ts';
import { appCommand, deviceMessage, helloSchema, type FeedMessage, type Telemetry } from './protocol.ts';
import { served } from './served.ts';
import { parseDeviceId, sameHash, sha256 } from './secrets.ts';

const HELLO_TIMEOUT = 10_000;
const COMMAND_TIMEOUT = 6_000;
const MAX_PENDING = 5; // commands waiting for one feeder
/** Readings in a row needed to raise or clear an alert, so one noisy reading does neither. */
const ALERT_STREAK = 3;

interface DeviceLink {
  id: string;
  userId: string;
  ws: WebSocket;
  live: Telemetry | null;
  lastMessage: number;
  lastSample: number;
  openAlerts: Set<string>;
  streaks: Map<string, number>;
  pending: Map<string, (r: CommandResult) => void>;
}
interface AppLink { userId: string; tokenHash: string; ws: WebSocket }
export interface CommandResult { ok: boolean; msg: string }

export interface HubOptions { sampleMs: number; offlineMs: number; silenceMs: number }

/** Keeps every open ESP32 and app connection, and passes data between them. */
export class Hub {
  private devices = new Map<string, DeviceLink>();
  private apps = new Set<AppLink>();
  private offlineTimers = new Map<string, NodeJS.Timeout>();
  private sweep: NodeJS.Timeout;
  private db: Db;
  private opts: HubOptions;

  constructor(db: Db, opts: HubOptions) {
    this.db = db;
    this.opts = opts;
    this.sweep = setInterval(() => {
      const oldest = Date.now() - opts.silenceMs;
      for (const d of this.devices.values()) if (d.lastMessage < oldest) d.ws.terminate();
    }, Math.min(5_000, opts.silenceMs));
  }

  /** Devices that were online before a server restart and never came back must still raise an alert. */
  async start() {
    const { rows } = await this.db.query('SELECT id, user_id FROM devices WHERE last_seen IS NOT NULL AND key_hash IS NOT NULL');
    for (const r of rows) if (!this.devices.has(r.id)) this.watchOffline(r.id, r.user_id);
  }

  close() {
    clearInterval(this.sweep);
    for (const t of this.offlineTimers.values()) clearTimeout(t);
    for (const d of this.devices.values()) d.ws.terminate();
    for (const a of this.apps) a.ws.terminate();
  }

  isOnline = (id: string) => this.devices.has(id);
  live = (id: string) => this.devices.get(id)?.live ?? null;

  // ---- App side ----

  addApp(ws: WebSocket, userId: string, tokenHash: string) {
    const link = { userId, tokenHash, ws };
    this.apps.add(link);
    ws.on('close', () => this.apps.delete(link));
    ws.on('message', (data) => { void this.onAppMessage(link, String(data)); });
  }

  /** The connection is already logged in and the owner is in memory, so commands skip the database. */
  private async onAppMessage(app: AppLink, text: string) {
    let json: unknown;
    try { json = JSON.parse(text); } catch { return; }
    const m = appCommand.safeParse(json);
    if (!m.success) return;
    const { rid, id, name } = m.data;
    const result = this.devices.get(id)?.userId === app.userId
      ? await this.command(id, name) : { ok: false, msg: 'The feeder is offline' };
    if (app.ws.readyState === 1) app.ws.send(JSON.stringify({ t: 'cmdResult', rid, ...result }));
  }

  dropSession(tokenHash: string) {
    for (const a of this.apps) if (a.tokenHash === tokenHash) a.ws.close(4001, 'Logged out');
  }

  notify(userId: string, message: object) {
    const text = JSON.stringify(message);
    for (const a of this.apps) if (a.userId === userId && a.ws.readyState === 1) a.ws.send(text);
  }

  // ---- Device side ----

  /** Every device connection starts here. Nothing is accepted until the key is checked. */
  acceptDevice(ws: WebSocket) {
    let link: DeviceLink | null = null;
    // Messages are handled strictly in order, even though the handlers are async.
    let queue: Promise<void> = Promise.resolve();
    const timer = setTimeout(() => ws.close(4000, 'No hello'), HELLO_TIMEOUT);

    ws.on('error', () => ws.terminate());
    ws.on('message', (data) => {
      let json: any;
      try { json = JSON.parse(String(data)); } catch { return; }
      // Someone is waiting for this answer, so it does not queue behind database work.
      if (link && json?.t === 'cmdAck') return void this.onDeviceMessage(link, json);
      queue = queue.then(async () => {
        if (ws.readyState !== 1) return;
        if (link) return this.onDeviceMessage(link, json);
        clearTimeout(timer);
        link = await this.authenticate(ws, json);
      }).catch((e) => {
        console.error('Device message failed:', e.message);
        ws.close(1011, 'Server error');
      });
    });
    ws.on('close', () => {
      clearTimeout(timer);
      void queue.then(() => { if (link) this.onDeviceClosed(link); });
    });
  }

  private async authenticate(ws: WebSocket, json: unknown): Promise<DeviceLink | null> {
    const refuse = (error: string) => {
      ws.send(JSON.stringify({ t: 'denied', error }));
      ws.close(4003, error);
      return null;
    };
    const hello = helloSchema.safeParse(json);
    const id = hello.success ? parseDeviceId(hello.data.key) : null;
    if (!hello.success || !id) return refuse('Invalid key');

    const { rows: [row] } = await this.db.query('SELECT * FROM devices WHERE id = $1', [id]);
    if (!row?.key_hash || !sameHash(row.key_hash, sha256(hello.data.key))) return refuse('Invalid key');

    // The first chip to use a key owns it. The WHERE clause makes that safe if two race.
    const claimed = await this.db.query(
      `UPDATE devices SET hardware_id = $2, firmware = $3, last_seen = now()
       WHERE id = $1 AND key_hash = $4 AND (hardware_id IS NULL OR hardware_id = $2) RETURNING id`,
      [id, hello.data.hw, hello.data.fw, row.key_hash]);
    if (!claimed.rows.length) return refuse('Key used by another ESP32');

    const open = await this.db.query('SELECT kind FROM alerts WHERE device_id = $1 AND resolved_at IS NULL', [id]);
    if (ws.readyState !== 1) return null;

    this.devices.get(id)?.ws.terminate(); // the same board reconnecting
    clearTimeout(this.offlineTimers.get(id));
    this.offlineTimers.delete(id);
    const link: DeviceLink = {
      id, userId: row.user_id, ws, live: null, lastMessage: Date.now(), lastSample: 0,
      openAlerts: new Set(open.rows.map((r) => r.kind)), streaks: new Map(), pending: new Map(),
    };
    this.devices.set(id, link);
    ws.send(JSON.stringify({
      t: 'welcome', time: Math.floor(Date.now() / 1000), name: row.name,
      ...(hello.data.rev !== row.config_rev && { rev: row.config_rev, cfg: row.config }),
    }));
    if (hello.data.rev === row.config_rev) await this.markApplied(link, row.config_rev);
    if (link.openAlerts.has('offline')) await this.resolveAlert(link, 'offline');
    this.notify(link.userId, { t: 'online', id, online: true });
    return link;
  }

  private onDeviceClosed(link: DeviceLink) {
    for (const done of link.pending.values()) done({ ok: false, msg: 'The feeder disconnected' });
    if (this.devices.get(link.id) !== link) return; // already replaced by a newer connection
    this.devices.delete(link.id);
    this.db.query('UPDATE devices SET last_seen = $2, last_telemetry = COALESCE($3, last_telemetry) WHERE id = $1',
      [link.id, new Date(link.lastMessage), link.live && JSON.stringify(link.live)]).catch((e) => console.error(e.message));
    this.notify(link.userId, { t: 'online', id: link.id, online: false, lastSeen: new Date(link.lastMessage) });
    this.watchOffline(link.id, link.userId);
  }

  private watchOffline(id: string, userId: string) {
    clearTimeout(this.offlineTimers.get(id));
    this.offlineTimers.set(id, setTimeout(() => {
      this.offlineTimers.delete(id);
      if (this.devices.has(id)) return;
      this.raiseAlert(id, userId, { kind: 'offline', severity: 'critical', message: 'Feeder is offline' })
        .catch((e) => console.error(e.message));
    }, this.opts.offlineMs));
  }

  private async onDeviceMessage(link: DeviceLink, json: unknown) {
    link.lastMessage = Date.now();
    const parsed = deviceMessage.safeParse(json);
    if (!parsed.success) return console.warn(`Ignored a malformed message from ${link.id}`);
    const m = parsed.data;
    if (m.t === 'tele') {
      const { t, ...live } = m;
      link.live = live;
      this.notify(link.userId, { t: 'live', id: link.id, live });
      await this.checkAlerts(link, live);
      await this.sample(link, live);
    } else if (m.t === 'feed') {
      await this.saveFeed(link, m);
    } else if (m.t === 'cfgAck') {
      await this.markApplied(link, m.rev);
    } else {
      link.pending.get(m.id)?.({ ok: m.ok, msg: m.msg });
    }
  }

  private async markApplied(link: DeviceLink, rev: number) {
    await this.db.query('UPDATE devices SET applied_rev = $2 WHERE id = $1', [link.id, rev]);
    this.notify(link.userId, { t: 'applied', id: link.id, rev });
  }

  private async sample(link: DeviceLink, l: Telemetry) {
    if (Date.now() - link.lastSample < this.opts.sampleMs) return;
    link.lastSample = Date.now();
    await this.db.query(
      `INSERT INTO readings (device_id, jar_g, jar_pct, water_pct, temp_c) VALUES ($1,$2,$3,$4,$5)`,
      [link.id, l.jar.g, l.jar.pct, l.water.pct, l.temp]);
    await this.db.query('UPDATE devices SET last_seen = now(), last_telemetry = $2 WHERE id = $1', [link.id, JSON.stringify(l)]);
  }

  private async saveFeed(link: DeviceLink, m: FeedMessage) {
    const { rows } = await this.db.query(
      `INSERT INTO feed_events (device_id, id, at, trigger, result, jar_before_g, jar_after_g)
       VALUES ($1,$2,to_timestamp($3),$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING id, at`,
      [link.id, m.id, m.at, m.trigger, m.result, m.before, m.after]);
    link.ws.send(JSON.stringify({ t: 'ack', id: m.id }));
    if (!rows.length) return;
    const { tzOffsetMin } = await this.thresholds(link.id);
    this.notify(link.userId, { t: 'feed', id: link.id, served: await served(this.db, link.id, tzOffsetMin) });
    if (m.result === 'stuck') {
      link.openAlerts.add('feed_stuck');
      await this.raiseAlert(link.id, link.userId,
        { kind: 'feed_stuck', severity: 'critical', message: 'No food came out at the last feed. It may be stuck' });
    } else if (m.result === 'done' && m.trigger !== 'gate' && link.openAlerts.has('feed_stuck')) {
      await this.resolveAlert(link, 'feed_stuck'); // food is moving again
    }
    if (m.result === 'jar_empty') {
      await this.raiseAlert(link.id, link.userId,
        { kind: 'feed_failed', severity: 'critical', message: 'Feeding failed: the food jar is empty' }, true);
    }
  }

  // ---- Alerts ----

  private async checkAlerts(link: DeviceLink, live: Telemetry) {
    for (const [kind, alert] of alertConditions(live, await this.thresholds(link.id))) {
      if (alert === undefined) { link.streaks.delete(kind); continue; } // unknown: keep the current state
      const isOpen = link.openAlerts.has(kind);
      if (!!alert === isOpen) { link.streaks.delete(kind); continue; }
      const streak = (link.streaks.get(kind) ?? 0) + 1;
      link.streaks.set(kind, streak);
      if (streak < ALERT_STREAK) continue;
      link.streaks.delete(kind);
      if (alert) {
        link.openAlerts.add(kind);
        await this.raiseAlert(link.id, link.userId, alert);
      } else await this.resolveAlert(link, kind);
    }
  }

  private thresholdCache = new Map<string, any>();
  configChanged(id: string) { this.thresholdCache.delete(id); }
  private async thresholds(id: string) {
    let c = this.thresholdCache.get(id);
    if (!c) {
      const { rows } = await this.db.query('SELECT config FROM devices WHERE id = $1', [id]);
      this.thresholdCache.set(id, c = rows[0].config);
    }
    return c;
  }

  /** `once` is for things that happened, as opposed to conditions that stay true for a while. */
  private async raiseAlert(id: string, userId: string, a: AlertDef, once = false) {
    const { rows } = await this.db.query(
      `INSERT INTO alerts (device_id, kind, severity, message, resolved_at)
       SELECT $1,$2,$3,$4, CASE WHEN $5::boolean THEN now() END WHERE EXISTS (SELECT 1 FROM devices WHERE id = $1)
       ON CONFLICT DO NOTHING RETURNING id`,
      [id, a.kind, a.severity, a.message, once]);
    if (rows.length) this.notify(userId, { t: 'alert', id, ...a });
  }

  private async resolveAlert(link: DeviceLink, kind: string) {
    link.openAlerts.delete(kind);
    await this.db.query('UPDATE alerts SET resolved_at = now() WHERE device_id = $1 AND kind = $2 AND resolved_at IS NULL', [link.id, kind]);
    this.notify(link.userId, { t: 'alertResolved', id: link.id, kind });
  }

  // ---- Used by the API ----

  pushConfig(id: string, rev: number, cfg: unknown) {
    this.configChanged(id);
    this.devices.get(id)?.ws.send(JSON.stringify({ t: 'cfg', rev, cfg }));
  }

  command(id: string, name: string): Promise<CommandResult> {
    const link = this.devices.get(id);
    if (!link) return Promise.resolve({ ok: false, msg: 'The feeder is offline' });
    if (link.pending.size >= MAX_PENDING) return Promise.resolve({ ok: false, msg: 'The feeder is busy. Try again in a few seconds' });
    const cmdId = randomUUID();
    return new Promise((resolve) => {
      const done = (r: CommandResult) => { clearTimeout(timer); link.pending.delete(cmdId); resolve(r); };
      const timer = setTimeout(() => done({ ok: false, msg: 'The feeder did not answer' }), COMMAND_TIMEOUT);
      link.pending.set(cmdId, done);
      link.ws.send(JSON.stringify({ t: 'cmd', id: cmdId, name }));
    });
  }

  /** Called when a key is replaced or revoked, or the device is removed. */
  dropDevice(id: string, reason: string) {
    const link = this.devices.get(id);
    if (!link) return;
    link.ws.send(JSON.stringify({ t: 'denied', error: reason }));
    link.ws.close(4003, reason);
  }

  forget(id: string) {
    this.dropDevice(id, 'Device removed');
    clearTimeout(this.offlineTimers.get(id));
    this.offlineTimers.delete(id);
    this.thresholdCache.delete(id);
  }
}
