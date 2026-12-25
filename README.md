# Smart Pet Feeder

- `server/`: API and live connections, stores data in Neon
- `firmware/pet_feeder/`: ESP32 firmware, a PlatformIO project
- `mobile/`: Expo app
- `legacy/`: the original app and firmware, unchanged
- `current_esp32_features.md`: what the feeder can do
- `context.md`: how everything works, and why

## 1. The server

The server runs on Render at `https://smart-pet-feeder-65cc.onrender.com`. The app and the ESP32 have
this address built in. If it ever changes, update `SERVER` in `mobile/src/lib/api.ts` and
`SERVER_URL` in `firmware/pet_feeder/src/config.h`, then rebuild the app and flash the feeder.

To run a server on your PC for development:

Needs Node 24.7 or newer.

```
cd server
npm install
npm start
```

`server/.env` holds the Neon connection string (see `.env.example`). The server prints its
address, for example `http://192.168.1.10:8080`. If phones cannot reach it, allow Node.js
through Windows Firewall for private networks.

## 2. Open the app

```
cd mobile
npm install
npx expo start
```

Scan the code with Expo Go on a phone on the same Wi-Fi and create an account. To use a server
on your PC, copy `.env.example` to `.env` and set its address there.

**Expo Go says "Something went wrong"?** Windows is usually blocking the phone, because the
network is set to Public. Open PowerShell as administrator, run this, then scan again:

```
Set-NetConnectionProfile -InterfaceAlias "Ethernet" -NetworkCategory Private
```

Only do this on your own home network. If it still fails, update Expo Go: it must support
Expo SDK 58.

## 3. Wire the ESP32

Remove the keypad. Everything else stays where it was: buzzer 4, servo 15, water relay 16,
cooling relay 17, food jar sensor 18, food tray sensor 19, LCD 21/22, DHT11 23, water tank
sensor 34.

New parts, on pins the keypad used (`firmware/pet_feeder/src/config.h`):

- Ultrasonic over the food jar: TRIG 25, ECHO 26
- Water level sensor: 32
- Setup button: between 33 and GND

**A 5V HC-SR04 sends 5V on ECHO, which can damage the ESP32.** Put a voltage divider on the
ECHO wire: ECHO, then 1 kΩ, then the ESP32 pin, and 2 kΩ from that pin to GND.

## 4. Flash the ESP32

In VS Code, install the **PlatformIO IDE** extension, then use **File > Open Folder** to open
`firmware/pet_feeder` itself, not the whole project. Connect the ESP32 by USB and use the
buttons in the bottom bar: **Build** (tick), **Upload** (arrow), **Serial Monitor** (plug).
`platformio.ini` sets the board, the libraries and their versions, so nothing else needs
installing. The first build takes several minutes.

If the upload stops at "Connecting...", hold the BOOT button on the ESP32 until it starts.

**Water pump:** it starts when the sensor on pin 34 reads empty and stops when the level sensor on
pin 32 reaches 80%. If the level sensor is unplugged, that stop does not work, so watch the first run.

**Fixed Wi-Fi (optional):** before uploading, fill in `WIFI_SSID` and `WIFI_PASSWORD` in
`firmware/pet_feeder/src/wifi_config.h` (copy `wifi_config.example.h` if it is missing). With
`FEEDER_KEY` filled in too, the feeder connects without the setup page. Git ignores this file.

## 5. Connect a feeder

1. In the app, tap **Add feeder**, name it, and generate the key.
2. A new feeder opens its own Wi-Fi by itself, and so does one that cannot find the saved Wi-Fi for
   30 seconds at startup. At any other time, hold the button for 3 seconds.
3. Join the Wi-Fi network shown on the LCD, using the password shown there.
4. Open `http://192.168.4.1`, choose your Wi-Fi, enter its password and the key, then
   tap **Check and connect**. The page shows each step. When the app is found, the feeder closes
   its own Wi-Fi and starts working.
5. In the app, open **Edit calibration** for the jar and correct the two estimated rows: the
   empty distance (0 g) and the full weight. The food dispensed is worked out from
   these rows, so wrong rows give wrong portions.

## Testing without hardware

```
cd server
npm test
npm run simulate -- <secret key>
```
