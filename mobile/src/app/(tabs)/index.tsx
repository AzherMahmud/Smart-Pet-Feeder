import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';
import { Button, Card, Loading, Notice, Pill, Screen, Txt } from '@/components/ui';
import { Vessel } from '@/components/Vessel';
import { useDevices } from '@/lib/devices';
import { ago, connection, foodState, grams, nextFeed, servedToday, waterState } from '@/lib/format';
import { useTheme } from '@/lib/theme';
import type { Device } from '@/lib/types';

export default function Feeders() {
  const { devices, alerts, error, refresh } = useDevices();
  const router = useRouter();
  if (!devices && !error) return <Loading />;
  const open = alerts.filter((a) => !a.resolvedAt && a.severity !== 'info');
  return (
    <Screen onRefresh={refresh} footer={<Button icon="add" label="Add feeder" onPress={() => router.push('/add')} />}>
      {error && <Notice tone="critical" action={{ label: 'Try again', onPress: refresh }}>{error}</Notice>}
      {open.slice(0, 3).map((a) => (
        <Notice key={a.id} tone={a.severity === 'critical' ? 'critical' : 'warning'}>{a.deviceName}: {a.message}</Notice>
      ))}
      {devices?.map((d) => <DeviceCard key={d.id} device={d} onPress={() => router.push(`/device/${d.id}`)} />)}
      {devices?.length === 0 && (
        <Card style={{ alignItems: 'center', paddingVertical: 36 }}>
          <Vessel kind="tray" pct={null} lowPct={0} size={110} />
          <Txt size="heading">No feeders yet</Txt>
          <Txt soft style={{ textAlign: 'center' }}>Add your ESP32 feeder to see its food, water and temperature here.</Txt>
        </Card>
      )}
    </Screen>
  );
}

function DeviceCard({ device: d, onPress }: { device: Device; onPress: () => void }) {
  const t = useTheme();
  const { jar, water, temp } = d.live ?? {};
  const next = nextFeed(d);
  const levels = [
    { kind: 'jar' as const, name: 'Stock', value: null, pct: jar?.pct ?? null, low: d.config.jar.lowPct, state: foodState(jar, d.config.jar), detail: jar?.g == null ? null : grams(jar.g) },
    { kind: 'served' as const, name: 'Dispensed today', value: grams(servedToday(d)), pct: null, low: 0, state: null, detail: null },
    { kind: 'water' as const, name: 'Water', value: null, pct: water?.pct ?? null, low: d.config.water.lowPct, state: waterState(d), detail: null },
  ];
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Open ${d.name}`} onPress={onPress} style={({ pressed }) => pressed && { opacity: 0.8 }}>
      <Card style={{ gap: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Txt size="heading" numberOfLines={1} style={{ flex: 1, fontSize: 20 }}>{d.name}</Txt>
          <Pill {...connection(d)} />
        </View>
        <View style={{ flexDirection: 'row', opacity: d.online ? 1 : 0.55 }}>
          {levels.map((l) => (
            <View key={l.kind} style={{ flex: 1, alignItems: 'center', gap: 2 }}>
              {l.kind === 'served'
                ? <View style={{ height: 72, justifyContent: 'center' }}><Ionicons name="restaurant" size={42} color={t.tray} /></View>
                : <Vessel kind={l.kind} pct={l.pct} lowPct={l.low} size={72} />}
              <Txt bold style={{ fontSize: 20, lineHeight: 26 }}>{l.value ?? (l.pct === null ? '–' : `${l.pct}%`)}</Txt>
              <Txt size="small" soft style={{ textAlign: 'center' }}>{l.name}{l.detail ? ` ${l.detail}` : ''}</Txt>
              {l.state && l.state.tone !== 'good' && <Txt size="small" bold color={t[l.state.tone]} style={{ textAlign: 'center' }}>{l.state.label}</Txt>}
            </View>
          ))}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16 }}>
          <Fact icon="time-outline" text={next ? `Next feed ${next}` : 'No feed times set'} />
          {temp != null && <Fact icon="thermometer-outline" text={`${temp} °C`} />}
          {!d.online && d.paired && <Fact icon="cloud-offline-outline" text={`Last seen ${ago(d.lastSeen)}`} />}
        </View>
      </Card>
    </Pressable>
  );
}

function Fact({ icon, text }: { icon: React.ComponentProps<typeof Ionicons>['name']; text: string }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      <Ionicons name={icon} size={16} color={t.soft} /><Txt size="small" soft>{text}</Txt>
    </View>
  );
}
