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

There is **no door** and no open/close command in either the app or the firmware. The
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
- `firmware/pet_feeder/`: modular Arduino sketch.
- `mobile/`: React Native, Expo, TypeScript.

### Decisions, and assumptions still to be confirmed by the owner

- "Door open/close" means the servo food gate (40/70 degrees). **Assumed.**
- The new water sensor on GPIO 32 replaces the one on GPIO 34 and controls refill. **Assumed.**
- New pins: jar ultrasonic 25 (trig) / 26 (echo), tray ultrasonic 27 / 14, water 32, setup
  button 33 to GND. **Proposed, check against the wiring.**
- 5V HC-SR04 echo outputs need a voltage divider down to 3.3V.
- Food weight is interpolated from known-weight calibration points entered in the app.
  Until a container has at least two points it reports "not calibrated", never a guess.
- Schedules and settings are saved on the ESP32, so feeding continues without internet.
  The ESP32 has no battery clock: after a power cut it needs internet once to learn the time.
- Water calibration defaults are the owner's measured values: 400, 1400, 1950, 2020, 2175.

### Implementation order

1. Preserve and document. 2. Server and database. 3. Firmware. 4. Setup portal.
5. Mobile app. 6. End-to-end test with a simulated device, then real hardware.
