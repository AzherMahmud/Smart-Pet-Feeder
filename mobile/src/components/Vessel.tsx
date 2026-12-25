import { useId } from 'react';
import Svg, { ClipPath, Defs, G, Line, Path, Rect } from 'react-native-svg';
import { useTheme } from '@/lib/theme';

type Kind = 'jar' | 'tray' | 'water';

// Outlines in a 100 x 100 box, plus the top and bottom of the part that can fill up.
const SHAPES: Record<Kind, { path: string; top: number; bottom: number }> = {
  jar: { path: 'M26 20 H74 V26 Q86 30 86 42 V84 Q86 94 76 94 H24 Q14 94 14 84 V42 Q14 30 26 26 Z', top: 26, bottom: 94 },
  tray: { path: 'M5 44 H95 L85 86 Q83 92 76 92 H24 Q17 92 15 86 Z', top: 46, bottom: 92 },
  water: { path: 'M10 34 H90 V82 Q90 92 80 92 H20 Q10 92 10 82 Z', top: 38, bottom: 92 },
};

/** The container itself, filled to its measured level. A dashed outline means "unknown". */
/** The tray sensor only tells food or no food, so this shows a full or an empty tray, never a level. */
export function Tray({ food, size = 96 }: { food: boolean | null; size?: number }) {
  const t = useTheme();
  const { path } = SHAPES.tray;
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" accessibilityLabel={food === null ? 'Tray unknown' : food ? 'Food in the tray' : 'Tray empty'}>
      {food && <Path d="M14 46 Q22 30 34 35 Q42 22 53 30 Q66 24 71 35 Q82 32 87 46 Z" fill={t.tray} />}
      <Path d={path} fill={food ? t.tray : t.sunken} stroke={t.soft} strokeWidth={2.5} strokeLinejoin="round" strokeDasharray={food === null ? '5 4' : undefined} />
    </Svg>
  );
}

export function Vessel({ kind, pct, lowPct, size = 96 }: { kind: Kind; pct: number | null; lowPct: number; size?: number }) {
  const t = useTheme();
  const { path, top, bottom } = SHAPES[kind];
  const y = (p: number) => bottom - ((bottom - top) * Math.max(0, Math.min(100, p))) / 100;
  const id = useId(); // unique, because several screens can be mounted at once
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" accessibilityLabel={pct === null ? 'Level unknown' : `${Math.round(pct)} percent full`}>
      <Defs><ClipPath id={id}><Path d={path} /></ClipPath></Defs>
      <G clipPath={`url(#${id})`}>
        <Rect x={0} y={0} width={100} height={100} fill={t.sunken} />
        {pct !== null && <Rect x={0} y={y(pct)} width={100} height={100 - y(pct)} fill={t[kind]} />}
        {pct !== null && <Line x1={0} x2={100} y1={y(lowPct)} y2={y(lowPct)} stroke={t.ink} strokeOpacity={0.45} strokeWidth={1.2} strokeDasharray="4 3" />}
      </G>
      <Path d={path} fill="none" stroke={t.soft} strokeWidth={2.5} strokeLinejoin="round" strokeDasharray={pct === null ? '5 4' : undefined} />
      {kind === 'jar' && <Rect x={22} y={9} width={56} height={11} rx={4} fill={t.soft} />}
    </Svg>
  );
}
