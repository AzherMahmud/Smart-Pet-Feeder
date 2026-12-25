import { z } from 'zod';

const pct = z.number().min(0).max(100);

/** Known weights and the distance measured at each. More food means a shorter distance. */
const container = z.strictObject({
  points: z.array(z.strictObject({
    mm: z.number().min(10).max(4000),
    g: z.number().min(0).max(50_000),
  })).max(10),
  lowPct: pct,
  emptyPct: pct,
}).superRefine((c, ctx) => {
  const fail = (message: string) => ctx.addIssue({ code: 'custom', message });
  if (c.points.length === 1) fail('Calibration needs at least 2 points');
  if (c.points.length && c.points[0].g !== 0) fail('The first calibration point must be the empty container (0 g)');
  for (let i = 1; i < c.points.length; i++) {
    if (c.points[i].g <= c.points[i - 1].g) fail('Each calibration weight must be larger than the one before');
    if (c.points[i].mm >= c.points[i - 1].mm) fail('Distance must get shorter as food is added. Measure that step again');
  }
  if (c.emptyPct >= c.lowPct) fail('The empty level must be below the low level');
});

const angle = z.int().min(0).max(180);
export const defaultDoor = { closedDeg: 0, openDeg: 90 }; // not measured: the owner sets these in the app

export const configSchema = z.strictObject({
  schedules: z.array(z.strictObject({
    enabled: z.boolean(),
    hour: z.int().min(0).max(23),
    minute: z.int().min(0).max(59),
  })).length(3),
  intervalMin: z.int().min(0).max(1440),
  dailyLimitG: z.int().min(0).max(5000).default(0), // stops automatic feeds; 0 = no limit
  targetTempC: z.int().min(0).max(60),
  tzOffsetMin: z.int().min(-720).max(840),
  feed: z.strictObject({
    cycles: z.int().min(1).max(30),
    closedDeg: angle,
    openDeg: angle,
  }).refine((f) => f.closedDeg !== f.openDeg, 'Open and closed angles must differ'),
  door: z.strictObject({ closedDeg: angle, openDeg: angle })
    .refine((d) => d.closedDeg !== d.openDeg, 'Open and closed angles must differ').default(defaultDoor),
  jar: container,
  // Not strict: feeders added earlier still have refill settings here, which are dropped.
  water: z.object({
    points: z.array(z.int().min(0).max(4095)).length(5)
      .refine((p) => p.every((v, i) => i === 0 || v > p[i - 1]), 'Each water value must be larger than the one before'),
    lowPct: pct,
  }),
});

export type DeviceConfig = z.infer<typeof configSchema>;

/**
 * The owner's measurements of the food jar. Two values were not measured and are estimates,
 * continuing the line from the nearest two points: the empty distance, and the weight when full.
 */
const jarPoints = [
  { mm: 146, g: 0 }, // estimated distance
  { mm: 132, g: 100 },
  { mm: 118, g: 200 },
  { mm: 84, g: 400 },
  { mm: 49, g: 650 },
  { mm: 35, g: 750 }, // full; estimated weight
];

/** Servo angles, target temperature, UTC+6 and water points come from the original system. */
export const defaultConfig: DeviceConfig = {
  schedules: [
    { enabled: false, hour: 8, minute: 0 },
    { enabled: false, hour: 14, minute: 0 },
    { enabled: false, hour: 20, minute: 0 },
  ],
  intervalMin: 0,
  dailyLimitG: 0,
  targetTempC: 25,
  tzOffsetMin: 360,
  feed: { cycles: 3, closedDeg: 40, openDeg: 70 },
  door: defaultDoor,
  jar: { points: jarPoints, lowPct: 20, emptyPct: 5 },
  water: {
    points: [400, 1400, 1950, 2020, 2175],
    lowPct: 25,
  },
};
