import Ionicons from '@expo/vector-icons/Ionicons';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { ServoButtons } from '@/components/ServoButtons';
import { Button, Card, Field, Loading, Notice, Row, Screen, Stepper, Txt, useAction } from '@/components/ui';
import { useDevice, useDevices } from '@/lib/devices';
import { cm } from '@/lib/format';
import { useTheme } from '@/lib/theme';
import type { CalPoint, Device } from '@/lib/types';

type What = 'jar' | 'water' | 'gate' | 'door';
const TITLES: Record<What, string> = { jar: 'Calibrate food jar', water: 'Water calibration', gate: 'Food gate angles', door: 'Cage door angles' };

export default function Calibrate() {
  const { id, what } = useLocalSearchParams<{ id: string; what?: What }>();
  const d = useDevice(id);
  if (!d) return <Loading />;
  return (
    <>
      <Stack.Screen options={{ title: what ? TITLES[what] : 'Calibration' }} />
      {!what ? <Menu device={d} /> : what === 'jar' ? <Food device={d} /> : what === 'water' ? <Water device={d} /> : <Angles device={d} what={what} />}
    </>
  );
}

function Menu({ device: d }: { device: Device }) {
  const router = useRouter();
  const open = (what: What) => router.push(`/device/${d.id}/calibrate?what=${what}`);
  const { jar, feed, door } = d.config;
  const angles = (a: { closedDeg: number; openDeg: number }) => `${a.closedDeg}° to ${a.openDeg}°`;
  return (
    <Screen>
      <Card style={{ gap: 0 }}>
        <Row icon="cube-outline" label="Food jar" value={jar.points.length ? `${jar.points.length} rows` : 'Not set'} onPress={() => open('jar')} />
        <Row icon="water-outline" label="Water level" value="5 levels" onPress={() => open('water')} />
        <Row icon="restaurant-outline" label="Food gate" value={angles(feed)} onPress={() => open('gate')} />
        <Row icon="lock-open-outline" label="Cage door" value={angles(door)} onPress={() => open('door')} last />
      </Card>
      <Txt size="small" soft>Food jar and water turn sensor readings into grams and percent. The angles set how far each servo turns.</Txt>
    </Screen>
  );
}

/** Stays open after saving, so the new angles can be tried straight away. */
function Angles({ device: d, what }: { device: Device; what: 'gate' | 'door' }) {
  const { saveConfig } = useDevices();
  const { busy, error, run, setError } = useAction();
  const saved = what === 'gate' ? d.config.feed : d.config.door;
  const [closedDeg, setClosed] = useState(saved.closedDeg);
  const [openDeg, setOpen] = useState(saved.openDeg);
  const changed = closedDeg !== saved.closedDeg || openDeg !== saved.openDeg;
  const waiting = d.online && d.appliedRev < d.configRev;
  const save = () => {
    if (closedDeg === openDeg) return setError('The open and closed angles must differ.');
    void run('save', () => saveConfig(d.id, what === 'gate' ? { feed: { ...d.config.feed, closedDeg, openDeg } } : { door: { closedDeg, openDeg } }));
  };
  return (
    <Screen footer={<View style={{ gap: 10 }}>{error && <Notice tone="critical">{error}</Notice>}<Button label="Save angles" busy={!!busy} disabled={!changed} onPress={save} /></View>}>
      <Card style={{ gap: 6 }}>
        <Stepper label="Closed angle" unit="°" min={0} max={180} step={5} value={closedDeg} onChange={setClosed} />
        <Stepper label="Open angle" unit="°" min={0} max={180} step={5} value={openDeg} onChange={setOpen} />
        <Txt size="small" soft>Change a little at a time. If the servo hums or pushes against something, go back 5°.</Txt>
      </Card>
      <Card>
        <Txt size="heading">Try it</Txt>
        <Txt size="small" soft>{!d.online ? 'The feeder is offline.' : changed ? 'Save the angles first.' : waiting ? 'Sending the angles to the feeder.'
          : what === 'gate' ? 'Food falls out while the gate is open. It closes by itself after 10 seconds.' : 'Keep your pet away from the door while you try it.'}</Txt>
        <ServoButtons device={d} what={what} disabled={changed || waiting} />
      </Card>
    </Screen>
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

interface FoodRow { key: number; g: string; cm: string }

/** Works like the water page: the live reading on top, and a button on every row to store it. */
function Food({ device: d }: { device: Device }) {
  const t = useTheme();
  const config = d.config.jar;
  const [rows, setRows] = useState<FoodRow[]>(() =>
    (config.points.length ? config.points.map((p) => ({ g: String(p.g), cm: (p.mm / 10).toFixed(1) })) : [{ g: '0', cm: '' }, { g: '', cm: '' }])
      .map((r, key) => ({ ...r, key })));
  const { busy, error, save, setError } = useSave(d);
  const jar = d.live?.jar;
  const live = d.online ? (jar?.mm ?? null) : null;
  const set = (key: number, change: Partial<FoodRow>) => { setError(null); setRows(rows.map((r) => (r.key === key ? { ...r, ...change } : r))); };

  const submit = () => {
    const points: CalPoint[] = [];
    for (const r of rows) {
      if (!r.g.trim() && !r.cm.trim()) continue; // an unused row
      const g = parse(r.g), mm = Math.round(parse(r.cm) * 10);
      if (!(g >= 0 && g <= 50_000)) return setError('Enter the food weight in grams on every row, or 0 for the empty jar.');
      if (!(mm >= 20 && mm <= 4000)) return setError(`Enter a distance between 2 and 400 cm for ${g} g.`);
      points.push({ mm, g });
    }
    points.sort((a, b) => a.g - b.g);
    if (points.length < 2) return setError('Fill in at least 2 rows.');
    if (points[0].g !== 0) return setError('Add a row with 0 g: the distance when the jar is empty.');
    for (let i = 1; i < points.length; i++) {
      const [less, more] = [points[i - 1], points[i]];
      if (more.g === less.g) return setError(`There are two rows with ${more.g} g. Remove one.`);
      if (more.mm >= less.mm) return setError(`${more.g} g must have a shorter distance than ${less.g} g. Measure one of them again.`);
    }
    void save({ jar: { ...config, points } });
  };

  return (
    <Screen footer={<View style={{ gap: 10 }}>{error && <Notice tone="critical">{error}</Notice>}<Button label="Save calibration" busy={!!busy} onPress={submit} /></View>}>
      <Txt soft>Put a known weight of food in the jar and level it. Wait about 5 seconds until the distance settles, then store it.</Txt>
      <Card>
        <Txt size="small" soft>Distance right now</Txt>
        <Txt size="hero" style={{ fontVariant: ['tabular-nums'] }}>{live === null ? '–' : cm(live)}</Txt>
        <Txt size="small" soft>
          {live !== null ? (jar?.g == null ? 'From the sensor to the food.' : `From the sensor to the food. Saved calibration: ${jar.g} g.`)
            : d.online ? 'The sensor gives no reading. Check its wiring, and that the food is 2 to 200 cm away.'
              : `The feeder is offline.${jar?.mm == null ? '' : ` Its last distance was ${cm(jar.mm)}.`} You can still type the values.`}
        </Txt>
      </Card>
      {rows.map((r) => {
        const name = r.g.trim() ? `${r.g.trim()} g` : 'new row';
        return (
          <Card key={r.key}>
            <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-end' }}>
              <Field label={parse(r.g) === 0 ? 'Food (g), empty' : 'Food (g)'} value={r.g} onChangeText={(g) => set(r.key, { g })} keyboardType="decimal-pad" inputMode="decimal" style={{ flex: 1 }} />
              <Field label="Distance (cm)" value={r.cm} onChangeText={(v) => set(r.key, { cm: v })} keyboardType="decimal-pad" inputMode="decimal" style={{ flex: 1 }} />
              <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${name}`} onPress={() => { setError(null); setRows(rows.filter((x) => x.key !== r.key)); }}
                style={{ width: 44, height: 50, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="trash-outline" size={20} color={t.critical} />
              </Pressable>
            </View>
            <Button kind="secondary" label={live === null ? 'Use current' : `Use current: ${cm(live)}`} hint={`Use current distance for ${name}`} disabled={live === null}
              onPress={() => live !== null && set(r.key, { cm: (live / 10).toFixed(1) })} />
          </Card>
        );
      })}
      <Button kind="secondary" icon="add" label="Add row" disabled={rows.length >= 10}
        onPress={() => setRows([...rows, { key: Math.max(-1, ...rows.map((r) => r.key)) + 1, g: '', cm: '' }])} />
      <Txt size="small" soft>Enter the total food in the jar, not the amount you added. The heaviest row counts as 100%.</Txt>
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
