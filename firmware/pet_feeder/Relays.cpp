#include "Relays.h"
#include "Sensors.h"
#include "Settings.h"
#include "config.h"
#include <driver/gpio.h>

namespace Relays {
static bool refilling = false, fault = false, cool = false;
static unsigned long refillSince = 0;

static void set(int pin, bool on) { digitalWrite(pin, on ? LOW : HIGH); }

void begin() {
  for (int pin : {PIN_RELAY_WATER, PIN_RELAY_COOLING}) {
    // Off (HIGH) before the pin becomes an output, so the relay does not click on at power-up.
    // digitalWrite() ignores a pin that is not an output yet, so this uses the ESP-IDF call.
    gpio_set_level((gpio_num_t)pin, 1);
    pinMode(pin, OUTPUT);
    digitalWrite(pin, HIGH);
  }
}

static void refillLoop() {
  const FeederConfig& c = Settings::config;
  const WaterLevel& w = Sensors::water;
  if (w.ok && w.pct >= c.refillStopPct) { refilling = false; fault = false; }
  else if (!w.ok || !c.refillEnabled) refilling = false;
  else if (refilling && millis() - refillSince > c.refillMaxSec * 1000UL) {
    // Still not full after the time limit: a leak, an empty tank or a bad sensor. Stay off.
    refilling = false;
    fault = true;
  } else if (!refilling && !fault && w.pct < c.refillStartPct) {
    refilling = true;
    refillSince = millis();
  }
  set(PIN_RELAY_WATER, refilling);
}

static void coolingLoop() {
  float t = Sensors::temperature, target = Settings::config.targetTempC;
  if (isnan(t) || t <= target - 0.5f) cool = false;
  else if (t > target) cool = true;
  set(PIN_RELAY_COOLING, cool);
}

void loop() { refillLoop(); coolingLoop(); }
const char* refill() { return fault ? "fault" : refilling ? "on" : "off"; }
bool cooling() { return cool; }
void resetRefill() { fault = false; }
}
