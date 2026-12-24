#pragma once
#include <Arduino.h>

/**
 * The connection to the server. It runs in its own task, because connecting can block for
 * seconds and must never delay feeding or keep the water relay on.
 */
namespace Cloud {
  enum class State { Idle, Connecting, Online, Refused };

  void begin();
  void configure(const String& server, const String& key); // reconnects with these
  void loop();                                              // handles messages; call from loop()
  State state();
  String statusText();
  bool validServer(const String& address);
  bool validKey(const String& key);
}
