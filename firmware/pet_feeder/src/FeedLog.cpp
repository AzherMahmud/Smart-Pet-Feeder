#include "FeedLog.h"
#include "Sensors.h"
#include "Settings.h"
#include "config.h"
#include <time.h>

namespace FeedLog {
static FeedEvent current, events[10];
static int total = 0;
static bool waiting = false, stuck = false, overfull = false;
static float lastPortion = 0;
static unsigned long stoppedAt = 0;

uint32_t now() {
  time_t t = time(nullptr);
  return t > 1700000000 ? (uint32_t)t : 0;
}

static float jarGrams() { return Sensors::jar.ok() ? Sensors::jar.grams : NAN; }

static void add(const char* result, float after) {
  current.result = result;
  current.after = after;
  if (total == 10) { // full: drop the oldest
    for (int i = 1; i < 10; i++) events[i - 1] = events[i];
    total--;
  }
  events[total++] = current;
}
/** Starts again from 0 on a new day in the feeder's time zone. */
static void checkDay() {
  if (!now()) return; // time unknown: keep counting on the saved day
  const uint32_t day = (now() + Settings::config.tzOffsetMin * 60) / 86400;
  if (day != Settings::served.day) Settings::served = {day, 0};
}
float today() { checkDay(); return Settings::served.grams; }
bool takeStuck() { bool s = stuck; stuck = false; return s; }

static void finish(float after) {
  waiting = false;
  const float drop = current.before - after; // NAN when either is unknown
  const bool known = !isnan(drop);
  const bool byHand = !strcmp(current.trigger, "gate");
  // Above the top calibration row the level cannot be seen dropping, and a rise is a refill.
  const bool nothing = known && !byHand && !overfull && fabsf(drop) < STUCK_GRAMS;
  if (known && !byHand && drop >= STUCK_GRAMS) lastPortion = drop;
  checkDay();
  // A feed that could not be measured counts as the last known portion.
  Settings::served.grams += known ? max(0.0f, drop) : byHand ? 0 : lastPortion;
  Settings::saveServed();
  if (nothing) stuck = true;
  add(!known ? "done_unchecked" : nothing ? "stuck" : "done", after);
}

void start(const char* trigger) {
  if (waiting) finish(NAN); // the last feed can no longer be measured
  current.id = String(esp_random(), HEX) + String(esp_random(), HEX);
  current.at = now();
  current.trigger = trigger;
  current.before = jarGrams();
  overfull = Sensors::jar.ok() && Sensors::jar.pct >= 100;
}
void stop() { waiting = true; stoppedAt = millis(); }
void skipped(const char* trigger, const char* result) { start(trigger); add(result, current.before); }
bool measuring() { return waiting; }

void loop() {
  if (!waiting) return;
  const unsigned long passed = millis() - stoppedAt;
  if (passed < 1000) Sensors::restartJar(); // wait for the food to lie still
  else if (passed >= 3600 && Sensors::jarSettled()) finish(jarGrams());
  else if (passed > 20000) finish(NAN);
}

int count() { return total; }
const FeedEvent& event(int i) { return events[i]; }
void remove(const String& id) {
  for (int i = 0; i < total; i++) {
    if (events[i].id != id) continue;
    for (int j = i + 1; j < total; j++) events[j - 1] = events[j];
    total--;
    return;
  }
}
}
