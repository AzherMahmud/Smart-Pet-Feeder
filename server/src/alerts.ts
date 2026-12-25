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
  const { jar, water } = l;
  // The on/off sensor counts too, because it is the one that stops the feeder from feeding.
  const empty = !l.jarFood || (jar.pct !== null && jar.pct <= c.jar.emptyPct);
  return [
    make('jar_empty', 'critical', 'Food jar is empty', empty),
    make('jar_low', 'warning', 'Food jar is running low',
      jar.pct === null ? undefined : !empty && jar.pct <= c.jar.lowPct),
    make('water_low', 'warning', 'Water is low', water.pct === null ? undefined : water.pct <= c.water.lowPct),
    make('jar_sensor', 'warning', 'Food jar sensor is not responding', jar.st === 'fault'),
    make('water_sensor', 'warning', 'Water sensor is not responding', water.st === 'fault'),
    make('temp_sensor', 'warning', 'Temperature sensor is not responding', l.temp === null),
  ];
}
