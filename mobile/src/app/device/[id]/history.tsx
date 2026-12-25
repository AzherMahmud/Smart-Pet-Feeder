import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Card, Loading, Notice, Pill, Screen, Segments, Txt } from '@/components/ui';
import { TrendChart } from '@/components/TrendChart';
import { errorText } from '@/lib/api';
import { useDevices } from '@/lib/devices';
import { grams, RESULTS, TRIGGERS } from '@/lib/format';
import { useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import type { FeedEvent, Reading, ServedDay } from '@/lib/types';

const HOUR = 3600_000;
const RANGES = { '24h': { days: 1, span: 24 * HOUR, gap: HOUR }, '7d': { days: 7, span: 7 * 24 * HOUR, gap: 5 * HOUR }, '30d': { days: 30, span: 30 * 24 * HOUR, gap: 13 * HOUR } };
type Range = keyof typeof RANGES;

export default function History() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { api } = useSession();
  const { feedVersion } = useDevices();
  const t = useTheme();
  const [range, setRange] = useState<Range>('24h');
  const [data, setData] = useState<{ range: Range; to: number; readings: Reading[]; feeds: FeedEvent[]; served: ServedDay[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    Promise.all([api<Reading[]>('GET', `/devices/${id}/readings?range=${range}`), api<FeedEvent[]>('GET', `/devices/${id}/feeds`),
      api<ServedDay[]>('GET', `/devices/${id}/served?days=${RANGES[range].days}`)])
      .then(([readings, feeds, served]) => { if (current) { setData({ range, to: Date.now(), readings, feeds, served }); setError(null); } })
      .catch((e) => { if (current) setError(errorText(e)); });
    return () => { current = false; };
  }, [api, id, range, feedVersion, attempt]);

  if (error) return <Screen><Notice tone="critical" action={{ label: 'Try again', onPress: () => setAttempt(attempt + 1) }}>{error}</Notice></Screen>;
  if (!data) return <Loading />;

  const { span, gap } = RANGES[data.range];
  const format = (at: number) => new Date(at).toLocaleString(undefined, data.range === '24h'
    ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const chart = { from: data.to - span, to: data.to, gapMs: gap, format };
  const series = (key: 'jarG' | 'waterPct' | 'tempC') => data.readings.map((r) => ({ at: Math.max(Date.parse(r.at), chart.from), value: r[key] }));

  return (
    <Screen>
      <Segments value={range} onChange={setRange} options={[{ value: '24h', label: '24 hours' }, { value: '7d', label: '7 days' }, { value: '30d', label: '30 days' }]} />
      <TrendChart title="Remaining food stock" unit="g" color={t.jar} points={series('jarG')} zeroBased {...chart} />
      <Card>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', gap: 8 }}>
          <View style={{ flexShrink: 1 }}>
            <Txt size="heading">Food dispensed</Txt>
            <Txt size="small" soft>{data.range === '24h' ? 'Today' : `Last ${RANGES[data.range].days} days`}</Txt>
          </View>
          <Txt size="title">{grams(data.served.reduce((sum, d) => sum + d.g, 0))}</Txt>
        </View>
        {data.served.map((d) => (
          <View key={d.day} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Txt size="small" soft>{new Date(`${d.day}T12:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}, {d.feeds === 1 ? '1 time' : `${d.feeds} times`}</Txt>
            <Txt size="small" style={{ fontVariant: ['tabular-nums'] }}>{grams(d.g)}</Txt>
          </View>
        ))}
      </Card>
      <TrendChart title="Water" unit="%" color={t.water} points={series('waterPct')} zeroBased fixedMax={100} {...chart} />
      <TrendChart title="Temperature" unit="°C" color={t.temp} points={series('tempC')} {...chart} />
      <Card>
        <Txt size="heading">Recent feeds</Txt>
        {data.feeds.map((f) => (
          <View key={f.id} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            <View style={{ flexShrink: 1 }}>
              <Txt bold>{TRIGGERS[f.trigger]}</Txt>
              <Txt size="small" soft>
                {new Date(f.at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                {f.beforeG !== null && f.afterG !== null && f.beforeG > f.afterG ? `, about ${grams(f.beforeG - f.afterG)}` : ''}
              </Txt>
            </View>
            <View style={{ flexShrink: 1 }}><Pill {...RESULTS[f.result]} /></View>
          </View>
        ))}
        {!data.feeds.length && <Txt size="small" soft>No feeds recorded yet.</Txt>}
      </Card>
    </Screen>
  );
}
