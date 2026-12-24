#pragma once
#include <Arduino.h>

/** The 16x2 LCD. Rotates through status pages; messages and setup mode take over. */
namespace Display {
  void begin();
  void loop();
  void message(const String& line1, const String& line2, unsigned long ms);
  void setup(const String& line1, const String& line2); // stays until clearSetup()
  void clearSetup();
}
