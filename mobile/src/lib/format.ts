import type { ContainerConfig, Device, FeedEvent, FoodLevel, Slot } from './types';

export type Tone = 'good' | 'warning' | 'critical' | 'neutral';

export const grams = (g: number) => (g >= 1000 ? `${(g / 1000).toFixed(2)} kg` : `${Math.round(g)} g`);
export const cm = (mm: number) => `${(mm / 10).toFixed(1)} cm`;
const two = (n: number) => String(n).padStart(2, '0');
export const slotTime = (s: Slot) => `${two(s.hour)}:${two(s.minute)}`;

export function ago(iso: string | null): string {
  if (!iso) return 'Never';
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'Just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export function foodState(l: FoodLevel | undefined, c: ContainerConfig): { label: string; tone: Tone } {
  if (!l) return { label: 'No reading yet', tone: 'neutral' };
  if (l.st === 'fault') return { label: 'Sensor not responding', tone: 'critical' };
  if (l.st === 'uncal' || l.pct === null) return { label: 'Not calibrated', tone: 'neutral' };
  if (l.pct <= c.emptyPct) return { label: 'Empty', tone: 'critical' };
  if (l.pct <= c.lowPct) return { label: 'Low', tone: 'warning' };
  return { label: 'Available', tone: 'good' };
}

/** Food or no food in the tray. An empty tray is normal after a meal, so it is not a warning. */
export const trayState = (d: Device): { label: string; tone: Tone } =>
  !d.live ? { label: 'No reading yet', tone: 'neutral' }
    : d.live.trayFood ? { label: 'Food available', tone: 'good' } : { label: 'Tray empty', tone: 'neutral' };

export function waterState(d: Device): { label: string; tone: Tone } {
  const w = d.live?.water;
  if (!w) return { label: 'No reading yet', tone: 'neutral' };
  if (w.pct === null) return { label: 'Sensor not responding', tone: 'critical' };
  return w.pct <= d.config.water.lowPct ? { label: 'Low', tone: 'warning' } : { label: 'Available', tone: 'good' };
}

/** Today's total, or 0 when the last known total is from an earlier day. */
export const servedToday = (d: Device) =>
  d.served.day === new Date(Date.now() + d.config.tzOffsetMin * 60_000).toISOString().slice(0, 10) ? d.served.todayG : 0;

export const connection = (d: Device): { label: string; tone: Tone } =>
  !d.hasKey ? { label: 'Key revoked', tone: 'critical' }
    : d.online ? { label: 'Online', tone: 'good' }
      : !d.paired ? { label: 'Waiting for setup', tone: 'neutral' }
        : { label: 'Offline', tone: 'critical' };

/** The next feed time in the feeder's own time zone, e.g. "20:00". */
export function nextFeed(d: Device): string | null {
  const slots = d.config.schedules.filter((s) => s.enabled);
  if (!slots.length) return d.config.intervalMin ? `Every ${d.config.intervalMin} min` : null;
  const now = Math.floor(Date.now() / 60_000 + d.config.tzOffsetMin) % 1440;
  const wait = (s: Slot) => (s.hour * 60 + s.minute - now + 1439) % 1440;
  return slotTime(slots.reduce((a, b) => (wait(a) <= wait(b) ? a : b)));
}

export const TRIGGERS: Record<FeedEvent['trigger'], string> = {
  A: 'Feed time A', B: 'Feed time B', C: 'Feed time C', interval: 'Repeat feeding', manual: 'Feed now', gate: 'Gate opened by hand',
};
export const RESULTS: Record<FeedEvent['result'], { label: string; tone: Tone }> = {
  done: { label: 'Fed', tone: 'good' },
  done_unchecked: { label: 'Fed, amount not measured', tone: 'neutral' },
  stuck: { label: 'Failed: no food came out', tone: 'critical' },
  limit: { label: 'Skipped: daily limit', tone: 'neutral' },
  jar_empty: { label: 'Failed: jar empty', tone: 'critical' },
  tray_full: { label: 'Skipped: tray has food', tone: 'neutral' },
  no_reading: { label: 'Skipped: no food reading', tone: 'warning' },
};
