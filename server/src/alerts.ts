import type { DeviceConfig } from './deviceConfig.ts';
import type { Telemetry } from './protocol.ts';

export interface AlertDef { kind: string; severity: 'info' | 'warning' | 'critical'; message: string }

/**
 * For each kind of alert: the alert if its condition is true, null if it is false,
 * or undefined if the reading that would tell us is missing.
 */
export function alertConditions(l: Telemetry, c: DeviceConfig): [string, AlertDef | null | undefined][] {
  const make = (kind: string, severity: AlertDef['severity'], message: string, active: boolean | undefined) =>
    [kind, active === undefined ? undefined : active ? { kind, severity, message } : null] as [string, AlertDef | null | undefined];
  const { jar, tray, water } = l;
  return [
    make('jar_empty', 'critical', 'Food jar is empty', jar.pct === null ? undefined : jar.pct <= c.jar.emptyPct),
    make('jar_low', 'warning', 'Food jar is running low',
      jar.pct === null ? undefined : jar.pct > c.jar.emptyPct && jar.pct <= c.jar.lowPct),
    make('tray_empty', 'info', 'Food tray is empty', tray.pct === null ? undefined : tray.pct <= c.tray.emptyPct),
    make('water_low', 'warning', 'Water is low', water.pct === null ? undefined : water.pct <= c.water.lowPct),
    make('refill_fault', 'critical', 'Water refill stopped: the level did not rise in time', l.refill === 'fault'),
    make('jar_sensor', 'warning', 'Food jar sensor is not responding', jar.st === 'fault'),
    make('tray_sensor', 'warning', 'Food tray sensor is not responding', tray.st === 'fault'),
    make('water_sensor', 'warning', 'Water sensor is not responding', water.st === 'fault'),
    make('temp_sensor', 'warning', 'Temperature sensor is not responding', l.temp === null),
  ];
}
