import type { Db } from './db.ts';

/**
 * Food served into the tray. There is no sensor there: each event holds the jar's weight
 * before and after the gate opened, and the drop between them is what fell into the tray.
 */
export interface Served { day: string; todayG: number; totalG: number; lastG: number | null; lastAt: Date | null }

// A jar that got heavier was refilled during the feed, which must not count as negative food.
// NULL when either weight is unknown. (GREATEST alone would skip the NULL and give 0.)
const AMOUNT = '(CASE WHEN jar_before_g - jar_after_g < 0 THEN 0 ELSE jar_before_g - jar_after_g END)';
/** The calendar day of a time, in a time zone given as minutes from UTC. */
const day = (time: string, offset: string) => `to_char(${time} AT TIME ZONE 'UTC' + make_interval(mins => ${offset}::int), 'YYYY-MM-DD')`;

export async function served(db: Db, id: string, tzOffsetMin: number): Promise<Served> {
  const { rows: [r] } = await db.query(
    `SELECT ${day('now()', '$2')} AS day,
            COALESCE(sum(${AMOUNT}) FILTER (WHERE ${day('at', '$2')} = ${day('now()', '$2')}), 0)::float8 AS "todayG",
            COALESCE(sum(${AMOUNT}), 0)::float8 AS "totalG"
     FROM feed_events WHERE device_id = $1`, [id, tzOffsetMin]);
  const { rows: [last] } = await db.query(
    `SELECT ${AMOUNT}::float8 AS g, at FROM feed_events
     WHERE device_id = $1 AND result IN ('done', 'done_unchecked', 'stuck') ORDER BY at DESC LIMIT 1`, [id]);
  return { ...r, lastG: last?.g ?? null, lastAt: last?.at ?? null };
}

/** Totals for each of the last `days` calendar days on which the gate opened, newest first. */
export async function servedPerDay(db: Db, id: string, tzOffsetMin: number, days: number) {
  const { rows } = await db.query(
    `SELECT ${day('at', '$2')} AS day, COALESCE(sum(${AMOUNT}), 0)::float8 AS g, count(*)::int AS feeds
     FROM feed_events WHERE device_id = $1 AND result IN ('done', 'done_unchecked', 'stuck')
       AND ${day('at', '$2')} > ${day("(now() - make_interval(days => $3::int))", '$2')}
     GROUP BY 1 ORDER BY 1 DESC`, [id, tzOffsetMin, days]);
  return rows;
}
