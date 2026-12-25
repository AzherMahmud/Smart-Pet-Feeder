import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Loading, Notice, Screen, Stepper, Toggle, Txt, useAction } from '@/components/ui';
import { useDevice, useDevices } from '@/lib/devices';
import { slotTime } from '@/lib/format';
import type { Device, Slot } from '@/lib/types';

export default function Feeding() {
  const d = useDevice(useLocalSearchParams<{ id: string }>().id);
  return d ? <Editor device={d} /> : <Loading />;
}

const two = (n: number) => String(n).padStart(2, '0');

function Editor({ device: d }: { device: Device }) {
  const router = useRouter();
  const { saveConfig } = useDevices();
  const { busy, error, run, setError } = useAction();
  const [slots, setSlots] = useState(d.config.schedules);
  const [interval, setIntervalMin] = useState(d.config.intervalMin);
  const [cycles, setCycles] = useState(d.config.feed.cycles);
  const [limit, setLimit] = useState(d.config.dailyLimitG);
  const edit = (i: number, change: Partial<Slot>) => setSlots(slots.map((s, j) => (i === j ? { ...s, ...change } : s)));

  const save = async () => {
    const times = slots.filter((s) => s.enabled).map(slotTime);
    if (new Set(times).size < times.length) return setError('Two feed times are the same. Change one of them.');
    if (await run('save', () => saveConfig(d.id, { schedules: slots, intervalMin: interval, dailyLimitG: limit, feed: { ...d.config.feed, cycles } }))) router.back();
  };

  return (
    <Screen footer={<View style={{ gap: 10 }}>{error && <Notice tone="critical">{error}</Notice>}<Button label="Save" onPress={save} busy={!!busy} /></View>}>
      {!d.online && <Notice tone="neutral">The feeder is offline. It will get these changes when it reconnects.</Notice>}
      {slots.map((s, i) => (
        <Card key={i} style={{ gap: 6 }}>
          <Toggle label={`Feed time ${'ABC'[i]}`} hint={s.enabled ? `Every day at ${slotTime(s)}` : 'Off'} value={s.enabled} onChange={(enabled) => edit(i, { enabled })} />
          {s.enabled && (
            <>
              <Stepper label="Hour" value={s.hour} min={0} max={23} wrap format={two} onChange={(hour) => edit(i, { hour })} />
              <Stepper label="Minute" value={s.minute} min={0} max={59} wrap format={two} onChange={(minute) => edit(i, { minute })} />
            </>
          )}
        </Card>
      ))}
      <Card style={{ gap: 6 }}>
        <Toggle label="Repeat feeding" hint="Feeds again and again after a set number of minutes, when the tray is empty." value={interval > 0} onChange={(on) => setIntervalMin(on ? 60 : 0)} />
        {interval > 0 && <Stepper label="Every" value={interval} min={5} max={1440} step={5} unit=" min" onChange={setIntervalMin} />}
      </Card>
      <Card style={{ gap: 6 }}>
        <Toggle label="Daily limit" hint="Stops feed times and repeat feeding for the rest of the day." value={limit > 0} onChange={(on) => setLimit(on ? 200 : 0)} />
        {limit > 0 && <Stepper label="Limit" value={limit} min={10} max={5000} step={10} unit=" g" onChange={setLimit} />}
        {limit > 0 && <Txt size="small" soft>Counts all food dispensed today. The feed that reaches the limit is finished, so the total can go over by up to one portion. "Feed now" always works.</Txt>}
      </Card>
      <Card style={{ gap: 6 }}>
        <Stepper label="Portion" value={cycles} min={1} max={30} unit={cycles === 1 ? ' turn' : ' turns'} onChange={setCycles} />
        <Txt size="small" soft>How many times the gate opens in one feed. More turns release more food. The original feeder used 10.</Txt>
      </Card>
    </Screen>
  );
}
