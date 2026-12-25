/** Shapes shared with the server: see server/src/deviceConfig.ts and protocol.ts. */
export interface CalPoint { mm: number; g: number }
export interface ContainerConfig { points: CalPoint[]; lowPct: number; emptyPct: number }
export interface Slot { enabled: boolean; hour: number; minute: number }

export interface DeviceConfig {
  schedules: Slot[];
  intervalMin: number;
  dailyLimitG: number; // 0 = no limit
  targetTempC: number;
  tzOffsetMin: number;
  feed: { cycles: number; closedDeg: number; openDeg: number };
  door: { closedDeg: number; openDeg: number };
  jar: ContainerConfig;
  water: {
    points: number[]; lowPct: number;
  };
}

export interface FoodLevel { mm: number | null; g: number | null; pct: number | null; st: 'ok' | 'uncal' | 'fault' }

export interface Live {
  jar: FoodLevel;
  water: { raw: number; pct: number | null; st: 'ok' | 'fault' };
  temp: number | null;
  gate: 'closed' | 'open' | 'feeding';
  door?: 'open' | 'closed' | null; // cage door. null: never used yet. Missing: firmware older than 3.4
  // The original on/off sensors: food in the jar, food in the tray, water in the tank.
  jarFood: boolean;
  trayFood: boolean;
  tank: boolean;
  refill: 'off' | 'on';
  cooling: boolean;
  clock: boolean;
  status: string;
  rssi: number;
  ip: string;
  ssid: string;
  up: number;
}

/** Food served into the tray, worked out from the drop in the jar. `day` is the day `todayG` belongs to. */
export interface Served { day: string; todayG: number; totalG: number; lastG: number | null; lastAt: string | null }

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
  served: Served;
}

export interface Alert {
  id: string; deviceId: string; deviceName: string; kind: string;
  severity: 'info' | 'warning' | 'critical'; message: string;
  createdAt: string; resolvedAt: string | null; readAt: string | null;
}
export interface FeedEvent {
  id: string; at: string; trigger: 'A' | 'B' | 'C' | 'interval' | 'manual' | 'gate';
  result: 'done' | 'done_unchecked' | 'stuck' | 'limit' | 'jar_empty' | 'tray_full' | 'no_reading';
  beforeG: number | null; afterG: number | null;
}
export interface Reading { at: string; jarG: number | null; waterPct: number | null; tempC: number | null }
export interface ServedDay { day: string; g: number; feeds: number }
export type Command = 'feed' | 'gate_open' | 'gate_close' | 'door_open' | 'door_close' | 'beep';
