CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);

-- key_hash is NULL when the device's key has been revoked.
-- hardware_id is the chip that first used the key; other chips are refused.
CREATE TABLE IF NOT EXISTS devices (
  id text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  key_hash text,
  hardware_id text,
  firmware text,
  config jsonb NOT NULL,
  config_rev integer NOT NULL DEFAULT 1,
  applied_rev integer NOT NULL DEFAULT 0,
  last_seen timestamptz,
  last_telemetry jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS devices_user ON devices(user_id);

CREATE TABLE IF NOT EXISTS readings (
  device_id text NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  at timestamptz NOT NULL DEFAULT now(),
  jar_g real,
  jar_pct real,
  tray_g real,   -- unused since the tray sensor was removed
  tray_pct real, -- unused
  water_pct real,
  temp_c real
);
CREATE INDEX IF NOT EXISTS readings_device_at ON readings(device_id, at);

-- id comes from the ESP32, so a re-sent event is stored once.
CREATE TABLE IF NOT EXISTS feed_events (
  device_id text NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  id text NOT NULL,
  at timestamptz NOT NULL,
  trigger text NOT NULL,
  result text NOT NULL,
  jar_before_g real,
  jar_after_g real,
  PRIMARY KEY (device_id, id)
);
CREATE INDEX IF NOT EXISTS feed_events_at ON feed_events(device_id, at);

CREATE TABLE IF NOT EXISTS alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id text NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  kind text NOT NULL,
  severity text NOT NULL,
  message text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  read_at timestamptz
);
CREATE INDEX IF NOT EXISTS alerts_device ON alerts(device_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS alerts_open ON alerts(device_id, kind) WHERE resolved_at IS NULL;
-- These alerts no longer exist, so an open one could never close by itself.
UPDATE alerts SET resolved_at = now() WHERE kind IN ('tray_empty', 'tray_sensor', 'refill_fault') AND resolved_at IS NULL;
