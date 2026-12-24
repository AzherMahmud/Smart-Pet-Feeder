#include "SetupButton.h"
#include "Display.h"
#include "config.h"

namespace SetupButton {
static bool stable = false, lastRead = false, fired = false;
static unsigned long changedAt = 0, pressedAt = 0;

void begin() { pinMode(PIN_BUTTON, INPUT_PULLUP); }

bool longPressed() {
  bool down = digitalRead(PIN_BUTTON) == LOW;
  if (down != lastRead) { lastRead = down; changedAt = millis(); }
  if (millis() - changedAt < 40) return false; // still bouncing
  if (down != stable) {
    stable = down;
    pressedAt = millis();
    fired = false; // the button must be released before it can fire again
  }
  if (!stable || fired) return false;
  unsigned long held = millis() - pressedAt;
  if (held > 300) Display::message("WiFi setup", "Keep holding...", 300);
  if (held < BUTTON_HOLD_MS) return false;
  fired = true;
  return true;
}
}
