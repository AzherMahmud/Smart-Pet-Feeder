import Ionicons from '@expo/vector-icons/Ionicons';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Button, Card, Field, Loading, Notice, Screen, Txt, useAction } from '@/components/ui';
import { useDevice, useDevices } from '@/lib/devices';
import { cm } from '@/lib/format';
import { useTheme } from '@/lib/theme';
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

const parse = (text: string) => (text.trim() ? Number(text.trim().replace(',', '.')) : NaN);

function Food({ device: d, what }: { device: Device; what: 'jar' | 'tray' }) {
  const t = useTheme();
  const config = d.config[what];
  const [points, setPoints] = useState<CalPoint[]>(config.points);
  const [distance, setDistance] = useState('');
  const [weight, setWeight] = useState('');
  const { busy, error, save, setError } = useSave(d);
  const live = d.online ? (d.live?.[what].mm ?? null) : null;

  const add = () => {
    const mm = distance.trim() ? Math.round(parse(distance) * 10) : live;
    const g = parse(weight);
    if (mm === null) return setError('Enter the distance in cm. The sensor has no reading to use instead.');
    if (!(mm >= 20 && mm <= 4000)) return setError('Enter a distance between 2 and 400 cm');
    if (!(g >= 0 && g <= 50_000)) return setError('Enter the total weight of food in grams, or 0 for empty');
    if (points.some((p) => (p.g < g && p.mm <= mm) || (p.g > g && p.mm >= mm)))
      return setError('That distance does not fit the other rows. More food must give a shorter distance. Measure again, or remove the wrong row.');
    setError(null);
    setDistance('');
    setWeight('');
    setPoints([...points.filter((p) => p.g !== g), { mm, g }].sort((a, b) => a.g - b.g));
  };
  const submit = () => {
    if (points.length === 1) return setError('Add at least 2 rows');
    if (points.length && points[0].g !== 0) return setError(`Add a row with 0 g: the distance when the ${what} is empty.`);
    void save({ [what]: { ...config, points } });
  };

  return (
    <Screen footer={
      <View style={{ gap: 10 }}>
        {error && <Notice tone="critical">{error}</Notice>}
        <Button label="Save calibration" busy={!!busy} onPress={submit} />
      </View>
    }>
      <Txt soft>Each row says how much food is inside at a measured distance. The feeder works out the grams in between.</Txt>
      <Card style={{ gap: 0 }}>
        <Txt size="heading">Distance and weight</Txt>
        {points.map((p, i) => (
          <View key={p.g} style={{ flexDirection: 'row', alignItems: 'center', minHeight: 48, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: t.line }}>
            <Txt style={{ flex: 1, fontVariant: ['tabular-nums'] }}>{cm(p.mm)}</Txt>
            <Txt bold style={{ flex: 1.4, fontVariant: ['tabular-nums'] }}>{p.g} g{p.g === 0 ? ' (empty)' : i === points.length - 1 ? ' (full)' : ''}</Txt>
            <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${p.g} g`} hitSlop={6} onPress={() => { setError(null); setPoints(points.filter((x) => x !== p)); }}
              style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="trash-outline" size={20} color={t.critical} />
            </Pressable>
          </View>
        ))}
        {!points.length && <Txt size="small" soft style={{ paddingTop: 8 }}>No rows yet. Start with the empty {what} (0 g).</Txt>}
      </Card>
      <Card>
        <Txt size="heading">Add or replace a row</Txt>
        <Txt size="small" soft>
          {live !== null ? `The sensor reads ${cm(live)} now. Leave the distance empty to use it.`
            : d.online ? 'The sensor gives no reading. Check its wiring, or type a distance.' : 'The feeder is offline. You can still type a distance.'}
        </Txt>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Field label="Distance (cm)" value={distance} onChangeText={setDistance} keyboardType="decimal-pad" inputMode="decimal"
            placeholder={live === null ? '' : (live / 10).toFixed(1)} style={{ flex: 1 }} />
          <Field label="Total food (g)" value={weight} onChangeText={setWeight} keyboardType="decimal-pad" inputMode="decimal" style={{ flex: 1 }} />
        </View>
        <Button kind="secondary" icon="add" label="Add row" onPress={add} disabled={points.length >= 10 && !points.some((p) => p.g === parse(weight))} />
      </Card>
      <Txt size="small" soft>Level the food before measuring. A row with the same weight replaces the old one. The heaviest row counts as 100%.</Txt>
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
