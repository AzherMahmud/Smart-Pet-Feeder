#pragma once
#include <Arduino.h>

struct FeedEvent {
  String id;
  uint32_t at;
  const char* trigger; // "A", "B", "C", "interval" or "manual"
  const char* result;  // "done", "done_unchecked", "jar_empty", "tray_full" or "no_reading"
  float before, after; // jar grams, NAN when unknown
};

/** The servo gate, the feeding rules, the feed times and the buzzer. */
namespace Feeder {
  void begin();
  void loop();
  bool feeding();
  bool shaking();       // the servo is moving food right now
  const char* gate();   // "closed", "open" or "feeding"
  const char* status(); // short text for the LCD and the app

  /** Returns nullptr if feeding started, otherwise the reason it did not. */
  const char* feed(const char* trigger);
  bool openGate();      // false while feeding
  bool closeGate();
  void beep(int times, int ms);

  uint32_t now();       // UTC seconds, or 0 while the time is unknown

  // Feed events wait here until the server confirms them.
  int eventCount();
  const FeedEvent& event(int i);
  void removeEvent(const String& id);
}
