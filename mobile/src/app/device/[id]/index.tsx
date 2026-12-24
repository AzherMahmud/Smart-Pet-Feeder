import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { View } from 'react-native';
import { Button, Card, confirm, Loading, Notice, Pill, Row, Screen, Txt, useAction } from '@/components/ui';
import { Vessel } from '@/components/Vessel';
import { useDevice, useDevices } from '@/lib/devices';
import { ago, cm, connection, foodState, grams, slotTime, waterState } from '@/lib/format';
import { useTheme } from '@/lib/theme';
import type { ContainerConfig, FoodLevel } from '@/lib/types';

export default function DeviceDashboard() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const d = useDevice(id);
  const { devices, command, refresh } = useDevices();
  const router = useRouter();
  const { busy, error, run } = useAction();
  if (!d) return devices ? <Screen><Notice tone="neutral">This feeder was removed.</Notice></Screen> : <Loading />;

  const { live, config } = d;
  const feeding = live?.gate === 'feeding';
  const feedNow = () => {
    const go = () => void run('feed', () => command(id, 'feed'));
    const tray = live?.tray;
    if (tray?.pct != null && tray.pct > config.tray.emptyPct)
      confirm('The tray still has food', `It holds about ${grams(tray.g ?? 0)}. Feed anyway?`, 'Feed anyway', go);
    else go();
  };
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

        <FoodCard title="Food jar" kind="jar" level={live?.jar} config={config.jar} onCalibrate={() => calibrate('jar')} />
        <FoodCard title="Food tray" kind="tray" level={live?.tray} config={config.tray} onCalibrate={() => calibrate('tray')} />

        <Card>
          <Txt size="heading">Food gate</Txt>
          <Txt size="small" soft>{live?.gate === 'open' ? 'Open. It closes by itself after 10 seconds.' : feeding ? 'Feeding now.' : 'Closed.'}</Txt>
          <Button icon="restaurant-outline" label={feeding ? 'Feeding' : 'Feed now'} onPress={feedNow} busy={busy === 'feed' || feeding} disabled={!d.online} />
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
            {live && <Txt size="small" soft>Sensor value {live.water.raw}. Refill {!config.water.refillEnabled ? 'turned off' : live.refill === 'on' ? 'running' : live.refill === 'fault' ? 'stopped' : 'ready'}.</Txt>}
          </View>
        </Card>
        {live?.refill === 'fault' && (
          <Notice tone="critical" action={d.online ? { label: 'Try refilling again', onPress: () => void run('refill', () => command(id, 'refill_reset')) } : undefined}>
            Refill stopped because the tray did not fill in time. Check the water supply, the pump and for leaks.
          </Notice>
        )}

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

function FoodCard({ title, kind, level, config, onCalibrate }: {
  title: string; kind: 'jar' | 'tray'; level?: FoodLevel; config: ContainerConfig; onCalibrate: () => void;
}) {
  const t = useTheme();
  const full = config.points[config.points.length - 1]?.g;
  return (
    <Card style={{ flexDirection: 'row', gap: 16, alignItems: 'center' }}>
      <Vessel kind={kind} pct={level?.pct ?? null} lowPct={config.lowPct} />
      <View style={{ flex: 1, gap: 6 }}>
        <Txt size="heading">{title}</Txt>
        <Txt size="hero">{level?.g == null ? '–' : grams(level.g)}</Txt>
        {level?.pct != null && full ? <Txt size="small" soft>{level.pct}% of {grams(full)}{level.mm === null ? '' : `, ${cm(level.mm)} from sensor`}</Txt> : null}
        <Pill {...foodState(level, config)} />
        <Txt size="small" bold color={t.primary} onPress={onCalibrate} accessibilityRole="button" style={{ paddingVertical: 6 }}>
          {config.points.length ? 'Edit calibration' : 'Calibrate to see grams'}
        </Txt>
      </View>
    </Card>
  );
}
