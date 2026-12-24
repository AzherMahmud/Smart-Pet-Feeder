#pragma once

/** Water refill and cooling. */
namespace Relays {
  void begin();
  void loop();
  const char* refill(); // "off", "on" or "fault"
  bool cooling();
  void resetRefill();   // try again after a fault
}
