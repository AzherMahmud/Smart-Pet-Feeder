#include "SetupButton.h"
#include "config.h"
#include <Arduino.h>

namespace SetupButton {
static volatile unsigned long pressedAt = 0; // 0 = not pressed, or already counted
static volatile bool held = false;

static void IRAM_ATTR changed() {
  if (digitalRead(PIN_BUTTON) == LOW) { if (!pressedAt) pressedAt = millis() | 1; }
  else {
    if (pressedAt && millis() - pressedAt >= BUTTON_HOLD_MS) held = true;
    pressedAt = 0;
  }
}

void begin() {
  pinMode(PIN_BUTTON, INPUT_PULLUP);
  attachInterrupt(digitalPinToInterrupt(PIN_BUTTON), changed, CHANGE);
}

bool longPressed() {
  static bool counted = false; // this hold already opened the page
  noInterrupts();
  const unsigned long since = pressedAt;
  bool fire = held;
  held = false;
  interrupts();
  if (fire && counted) fire = false;
  if (!since) { counted = false; return fire; }
  if (!counted && millis() - since >= BUTTON_HOLD_MS) return counted = true;
  return false;
}
}
