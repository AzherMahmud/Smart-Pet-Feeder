import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { SetupSteps } from '@/components/SetupSteps';
import { Button, Card, confirm, Field, Loading, Notice, Screen, Stepper, Toggle, Txt, useAction } from '@/components/ui';
import { useDevice, useDevices } from '@/lib/devices';
import type { Device } from '@/lib/types';

export default function Settings() {
  const d = useDevice(useLocalSearchParams<{ id: string }>().id);
  return d ? <Editor device={d} /> : <Loading />;
}

const zone = (m: number) => `UTC${m < 0 ? '−' : '+'}${Math.floor(Math.abs(m) / 60)}${m % 60 ? `:${String(Math.abs(m % 60)).padStart(2, '0')}` : ''}`;

function Editor({ device: d }: { device: Device }) {
  const router = useRouter();
  const store = useDevices();
  const { busy, error, run, setError } = useAction();
  const [name, setName] = useState(d.name);
  const [c, setC] = useState(d.config);
  const [key, setKey] = useState<string | null>(null);

  if (key) return <Screen footer={<Button label="Done" onPress={() => router.back()} />}><SetupSteps id={d.id} secret={key} /></Screen>;

  const save = async () => {
    if (!name.trim()) return setError('Enter a name');
    if (c.jar.emptyPct >= c.jar.lowPct || c.tray.emptyPct >= c.tray.lowPct) return setError('"Empty at" must be lower than "Low at".');
    if (c.water.refillStartPct >= c.water.refillStopPct) return setError('Refill must start at a lower level than it stops.');
    if (c.feed.closedDeg === c.feed.openDeg) return setError('The open and closed gate angles must differ.');
    const ok = await run('save', async () => {
      if (name.trim() !== d.name) await store.rename(d.id, name.trim());
      // Schedules and calibration have their own screens, so they are left out here.
      await store.saveConfig(d.id, {
        targetTempC: c.targetTempC, tzOffsetMin: c.tzOffsetMin,
        feed: { ...d.config.feed, closedDeg: c.feed.closedDeg, openDeg: c.feed.openDeg },
        jar: { ...c.jar, points: d.config.jar.points }, tray: { ...c.tray, points: d.config.tray.points },
        water: { ...c.water, points: d.config.water.points },
      });
    });
    if (ok) router.back();
  };
  const food = (what: 'jar' | 'tray', title: string) => (
    <Card style={{ gap: 6 }}>
      <Txt size="heading">{title} warnings</Txt>
      <Stepper label="Low at" unit="%" min={5} max={95} step={5} value={c[what].lowPct} onChange={(lowPct) => setC({ ...c, [what]: { ...c[what], lowPct } })} />
      <Stepper label="Empty at" unit="%" min={0} max={90} step={5} value={c[what].emptyPct} onChange={(emptyPct) => setC({ ...c, [what]: { ...c[what], emptyPct } })} />
    </Card>
  );
  const water = (change: Partial<typeof c.water>) => setC({ ...c, water: { ...c.water, ...change } });

  return (
    <Screen footer={<View style={{ gap: 10 }}>{error && <Notice tone="critical">{error}</Notice>}<Button label="Save" onPress={save} busy={busy === 'save'} /></View>}>
      <Card><Field label="Feeder name" value={name} onChangeText={setName} maxLength={40} /></Card>
      <Card style={{ gap: 6 }}>
        <Txt size="heading">Temperature and time</Txt>
        <Stepper label="Cool above" unit=" °C" min={0} max={60} value={c.targetTempC} onChange={(targetTempC) => setC({ ...c, targetTempC })} />
        <Stepper label="Time zone" min={-720} max={840} step={30} format={zone} value={c.tzOffsetMin} onChange={(tzOffsetMin) => setC({ ...c, tzOffsetMin })} />
      </Card>
      {food('jar', 'Food jar')}
      {food('tray', 'Food tray')}
      <Card style={{ gap: 6 }}>
        <Txt size="heading">Water</Txt>
        <Stepper label="Low at" unit="%" min={5} max={95} step={5} value={c.water.lowPct} onChange={(lowPct) => water({ lowPct })} />
        <Toggle label="Automatic refill" hint="Runs the water relay when the level drops." value={c.water.refillEnabled} onChange={(refillEnabled) => water({ refillEnabled })} />
        {c.water.refillEnabled && (
          <>
            <Stepper label="Start below" unit="%" min={5} max={90} step={5} value={c.water.refillStartPct} onChange={(refillStartPct) => water({ refillStartPct })} />
            <Stepper label="Stop at" unit="%" min={10} max={100} step={5} value={c.water.refillStopPct} onChange={(refillStopPct) => water({ refillStopPct })} />
            <Stepper label="Time limit" unit=" s" min={5} max={600} step={5} value={c.water.refillMaxSec} onChange={(refillMaxSec) => water({ refillMaxSec })} />
            <Txt size="small" soft>If the water has not reached the stop level by the time limit, the pump stops and you get an alert.</Txt>
          </>
        )}
      </Card>
      <Card style={{ gap: 6 }}>
        <Txt size="heading">Food gate</Txt>
        <Stepper label="Closed angle" unit="°" min={0} max={180} step={5} value={c.feed.closedDeg} onChange={(closedDeg) => setC({ ...c, feed: { ...c.feed, closedDeg } })} />
        <Stepper label="Open angle" unit="°" min={0} max={180} step={5} value={c.feed.openDeg} onChange={(openDeg) => setC({ ...c, feed: { ...c.feed, openDeg } })} />
      </Card>
      <Card>
        <Txt size="heading">Secret key</Txt>
        <Txt size="small" soft>{d.hasKey ? 'Create a new key if the old one was lost or shared, or if you replaced the ESP32. The old key stops working at once.' : 'This feeder has no key and cannot connect. Create one to use it again.'}</Txt>
        <Button kind="secondary" icon="key-outline" label="Create new key" busy={busy === 'key'}
          onPress={() => confirm('Create a new key?', 'The feeder disconnects until you enter the new key on its setup page.', 'Create key', () => void run('key', async () => setKey(await store.newKey(d.id))))} />
        {d.hasKey && <Button kind="danger" label="Revoke key" busy={busy === 'revoke'}
          onPress={() => confirm('Revoke this key?', 'The feeder is disconnected and cannot come back until you create a new key.', 'Revoke', () => void run('revoke', () => store.revokeKey(d.id)))} />}
      </Card>
      <Button kind="danger" icon="trash-outline" label="Remove feeder" busy={busy === 'remove'}
        onPress={() => confirm('Remove this feeder?', `"${d.name}" and all its history will be deleted. This cannot be undone.`, 'Remove', () => void run('remove', async () => {
          await store.remove(d.id);
          router.dismissTo('/');
        }))} />
    </Screen>
  );
}
