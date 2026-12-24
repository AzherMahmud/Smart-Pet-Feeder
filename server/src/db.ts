import { readFileSync } from 'node:fs';
import pg from 'pg';

/** The small part of a database client the server needs. Tests pass an in-memory one. */
export interface Db {
  query<T = any>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  exec(sql: string): Promise<unknown>;
  close(): Promise<unknown>;
}

export function connect(url: string): Db {
  const pool = new pg.Pool({ connectionString: url, max: 5, connectionTimeoutMillis: 15_000 });
  // Neon closes idle connections when it sleeps; without a listener that would crash Node.
  pool.on('error', (e) => console.warn('Idle database connection closed:', e.message));
  return {
    query: (sql, params) => pool.query(sql, params as any[]) as any,
    exec: (sql) => pool.query(sql),
    close: () => pool.end(),
  };
}

/** Every statement in schema.sql is safe to run again. */
export const migrate = (db: Db) =>
  db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
