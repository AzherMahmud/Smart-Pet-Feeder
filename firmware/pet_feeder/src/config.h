#pragma once
// Settings for the parts added to the original sketch. Its own pins are still in main.cpp.

// Fixed Wi-Fi and key are set in wifi_config.h.
#if __has_include("wifi_config.h")
#include "wifi_config.h"
#else
#include "wifi_config.example.h"
#endif

#define FIRMWARE_VERSION "3.4.0"

// These pins were used by the keypad (13, 12, 14 and 27 are still free).
// A 5V HC-SR04 needs a voltage divider on ECHO: the ESP32 accepts 3.3V at most.
constexpr int PIN_JAR_TRIG = 25;
constexpr int PIN_JAR_ECHO = 26;
constexpr int PIN_WATER = 32;         // must be an ADC1 pin (32-39): ADC2 stops working with Wi-Fi
constexpr int PIN_DOOR = 5;           // cage door servo (D5)
constexpr int PIN_BUTTON = 33;        // button between this pin and GND

constexpr unsigned long BUTTON_HOLD_MS = 3000;
constexpr unsigned long GATE_MAX_OPEN_MS = 10000; // the gate closes itself, so the jar cannot empty out
// The pump stops at the first level, and may run again once the water is below the second.
constexpr int PUMP_STOP_PCT = 80;
constexpr int PUMP_AGAIN_PCT = 70;
constexpr float STUCK_GRAMS = 5; // a feed that lowers the jar by less than this counts as stuck
constexpr unsigned long WIFI_WAIT_MS = 30000; // at startup, then the setup Wi-Fi opens by itself
constexpr unsigned long PORTAL_IDLE_MS = 5 * 60 * 1000UL;

// The server every feeder connects to. The app uses the same one (mobile/src/lib/api.ts).
#define SERVER_URL "https://smart-pet-feeder-65cc.onrender.com"
