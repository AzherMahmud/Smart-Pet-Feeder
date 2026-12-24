import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import Svg, { Circle, Line, Path, Text as SvgText } from 'react-native-svg';
import { Card, Txt } from '@/components/ui';
import { useTheme } from '@/lib/theme';

export interface Point { at: number; value: number | null }

const HEIGHT = 170, LEFT = 46, RIGHT = 14, TOP = 12, BOTTOM = 26;

/** Round tick values that cover the data. */
function ticks(min: number, max: number): number[] {
  const span = max - min || 1;
  const raw = span / 3, power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * power).find((x) => x >= raw)!;
  const first = Math.floor(min / step) * step;
  return Array.from({ length: Math.ceil((max - first) / step) + 1 }, (_, i) => first + i * step);
}

/** One measurement over time. Drag across it to read values, or open the table. */
export function TrendChart({ title, unit, color, points, from, to, gapMs, zeroBased, fixedMax, format }: {
  title: string; unit: string; color: string; points: Point[]; from: number; to: number;
  gapMs: number; zeroBased?: boolean; fixedMax?: number; format: (at: number) => string;
}) {
  const t = useTheme();
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const data = useMemo(() => points.filter((p): p is { at: number; value: number } => p.value !== null), [points]);

  if (!data.length) {
    return <Card><Txt size="heading">{title}</Txt><Txt size="small" soft>No readings in this period.</Txt></Card>;
  }
  const values = data.map((p) => p.value);
  const marks = ticks(zeroBased ? 0 : Math.min(...values), fixedMax ?? Math.max(...values, zeroBased ? 1 : -Infinity));
  const [lo, hi] = [marks[0], marks[marks.length - 1]];
  const x = (at: number) => LEFT + ((at - from) / (to - from)) * (width - LEFT - RIGHT);
  const y = (v: number) => TOP + (1 - (v - lo) / (hi - lo || 1)) * (HEIGHT - TOP - BOTTOM);
  // A gap in the data stays a gap in the line, so an offline period is not drawn as if measured.
  const path = data.map((p, i) => `${i && p.at - data[i - 1].at <= gapMs ? 'L' : 'M'}${x(p.at).toFixed(1)} ${y(p.value).toFixed(1)}`).join(' ');
  const last = data[data.length - 1];
  const shown = picked !== null && picked < data.length ? data[picked] : last;
  const text = (v: number) => `${Math.abs(v) < 100 && v % 1 ? v.toFixed(1) : Math.round(v).toLocaleString()} ${unit}`;

  const pick = (px: number) => {
    const at = from + ((px - LEFT) / (width - LEFT - RIGHT)) * (to - from);
    let best = 0;
    data.forEach((p, i) => { if (Math.abs(p.at - at) < Math.abs(data[best].at - at)) best = i; });
    setPicked(best);
  };
  const hover = { onPointerMove: (e: any) => pick(e.nativeEvent.offsetX), onPointerLeave: () => setPicked(null) };

  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Txt size="heading">{title}</Txt>
          <Txt size="small" soft>{picked === null ? 'Latest' : ''} {format(shown.at)}</Txt>
        </View>
        <Txt size="title" style={{ fontVariant: ['tabular-nums'] }}>{text(shown.value)}</Txt>
      </View>
      <View
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height: HEIGHT }} {...hover}
        onStartShouldSetResponder={() => true} onResponderGrant={(e) => pick(e.nativeEvent.locationX)}
        onResponderMove={(e) => pick(e.nativeEvent.locationX)} onResponderRelease={() => setPicked(null)} onResponderTerminate={() => setPicked(null)}
        accessibilityLabel={`${title}: latest ${text(last.value)}, lowest ${text(Math.min(...values))}, highest ${text(Math.max(...values))}`}>
        {width > 0 && (
          <Svg width={width} height={HEIGHT} pointerEvents="none">
            {marks.map((m) => <Line key={m} x1={LEFT} x2={width - RIGHT} y1={y(m)} y2={y(m)} stroke={t.line} strokeWidth={1} />)}
            {marks.map((m) => <SvgText key={`t${m}`} x={LEFT - 8} y={y(m) + 4} fontSize={11} fill={t.soft} textAnchor="end">{Number(m.toFixed(2)).toLocaleString()}</SvgText>)}
            <SvgText x={LEFT} y={HEIGHT - 6} fontSize={11} fill={t.soft}>{format(from)}</SvgText>
            <SvgText x={width - RIGHT} y={HEIGHT - 6} fontSize={11} fill={t.soft} textAnchor="end">Now</SvgText>
            <Path d={path} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            {picked !== null && <Line x1={x(shown.at)} x2={x(shown.at)} y1={TOP} y2={HEIGHT - BOTTOM} stroke={t.soft} strokeWidth={1} />}
            <Circle cx={x(shown.at)} cy={y(shown.value)} r={5} fill={color} stroke={t.card} strokeWidth={2} />
          </Svg>
        )}
      </View>
      <Pressable accessibilityRole="button" onPress={() => setTable(!table)} hitSlop={10}>
        <Txt size="small" bold color={t.primary}>{table ? 'Hide table' : 'Show table'}</Txt>
      </Pressable>
      {table && [...data].reverse().slice(0, 30).map((p) => (
        <View key={p.at} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Txt size="small" soft>{format(p.at)}</Txt>
          <Txt size="small" style={{ fontVariant: ['tabular-nums'] }}>{text(p.value)}</Txt>
        </View>
      ))}
    </Card>
  );
}
