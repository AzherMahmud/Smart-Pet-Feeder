import { z } from 'zod';

/** Messages the ESP32 sends. Anything that does not match is ignored. */
const num = z.number().nullable();
const level = z.object({ mm: num, g: num, pct: num, st: z.enum(['ok', 'uncal', 'fault']) });

export const telemetrySchema = z.object({
  jar: level,
  water: z.object({ raw: z.number(), pct: num, st: z.enum(['ok', 'fault']) }),
  temp: num,
  gate: z.enum(['closed', 'open', 'feeding']),
  // The cage door, on its own servo. null: never used yet. Missing: firmware older than 3.4.
  door: z.enum(['open', 'closed']).nullable().optional(),
  // The feeder's original on/off sensors: food in the jar, food in the tray, water in the tank.
  jarFood: z.boolean(),
  trayFood: z.boolean(),
  tank: z.boolean(),
  refill: z.enum(['off', 'on']),
  cooling: z.boolean(),
  clock: z.boolean(),
  status: z.string().max(80),
  rssi: z.number(),
  ip: z.string().max(45),
  ssid: z.string().max(32),
  up: z.number(),
});
export type Telemetry = z.infer<typeof telemetrySchema>;

export const helloSchema = z.object({
  t: z.literal('hello'),
  key: z.string().max(100),
  hw: z.string().min(4).max(40),
  fw: z.string().max(20),
  rev: z.int(),
});

export const deviceMessage = z.discriminatedUnion('t', [
  telemetrySchema.extend({ t: z.literal('tele') }),
  z.object({
    t: z.literal('feed'),
    id: z.string().min(1).max(40),
    at: z.number(),
    trigger: z.enum(['A', 'B', 'C', 'interval', 'manual', 'gate']),
    result: z.enum(['done', 'done_unchecked', 'stuck', 'limit', 'jar_empty', 'tray_full', 'no_reading']),
    before: num,
    after: num,
  }),
  z.object({ t: z.literal('cfgAck'), rev: z.int() }),
  z.object({ t: z.literal('cmdAck'), id: z.string().max(40), ok: z.boolean(), msg: z.string().max(100) }),
]);
export type FeedMessage = Extract<z.infer<typeof deviceMessage>, { t: 'feed' }>;

export const COMMANDS = ['feed', 'gate_open', 'gate_close', 'door_open', 'door_close', 'beep'] as const;

/** A command from the app, sent over its live connection. */
export const appCommand = z.object({
  t: z.literal('cmd'), rid: z.string().min(1).max(40), id: z.string().max(40), name: z.enum(COMMANDS),
});
