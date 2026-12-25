# Current ESP32 features

Firmware 3.4.0, in `firmware/pet_feeder`.

## Feeding

- **3 feed times (A, B, C):** each runs once a day. Set in the app.
- **Repeat feeding:** feeds every 5 to 1440 minutes. Set in the app.
- **Feed now:** feeds when you press the button in the app.
- **Open and close the gate** from the app. It closes by itself after 10 seconds.
- **Portion size:** 1 to 30 gate turns, 3 by default. Set in the app.
- **Jar empty check:** does not feed, and gives an alert.
- **Tray check:** skips feed times and repeat feeding while there is food in the tray.
- **Daily limit in grams:** stops feed times and repeat feeding for the rest of the day. "Feed now" still works. Set in the app.
- **Stuck food alert:** if the jar loses less than 5 g in a feed, the buzzer sounds, the LCD shows "Food Stuck!" and the app shows an alert.

## Cage door

- **Open and close the cage door** from the app, with its own servo. It stays open until you close it, and works during a feed too.
- **Remembers its position** after a power cut. It does not move at all until you use it the first time.
- **Open and closed angles:** 90° and 0° by default. Set in the app under Calibration.

## Food measuring

- **Remaining food stock** in grams and percent, from one ultrasonic sensor over the jar.
- **Food dispensed** at each feed, today and in total, from the drop in the jar.
- **Calibration** with up to 10 distance and weight rows. Set in the app.

## Water

- **Water level** from 0 to 100%.
- **Automatic pump:** starts when the tank sensor reads empty and stops when the water level reaches 80%. It can run again below 70%.
- **Water calibration** in 5 steps. Set in the app.

## Temperature

- **Temperature reading** from the DHT11.
- **Automatic cooling:** the cooling relay turns on above the set temperature, 25 °C by default. Set in the app.

## Connection

- **Live link to the app** through the server, with a secret key for each feeder.
- **Its own setup Wi-Fi (`PetFeeder-XXXX`):** opens by itself on a new feeder, or when the saved Wi-Fi is not found for 30 seconds at startup. Holding the button for 3 seconds also opens it.
- **Fixed Wi-Fi (optional):** set the Wi-Fi name, password and secret key in `src/wifi_config.h` before uploading.
- **Setup page at `192.168.4.1`:** choose your Wi-Fi from a list, then enter its password and the secret key. It checks the Wi-Fi, the app server and the key, then closes the setup Wi-Fi and starts the feeder.
- **Keeps running if the internet drops** after it has started. Feeds are sent to the app later (the last 10).
- **Remembers after a power cut:** feed times, all settings, Wi-Fi, and the food dispensed today.
- **Automatic clock** from the internet, with the time zone set in the app.

## Screen and sound

- **LCD:** clock, repeat interval, set temperature, feed times and feeding messages.
- **Buzzer:** feeding, skipped feed, stuck food, new settings and setup button.

## Pins

| Part | Pin |
|---|---|
| Buzzer | 4 |
| Servo (cage door) | 5 |
| Servo (food gate) | 15 |
| Water pump relay | 16 |
| Cooling relay | 17 |
| Food jar sensor (food or empty) | 18 |
| Food tray sensor (food or empty) | 19 |
| LCD | 21 (SDA), 22 (SCL) |
| DHT11 temperature | 23 |
| Ultrasonic over the jar | 25 (TRIG), 26 (ECHO) |
| Water level sensor | 32 |
| Setup button | 33 |
| Water tank sensor | 34 |

Free since the keypad was removed: 12, 13, 14, 27.

## Not available yet

- Feeding when the ESP32 starts without Wi-Fi: it waits until Wi-Fi connects.
- Weighing the food in the tray. The app shows only whether there is food in it.
- Phone notifications: alerts show inside the app.
- Firmware updates over Wi-Fi.
