#pragma once
#include <Arduino.h>

struct FeedEvent {
  String id;
  uint32_t at;
  const char* trigger; // "A", "B", "C", "interval", "manual" or "gate" (opened by hand)
  const char* result;  // "done", "done_unchecked", "stuck", "jar_empty", "tray_full" or "limit"
  float before, after; // jar grams, NAN when unknown. The drop is the food served.
};

/** Works out the food served from the jar's weight before and after, and keeps it for the app. */
namespace FeedLog {
  void start(const char* trigger); // call just before the gate moves
  void stop();                     // call when it has closed; the result follows about 5 s later
  void skipped(const char* trigger, const char* result);
  bool measuring();
  float today();     // grams served today
  bool takeStuck();  // true once after a feed in which no food came out
  void loop();

  uint32_t now(); // UTC seconds, or 0 while the time is unknown

  // Events wait here until the server confirms them.
  int count();
  const FeedEvent& event(int i);
  void remove(const String& id);
}
