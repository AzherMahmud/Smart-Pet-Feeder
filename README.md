# Smart Pet Feeder

- `server/`: API and live connections, stores data in Neon
- `firmware/pet_feeder/`: ESP32 sketch
- `mobile/`: Expo app
- `legacy/`: the original app and firmware, unchanged
- `context.md`: how everything works, and why

## 1. Start the server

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

Scan the code with Expo Go on a phone on the same Wi-Fi. Enter the server address on the
login screen and create an account.

**Expo Go says "Something went wrong"?** Windows is usually blocking the phone, because the
network is set to Public. Open PowerShell as administrator, run this, then scan again:

```
Set-NetConnectionProfile -InterfaceAlias "Ethernet" -NetworkCategory Private
```

Only do this on your own home network. If it still fails, update Expo Go: it must support
Expo SDK 58.

## 3. Wire the ESP32

New connections (all pins are in `firmware/pet_feeder/config.h`):

- Jar ultrasonic: TRIG 25, ECHO 26
- Tray ultrasonic: TRIG 27, ECHO 14
- Water sensor: 32
- Setup button: between 33 and GND

**A 5V HC-SR04 sends 5V on ECHO, which can damage the ESP32.** Put a voltage divider on each
ECHO wire: ECHO, then 1 kΩ, then the ESP32 pin, and 2 kΩ from that pin to GND.

Unchanged: buzzer 4, servo 15, water relay 16, cooling relay 17, DHT11 23, LCD 21/22.
Remove the keypad, the two old food sensors (18, 19) and the old water sensor (34).

## 4. Flash the ESP32

In the Arduino IDE, install the **esp32** board package by Espressif and these libraries:
ArduinoJson, WebSockets (Markus Sattler), ESP32Servo, LiquidCrystal I2C, DHT sensor library
(Adafruit). Built with esp32 4.0.0, ArduinoJson 7.4.3, WebSockets 2.7.2, ESP32Servo 6.0.0.

Choose **ESP32 Dev Module** and set Tools > Partition Scheme to **Minimal SPIFFS (1.9MB APP)**.
The default scheme fits too, but is 98% full. Open `firmware/pet_feeder/pet_feeder.ino` and upload.

**First power-up:** disconnect the pump or its supply until the water level reads correctly.
Automatic refill is on by default and starts below 20%.

## 5. Connect a feeder

1. In the app, tap **Add feeder**, name it, and generate the key.
2. A new feeder starts in setup mode. Later, hold the button for 3 seconds.
3. Join the Wi-Fi network shown on the LCD, using the password shown there.
4. Open `http://192.168.4.1`, then enter your Wi-Fi, the key and the server address.
5. In the app, open **Edit calibration** for the jar and correct the two estimated rows: the
   empty distance (0 g) and the full weight. Calibrate the tray too; until then it shows no grams.

## Testing without hardware

```
cd server
npm test
npm run simulate -- <secret key>
```
