/** Shapes shared with the server: see server/src/deviceConfig.ts and protocol.ts. */
export interface CalPoint { mm: number; g: number }
export interface ContainerConfig { points: CalPoint[]; lowPct: number; emptyPct: number }
export interface Slot { enabled: boolean; hour: number; minute: number }

export interface DeviceConfig {
  schedules: Slot[];
  intervalMin: number;
  targetTempC: number;
  tzOffsetMin: number;
  feed: { cycles: number; closedDeg: number; openDeg: number };
  jar: ContainerConfig;
  tray: ContainerConfig;
  water: {
    points: number[]; lowPct: number;
    refillEnabled: boolean; refillStartPct: number; refillStopPct: number; refillMaxSec: number;
  };
}

export interface FoodLevel { mm: number | null; g: number | null; pct: number | null; st: 'ok' | 'uncal' | 'fault' }

export interface Live {
  jar: FoodLevel;
  tray: FoodLevel;
  water: { raw: number; pct: number | null; st: 'ok' | 'fault' };
  temp: number | null;
  gate: 'closed' | 'open' | 'feeding';
  refill: 'off' | 'on' | 'fault';
  cooling: boolean;
  clock: boolean;
  status: string;
  rssi: number;
  ip: string;
  ssid: string;
  up: number;
}

export interface Device {
  id: string;
  name: string;
  hasKey: boolean;
  paired: boolean;
  hardwareId: string | null;
  firmware: string | null;
  config: DeviceConfig;
  configRev: number;
  appliedRev: number;
  createdAt: string;
  online: boolean;
  lastSeen: string | null;
  live: Live | null;
}

export interface Alert {
  id: string; deviceId: string; deviceName: string; kind: string;
  severity: 'info' | 'warning' | 'critical'; message: string;
  createdAt: string; resolvedAt: string | null; readAt: string | null;
}
export interface FeedEvent {
  id: string; at: string; trigger: 'A' | 'B' | 'C' | 'interval' | 'manual';
  result: 'done' | 'done_unchecked' | 'jar_empty' | 'tray_full' | 'no_reading';
  beforeG: number | null; afterG: number | null;
}
export interface Reading { at: string; jarG: number | null; trayG: number | null; waterPct: number | null; tempC: number | null }
export type Command = 'feed' | 'gate_open' | 'gate_close' | 'refill_reset' | 'beep';
