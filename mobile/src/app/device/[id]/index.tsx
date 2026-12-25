import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { View } from 'react-native';
import { Button, Card, Loading, Notice, Pill, Row, Screen, Txt, useAction } from '@/components/ui';
import { Vessel } from '@/components/Vessel';
import { useDevice, useDevices } from '@/lib/devices';
import { ago, cm, connection, foodState, grams, servedToday, slotTime, waterState } from '@/lib/format';
import { useTheme } from '@/lib/theme';
import type { Device } from '@/lib/types';

export default function DeviceDashboard() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const d = useDevice(id);
  const { devices, command, refresh } = useDevices();
  const router = useRouter();
  const { busy, error, run } = useAction();
  if (!d) return devices ? <Screen><Notice tone="neutral">This feeder was removed.</Notice></Screen> : <Loading />;

  const { live, config } = d;
  const feeding = live?.gate === 'feeding';
  const go = (page: 'feeding' | 'history' | 'settings') => router.push(`/device/${id}/${page}`);
  const calibrate = (what: string) => router.push(`/device/${id}/calibrate?what=${what}`);
  const slots = config.schedules.filter((s) => s.enabled).map(slotTime).join(', ');

  return (
    <>
      <Stack.Screen options={{ title: d.name }} />
      <Screen onRefresh={refresh}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <Pill {...connection(d)} />
          {live && d.online && <Pill tone="neutral" icon="ellipse" label={live.status} />}
        </View>
        {!d.online && d.paired && <Notice tone="warning">These are the last known values, from {ago(d.lastSeen).toLowerCase()}. Saved feed times keep running on the feeder.</Notice>}
        {!d.paired && <Notice tone="neutral" action={{ label: 'Get a key', onPress: () => go('settings') }}>This feeder is not connected yet. If you lost its secret key, create a new one.</Notice>}
        {d.online && d.appliedRev < d.configRev && <Notice tone="neutral">Sending your changes to the feeder.</Notice>}
        {live && !live.clock && <Notice tone="warning">The feeder does not know the time yet, so feed times cannot run. It needs internet once after a power cut.</Notice>}

        <StockCard device={d} onCalibrate={() => calibrate('jar')} />
        <ServedCard device={d} measuring={d.online && live?.gate !== 'closed'} />

        <Card>
          <Txt size="heading">Food gate</Txt>
          <Txt size="small" soft>{live?.gate === 'open' ? 'Open. It closes by itself after 10 seconds.' : feeding ? 'Feeding now.' : 'Closed.'}</Txt>
          <Button icon="restaurant-outline" label={feeding ? 'Feeding' : 'Feed now'} onPress={() => void run('feed', () => command(id, 'feed'))} busy={busy === 'feed' || feeding} disabled={!d.online} />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button kind="secondary" style={{ flex: 1 }} icon="lock-open-outline" label="Open" busy={busy === 'open'} disabled={!d.online || feeding}
              onPress={() => void run('open', () => command(id, 'gate_open'))} />
            <Button kind="secondary" style={{ flex: 1 }} icon="lock-closed-outline" label="Close" busy={busy === 'close'} disabled={!d.online || feeding}
              onPress={() => void run('close', () => command(id, 'gate_close'))} />
          </View>
          {error && <Notice tone="critical">{error}</Notice>}
        </Card>

        <Card style={{ flexDirection: 'row', gap: 16, alignItems: 'center' }}>
          <Vessel kind="water" pct={live?.water.pct ?? null} lowPct={config.water.lowPct} />
          <View style={{ flex: 1, gap: 6 }}>
            <Txt size="heading">Water</Txt>
            <Txt size="hero">{live?.water.pct == null ? '–' : `${live.water.pct}%`}</Txt>
            <Pill {...waterState(d)} />
            {live && <Txt size="small" soft>Water tank: {live.tank ? 'Available' : 'Empty'}. Refill {live.refill === 'on' ? 'running' : 'off'}.</Txt>}
          </View>
        </Card>

        <Card>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <View><Txt size="heading">Temperature</Txt><Txt size="hero">{live?.temp == null ? '–' : `${live.temp} °C`}</Txt></View>
            <View style={{ alignItems: 'flex-end', gap: 6 }}>
              <Txt size="small" soft>Cooling above {config.targetTempC} °C</Txt>
              <Pill tone={live?.temp == null ? 'critical' : live.cooling ? 'good' : 'neutral'} icon={live?.temp == null ? undefined : 'snow-outline'}
                label={live?.temp == null ? 'No reading' : live.cooling ? 'Cooling on' : 'Cooling off'} />
            </View>
          </View>
        </Card>

        <Card style={{ gap: 0 }}>
          <Row icon="time-outline" label="Feed times" value={slots || (config.intervalMin ? `Every ${config.intervalMin} min` : 'None')} onPress={() => go('feeding')} />
          <Row icon="stats-chart-outline" label="History" onPress={() => go('history')} />
          <Row icon="water-outline" label="Water calibration" onPress={() => calibrate('water')} />
          <Row icon="settings-outline" label="Settings" onPress={() => go('settings')} last />
        </Card>

        <Card style={{ gap: 0 }}>
          <Txt size="heading">Device information</Txt>
          <Row label="Device ID" value={d.id} />
          <Row label="Last contact" value={ago(d.lastSeen)} />
          <Row label="Firmware" value={d.firmware ?? '–'} />
          <Row label="Hardware ID" value={d.hardwareId ?? '–'} />
          <Row label="Wi-Fi" value={live ? `${live.ssid} (${live.rssi} dBm)` : '–'} />
          <Row label="IP address" value={live?.ip ?? '–'} last />
        </Card>
      </Screen>
    </>
  );
}

function StockCard({ device: d, onCalibrate }: { device: Device; onCalibrate: () => void }) {
  const t = useTheme();
  const level = d.live?.jar, config = d.config.jar;
  const full = config.points[config.points.length - 1]?.g;
  return (
    <Card style={{ flexDirection: 'row', gap: 16, alignItems: 'center' }}>
      <Vessel kind="jar" pct={level?.pct ?? null} lowPct={config.lowPct} />
      <View style={{ flex: 1, gap: 6 }}>
        <Txt size="heading">Remaining food stock</Txt>
        <Txt size="hero">{level?.g == null ? '–' : grams(level.g)}</Txt>
        {level?.pct != null && full ? <Txt size="small" soft>{level.pct}% of {grams(full)}{level.mm === null ? '' : `, ${cm(level.mm)} from sensor`}</Txt> : null}
        <Pill {...foodState(level, config)} />
        {d.live && <Txt size="small" soft>Jar sensor: {d.live.jarFood ? 'Available' : 'Empty'}</Txt>}
        <Txt size="small" bold color={t.primary} onPress={onCalibrate} accessibilityRole="button" style={{ paddingVertical: 6 }}>
          {config.points.length ? 'Edit calibration' : 'Calibrate to see grams'}
        </Txt>
      </View>
    </Card>
  );
}

/** Worked out from the drop in the jar. The tray's own sensor only tells whether there is food in it. */
function ServedCard({ device: d, measuring }: { device: Device; measuring: boolean }) {
  const t = useTheme();
  const { totalG, lastG, lastAt } = d.served;
  const limit = d.config.dailyLimitG;
  return (
    <Card style={{ flexDirection: 'row', gap: 16, alignItems: 'center' }}>
      <View style={{ width: 96, alignItems: 'center' }}><Ionicons name="restaurant" size={56} color={t.tray} /></View>
      <View style={{ flex: 1, gap: 6 }}>
        <Txt size="heading">Food dispensed today</Txt>
        <Txt size="hero">{grams(servedToday(d))}</Txt>
        <Txt size="small" soft>{!lastAt ? 'Nothing dispensed yet' : `Last: ${lastG === null ? 'not measured' : grams(lastG)}, ${ago(lastAt).toLowerCase()}`}</Txt>
        {limit > 0 && <Txt size="small" soft>{servedToday(d) >= limit ? `Daily limit of ${grams(limit)} reached. Automatic feeds are off until tomorrow.` : `Daily limit: ${grams(limit)}`}</Txt>}
        <Txt size="small" soft>Total since setup: {grams(totalG)}</Txt>
        {d.live && <Pill tone="neutral" icon="ellipse" label={d.live.trayFood ? 'Food in tray' : 'Tray empty'} />}
        {measuring && <Pill tone="neutral" label="Updates when the gate has closed" />}
      </View>
    </Card>
  );
}
