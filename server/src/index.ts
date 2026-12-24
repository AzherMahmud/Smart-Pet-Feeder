import { networkInterfaces } from 'node:os';
import { buildApp } from './app.ts';
import { connect, migrate } from './db.ts';

const { DATABASE_URL, PORT = '8080', SAMPLE_MINUTES = '15', TRUST_PROXY } = process.env;
if (!DATABASE_URL) {
  console.error('DATABASE_URL is missing. Copy .env.example to .env and fill it in.');
  process.exit(1);
}

const db = connect(DATABASE_URL);
await migrate(db);
const { app, hub } = await buildApp(db, { sampleMs: Number(SAMPLE_MINUTES) * 60_000, trustProxy: TRUST_PROXY === '1' });
await hub.start();
await app.listen({ port: Number(PORT), host: '0.0.0.0' });

const cleanUp = async () => {
  await db.query(`DELETE FROM readings WHERE at < now() - interval '90 days'`);
  await db.query(`DELETE FROM sessions WHERE expires_at < now()`);
};
cleanUp().catch(console.error);
setInterval(() => cleanUp().catch(console.error), 24 * 3600_000);

console.log(`Server running on port ${PORT}. On this network, use one of these in the app and the ESP32 portal:`);
for (const list of Object.values(networkInterfaces())) {
  for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal) console.log(`  http://${a.address}:${PORT}`);
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => { await app.close(); await db.close(); process.exit(0); });
}
