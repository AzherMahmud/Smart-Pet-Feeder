import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Card, confirm, Field, Loading, Notice, Row, Screen, Txt, useAction } from '@/components/ui';
import { useDevice, useDevices } from '@/lib/devices';
import { grams } from '@/lib/format';
import type { CalPoint, Device } from '@/lib/types';

export default function Calibrate() {
  const { id, what } = useLocalSearchParams<{ id: string; what: 'jar' | 'tray' | 'water' }>();
  const d = useDevice(id);
  if (!d) return <Loading />;
  return (
    <>
      <Stack.Screen options={{ title: what === 'water' ? 'Water calibration' : `Calibrate food ${what}` }} />
      {what === 'water' ? <Water device={d} /> : <Food device={d} what={what} />}
    </>
  );
}

function useSave(d: Device) {
  const router = useRouter();
  const { saveConfig } = useDevices();
  const action = useAction();
  return {
    ...action,
    save: async (changes: Parameters<typeof saveConfig>[1]) => { if (await action.run('save', () => saveConfig(d.id, changes))) router.back(); },
  };
}

function Food({ device: d, what }: { device: Device; what: 'jar' | 'tray' }) {
  const config = d.config[what];
  const [points, setPoints] = useState<CalPoint[]>(config.points);
  const [weight, setWeight] = useState('');
  const { busy, error, save, setError } = useSave(d);
  const mm = d.online ? (d.live?.[what].mm ?? null) : null;
  const first = points.length === 0;

  const add = () => {
    if (mm === null) return;
    const g = first ? 0 : Number(weight.replace(',', '.'));
    if (!first && !(g > 0)) return setError('Enter the total weight of food now inside, in grams');
    if (points.some((p) => p.g < g && p.mm <= mm) || points.some((p) => p.g > g && p.mm >= mm))
      return setError('That distance does not fit the other steps. More food must bring the food closer to the sensor. Level the food, wait a few seconds and try again.');
    setError(null);
    setWeight('');
    setPoints([...points.filter((p) => p.g !== g), { mm, g }].sort((a, b) => a.g - b.g));
  };

  return (
    <Screen footer={
      <View style={{ gap: 10 }}>
        {error && <Notice tone="critical">{error}</Notice>}
        <Button label="Save calibration" busy={!!busy} disabled={points.length === 1} onPress={() => save({ [what]: { ...config, points } })} />
      </View>
    }>
      <Txt soft>The sensor measures the distance down to the food. Weigh food on a kitchen scale and record a few steps, and the feeder can turn any distance into grams.</Txt>
      <Card>
        <Txt size="small" soft>Distance right now</Txt>
        <Txt size="hero" style={{ fontVariant: ['tabular-nums'] }}>{mm === null ? '–' : `${mm} mm`}</Txt>
        {mm === null && <Notice tone="warning">{d.online ? 'The sensor gives no reading. Check its wiring, and that food is not closer than 2 cm.' : 'The feeder must be online to calibrate.'}</Notice>}
        <Txt bold>{first ? `Step 1. Empty the ${what} completely.` : `Step ${points.length + 1}. Add weighed food and level it.`}</Txt>
        {!first && <Field label="Total food inside now (grams)" value={weight} onChangeText={setWeight} keyboardType="decimal-pad" inputMode="decimal" placeholder={String((points[points.length - 1]?.g || 0) + (what === 'jar' ? 500 : 50))} />}
        <Txt size="small" soft>Wait about 5 seconds until the distance stops changing.</Txt>
        <Button kind="secondary" icon="add" label={first ? 'Record empty (0 g)' : 'Record this step'} onPress={add} disabled={mm === null || points.length >= 10} />
      </Card>
      {points.length > 0 && (
        <Card style={{ gap: 0 }}>
          <Txt size="heading">Recorded steps</Txt>
          {points.map((p, i) => <Row key={p.g} label={p.g === 0 ? 'Empty' : grams(p.g)} value={`${p.mm} mm${i === points.length - 1 && i > 0 ? ' (counts as 100%)' : ''}`} />)}
          <Button kind="danger" label="Start over" style={{ marginTop: 12 }}
            onPress={() => confirm('Start over?', 'This clears the steps on this screen. Nothing changes on the feeder until you save.', 'Clear', () => setPoints([]))} />
        </Card>
      )}
      <Txt size="small" soft>Use at least 3 steps, and make the last one a full {what}. Three to five evenly spread steps give the best result.</Txt>
    </Screen>
  );
}

function Water({ device: d }: { device: Device }) {
  const [points, setPoints] = useState(d.config.water.points.map(String));
  const { busy, error, save, setError } = useSave(d);
  const raw = d.online ? d.live?.water.raw : undefined;
  const set = (i: number, v: string) => setPoints(points.map((p, j) => (i === j ? v : p)));
  const submit = () => {
    const numbers = points.map(Number);
    if (numbers.some((n, i) => !Number.isInteger(n) || n < 0 || n > 4095 || (i > 0 && n <= numbers[i - 1])))
      return setError('Each value must be a whole number up to 4095, and larger than the one before it.');
    void save({ water: { ...d.config.water, points: numbers } });
  };
  return (
    <Screen footer={<View style={{ gap: 10 }}>{error && <Notice tone="critical">{error}</Notice>}<Button label="Save calibration" busy={!!busy} onPress={submit} /></View>}>
      <Txt soft>Fill the water tray to each level, wait until the sensor value settles, then store it.</Txt>
      <Card>
        <Txt size="small" soft>Sensor value right now</Txt>
        <Txt size="hero" style={{ fontVariant: ['tabular-nums'] }}>{raw ?? '–'}</Txt>
        {raw === undefined && <Txt size="small" soft>The feeder is offline. You can still type the values.</Txt>}
      </Card>
      <Card>
        {points.map((p, i) => (
          <View key={i} style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-end' }}>
            <Field label={`${i * 25}% full`} value={p} onChangeText={(v) => set(i, v)} keyboardType="number-pad" inputMode="numeric" style={{ flex: 1 }} />
            <Button kind="secondary" label="Use current" disabled={raw === undefined} onPress={() => set(i, String(raw))} />
          </View>
        ))}
      </Card>
    </Screen>
  );
}
