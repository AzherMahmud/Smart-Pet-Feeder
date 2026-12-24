#pragma once
// Everything that depends on how the board is wired. Check this against your wiring first.

#define FIRMWARE_VERSION "2.0.0"

// Unchanged from the original feeder
constexpr int PIN_BUZZER = 4;
constexpr int PIN_SERVO = 15;
constexpr int PIN_RELAY_WATER = 16;   // active LOW
constexpr int PIN_RELAY_COOLING = 17; // active LOW
constexpr int PIN_DHT = 23;           // DHT11
constexpr int LCD_ADDRESS = 0x27;     // I2C on the default pins, SDA 21 and SCL 22

// New. These pins were used by the keypad.
// A 5V HC-SR04 needs a voltage divider on ECHO: the ESP32 accepts 3.3V at most.
constexpr int PIN_JAR_TRIG = 25;
constexpr int PIN_JAR_ECHO = 26;
constexpr int PIN_TRAY_TRIG = 27;
constexpr int PIN_TRAY_ECHO = 14;
constexpr int PIN_WATER = 32;         // must be an ADC1 pin (32-39): ADC2 stops working with Wi-Fi
constexpr int PIN_BUTTON = 33;        // button between this pin and GND

constexpr unsigned long BUTTON_HOLD_MS = 3000;
constexpr unsigned long GATE_MAX_OPEN_MS = 10000; // the gate closes itself, so the jar cannot empty out
constexpr unsigned long PORTAL_IDLE_MS = 5 * 60 * 1000UL;

// Optional: fills in the server address in the setup page, e.g. "https://feeder.example.com"
#define DEFAULT_SERVER ""
