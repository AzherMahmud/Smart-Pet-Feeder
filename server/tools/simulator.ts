/**
 * Pretends to be an ESP32, for testing without hardware.
 *   npm run simulate -- <device key> [server address]
 * It feeds on command and on schedule, drains the tray, and refills its water.
 */
import { WebSocket } from 'ws';

const [key, server = 'http://localhost:8080'] = process.argv.slice(2);
if (!key) { console.error('Usage: npm run simulate -- <device key> [server address]'); process.exit(1); }

const hw = `SIM-${key.slice(3, 11)}`;
let cfg: any = null, rev = 0, jar = 500, tray = 40, water = 70, gate = 'closed', refill = 'off', status = 'Ready';
let lastMinute = -1, stopped = false;
const started = Date.now();

function connect() {
  const ws = new WebSocket(server.replace(/^http/, 'ws') + '/ws/device');
  const send = (m: object) => ws.readyState === 1 && ws.send(JSON.stringify(m));

  const feed = (trigger: string) => {
    if (gate !== 'closed') return false;
    const before = jar;
    const portion = Math.min(jar, 60);
    gate = 'feeding'; status = 'Feeding';
    setTimeout(() => {
      jar -= portion; tray += portion; gate = 'closed'; status = 'Feed done';
      send({ t: 'feed', id: `${Date.now()}`, at: Math.floor(Date.now() / 1000), trigger,
        result: before > 70 ? 'done' : 'jar_empty', before, after: jar });
    }, 3000);
    return true;
  };

  const level = (g: number, full: number, c: any) => {
    const cal = c?.points?.length >= 2;
    const max = cal ? c.points.at(-1).g : full;
    // The distance the sensor would measure for this weight, from the same calibration.
    const i = cal ? Math.max(1, c.points.findIndex((p: any) => p.g >= g)) : 0;
    const [a, b] = cal ? [c.points[i - 1], c.points[i]] : [{ mm: 250, g: 0 }, { mm: 50, g: full }];
    return { mm: Math.round(a.mm + ((g - a.g) / (b.g - a.g)) * (b.mm - a.mm)), g: cal ? Math.round(g) : null,
      pct: cal ? Math.min(100, Math.round((g / max) * 100)) : null, st: cal ? 'ok' : 'uncal' };
  };

  const timer = setInterval(() => {
    if (!cfg) return;
    tray = Math.max(0, tray - 0.4);
    water = refill === 'on' ? water + 4 : Math.max(0, water - 0.1);
    if (cfg.water.refillEnabled && water < cfg.water.refillStartPct) refill = 'on';
    if (water >= cfg.water.refillStopPct) refill = 'off';
    const now = new Date(Date.now() + cfg.tzOffsetMin * 60_000);
    const minute = now.getUTCHours() * 60 + now.getUTCMinutes();
    if (minute !== lastMinute) {
      lastMinute = minute;
      cfg.schedules.forEach((s: any, i: number) => { if (s.enabled && s.hour * 60 + s.minute === minute) feed('ABC'[i]); });
    }
    const temp = Math.round((27 + Math.sin(Date.now() / 60_000) * 2) * 10) / 10;
    send({ t: 'tele', jar: level(jar, 750, cfg.jar), tray: level(tray, 200, cfg.tray),
      water: { raw: Math.round(400 + water * 17), pct: Math.round(water), st: 'ok' }, temp, gate, refill,
      cooling: temp > cfg.targetTempC, clock: true, status, rssi: -58, ip: '192.168.1.50', ssid: 'Simulated',
      up: Math.floor((Date.now() - started) / 1000) });
  }, 2000);

  ws.on('open', () => send({ t: 'hello', key, hw, fw: 'sim', rev }));
  ws.on('message', (d) => {
    const m = JSON.parse(String(d));
    if (m.t === 'denied') { console.error('Refused:', m.error); stopped = true; }
    if (m.cfg) { cfg = m.cfg; rev = m.rev; send({ t: 'cfgAck', rev }); console.log('Settings received, revision', rev); }
    if (m.t === 'welcome') console.log(`Connected as "${m.name}"`);
    if (m.t === 'cmd') {
      console.log('Command:', m.name);
      let ok = true;
      if (m.name === 'feed') ok = feed('manual');
      if (m.name === 'gate_open') {
        gate = 'open'; status = 'Gate open';
        setTimeout(() => { if (gate === 'open') { gate = 'closed'; status = 'Gate closed'; } }, 10_000);
      }
      if (m.name === 'gate_close') { gate = 'closed'; status = 'Gate closed'; }
      send({ t: 'cmdAck', id: m.id, ok, msg: ok ? 'OK' : 'Already feeding' });
    }
  });
  ws.on('error', (e) => console.error(e.message));
  ws.on('close', () => { clearInterval(timer); if (!stopped) setTimeout(connect, 3000); });
}
connect();
