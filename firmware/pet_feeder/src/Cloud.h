#pragma once
#include <Arduino.h>

/**
 * The connection to the server. It runs in its own task, because connecting can block for
 * seconds and must never delay feeding or keep the water relay on.
 */
namespace Cloud {
  enum class State { Idle, Connecting, Online, Refused };

  void begin();
  void configure(const String& key); // reconnects with these
  void publish(); // send the current values now instead of within 2 seconds
  void loop();    // handles messages; call often
  State state();
  bool validKey(const String& key);
}
