# Smart Pet Feeder: project context

Sections 1 to 9 describe the **original** system as it was before the rebuild, taken
from reading its source. Section 10 describes the new design. The original files are
kept unmodified in `legacy/` and in the first git commit.

## 1. Original architecture

```
Android app (MIT App Inventor) <--MQTT--> broker.emqx.io:1883 <--MQTT--> ESP32
```

- No server, database, user accounts or authentication.
- The Neon PostgreSQL database supplied for the rebuild was empty when analyzed.

## 2. Original features

- Three daily feed times (slots A, B, C), set from the keypad or the app.
- Interval ("auto") feeding every N minutes, set from the keypad or the app.
- Food jar and food tray shown as Available / Empty.
- Water shown as Available / Empty, with automatic refill through a relay.
- Temperature reading, and a relay that switches on above a set temperature.
- Status text, for example `Feeding Food`, `Jar Empty`, `Tray Has Food`.
- 16x2 LCD showing the clock, interval, set temperature and slots. Buzzer feedback.

The original had **no door** and no open/close command in either the app or the firmware. The
only moving part is the servo that releases food.

## 3. Original hardware

- GPIO 4: buzzer
- GPIO 13, 12, 14, 27 (rows) and 26, 25, 33, 32 (columns): 4x4 keypad
- GPIO 15: feeder servo, 40 degrees closed and 70 degrees open
- GPIO 16: water relay, active LOW
- GPIO 17: temperature relay, active LOW
- GPIO 18: jar food sensor (digital, LOW = empty)
- GPIO 19: tray food sensor (digital, LOW = empty)
- GPIO 23: DHT11
- GPIO 34: water sensor (analog; the code comment calls it a soil sensor), below 3500 = water present
- I2C, default pins 21/22: LCD at address 0x27

## 4. Original firmware logic

File: `pet_feeder_iot_code_04.ino`

- `setup()` joins a hard-coded Wi-Fi network (waits forever), syncs NTP at UTC+6, connects MQTT.
- `loop()` runs about once a second: MQTT, water relay, temperature relay, clock, alarms, keypad, interval feed.
- Temperature relay is ON when the reading is above the set value (default 25 C).
- Water relay is ON while the sensor reads empty.
- A feed is 10 servo sweeps, 40 to 70 to 40 degrees, 1 degree per 10 ms, after 3 short beeps.
- A feed is refused when the jar is empty and skipped when the tray already has food (5 beeps).

## 5. Original mobile application

File: `pet_feeder_file.aia` (a zip; one screen, `Screen1`, plus the UrsAI2MQTT extension)

- `mqtt_button` connects/disconnects; `Clock1` also reconnects on a timer.
- `TextBox1` + `Set` publishes whatever was typed, so the user had to know the command codes.
- Buttons A, B, C clear that slot. `Turn OFF Auto Feed` sends `D`.
- Read-only values: Food Jar, Food Tray, Water, Temperature, Status.
- Hidden leftovers from another project: `Unit` (kwh) and `Tk` fields.

## 6. Original communication

MQTT, no TLS, no password, client ID `Feeder992025`.

- `Feeder992025Pub`, ESP32 to app, about every second: `jar,tray,temperature,water,status`
- `Feeder992025Sub`, app to ESP32:
  - `A0830` set slot A to 08:30 (also B, C)
  - `A` clear slot A
  - `D15` interval of 15 minutes, `D` turn interval off
  - `T30` set temperature to 30

## 7. Original APIs, database and data models

None. Slots, interval and set temperature lived only in ESP32 memory.

## 8. Important original files

- `legacy/pet_feeder_file.aia`: the whole App Inventor app
- `legacy/pet_feeder_iot_code_04/pet_feeder_iot_code_04.ino`: the whole firmware

## 9. Limitations and problems found

- Anyone who knows the topic names can read and control the feeder.
- Fixed client ID and topics: a second ESP32 would disconnect the first.
- Schedules, interval and set temperature are lost on every restart.
- Feeding stops when Wi-Fi or MQTT is down, because reconnecting blocks the loop.
- A slot only fires when the loop happens to run at second 0; with `delay(1000)` it can be missed.
- Keypad entry blocks everything, including feeding and the relays.
- The refill relay has no time limit, so a failed sensor can cause a flood.
- Food and water are yes/no only.
- Wi-Fi credentials are compiled into the firmware.

## 10. New architecture

```
Expo app  <--HTTPS + WebSocket-->  Node server  <--WebSocket-->  many ESP32s
                                        |
                                  Neon PostgreSQL
```

- `server/`: Node + TypeScript. The only component that holds the database password.
- `firmware/pet_feeder/`: PlatformIO project, Arduino framework.
- `mobile/`: React Native, Expo, TypeScript.

### Decisions, and assumptions still to be confirmed by the owner

- **The owner's original sketch is the base of the firmware** (`main.cpp`). Its pins, sensors,
  relay rules, feeding steps and LCD screens stay as they were. Do not restructure it. Decided by the owner:
  keypad removed, MQTT replaced by the Render server, ultrasonic over the jar, button opens setup,
  and a new feeder opens its own setup Wi-Fi by itself (the old fixed Wi-Fi `pet` is gone).
- The cage door is a second servo on GPIO 5 (D5), confirmed by the owner. It is separate from the food gate
  on GPIO 15 and never closes by itself. Its default angles (0/90) are not measured.
- App commands go over the app's open WebSocket and use no database query. Never resend one
  automatically: it could feed twice.
- The sensor on GPIO 34 still starts the water pump. The new one on GPIO 32 shows the level and stops
  the pump at 80%; it may run again below 70%.
- New pins: jar ultrasonic 25 (trig) / 26 (echo), water 32, setup
  button 33 to GND.
- 5V HC-SR04 echo outputs need a voltage divider down to 3.3V.
- Food weight is interpolated from known-weight calibration points entered in the app.
  Until a container has at least two points it reports "not calibrated", never a guess.
- Schedules and settings are saved on the ESP32, so feeding continues without internet.
  The ESP32 has no battery clock: after a power cut it needs internet once to learn the time.
- Water calibration defaults are the owner's measured values: 400, 1400, 1950, 2020, 2175.

### How the parts work together

- **Key:** `PF-<device id>-<32 random characters>`. The server stores only a SHA-256 hash.
  The first ESP32 chip to use a key owns it; another chip with the same key is refused.
- **Device messages** (`/ws/device`, JSON): the ESP32 sends `hello`, `tele` every 2 s, `feed`,
  `cfgAck`, `cmdAck`. The server sends `welcome`, `cfg`, `cmd`, `ack`, `denied`.
  Schema: `server/src/protocol.ts`.
- **Settings** have a revision number. Changes made while a feeder is offline are delivered
  when it reconnects. Schema and limits: `server/src/deviceConfig.ts`.
- **App messages** (`/ws/app`): the app sends its session token, then receives live updates.
- **History** is one sample every 15 minutes, kept for 90 days.
- **Alerts** need 3 matching readings in a row to open or close.

### One sensor, two values

The ultrasonic sensor over the jar is the only one that measures grams. The original sensors on
18 (jar) and 19 (tray) say only "Available" or "Empty", and still decide whether a feed runs.

- **Remaining stock:** distance turned into grams with the calibration rows, all the time.
- **Food dispensed:** jar weight before the gate opens, minus its weight after the gate closes
  and the food has settled (4.5 s). This covers feeds and opening the gate by hand. The ESP32
  sends both weights in the `feed` message and `server/src/served.ts` adds up the drops.
- Changes while the gate is closed only change the stock: refilling is not negative food, and
  scooping food out by hand is not a serving.
- Accuracy: 1 mm is about 6 g in this jar, so small portions are rough.

### Feeding rules

- Jar empty: never feeds, and raises an alert.
- Tray has food: feed times and repeat feeding skip; "Feed now" still works.
- A feed time starts in the first 20 seconds of its minute (the original needed second 0 exactly,
  which "Feed now" or a slow loop could miss) and is saved, so a restart cannot feed twice.
- The gate closes by itself 10 seconds after "Open".
- Daily limit: the ESP32 counts all food served today and skips automatic feeds once the limit is reached.
  A feed it could not measure counts as the last known portion.
- A feed that lowers the jar by less than 5 g is "stuck": the buzzer sounds and the app shows an alert
  until a later feed works.

### Source map

- `server/src/app.ts` API routes; `hub.ts` live connections; `alerts.ts` alert rules;
  `secrets.ts` hashing and keys; `served.ts` food dispensed; `schema.sql` tables; `test/` tests; `tools/simulator.ts` fake feeder
- `firmware/pet_feeder/platformio.ini` board and libraries; `src/config.h` pins; `main.cpp` the original
  sketch; `Sensors` food and water level; `FeedLog` food served; `SetupButton`; `Portal` setup page; `Cloud` server link; `Settings` flash storage
- `mobile/src/app` screens; `mobile/src/lib` data and connection; `mobile/src/components` shared UI

### Known limits

- The grams in the tray are not measured, so food eaten or left over is unknown.
- As in the original, the feeder waits for Wi-Fi when it starts. Without it, no feeds run.
- If the water level sensor gives no reading, nothing but the original sensor stops the pump.
- Feeds made without internet wait in the ESP32's memory (the last 10). A power cut before it
  reconnects loses them, and the dispensed total then misses them.
- Wi-Fi details and the key are stored unencrypted in the ESP32's flash. Someone holding the
  board could read them. Encrypting requires permanently changing the chip (eFuses).
- The server address (Render, `https://`) is built into the app (`mobile/src/lib/api.ts`) and the
  firmware (`config.h`). Changing it means a new app build and flashing every feeder.
- No password reset by email and no phone push notifications yet.
