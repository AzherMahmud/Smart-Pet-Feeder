#include "Feeder.h"
#include "Display.h"
#include "Sensors.h"
#include "Settings.h"
#include "config.h"
#include <ESP32Servo.h>
#include <time.h>

namespace Feeder {
enum class Gate { Closed, Opening, Open, Closing, Feeding, Settling };

static Servo servo;
static Gate state = Gate::Closed;
static int angle, sweepsLeft = 0;
static unsigned long stepAt = 0, stateSince = 0;
static const char* statusText = "Ready";

static FeedEvent current;
static FeedEvent events[10];
static int eventTotal = 0;

// ---- Buzzer ----
static int beepsLeft = 0, beepMs = 50;
static bool buzzerOn = false;
static unsigned long beepAt = 0;

void beep(int times, int ms) { beepsLeft = times; beepMs = ms; }

static void buzzerLoop() {
  if (millis() - beepAt < (unsigned long)beepMs) return;
  if (buzzerOn) { digitalWrite(PIN_BUZZER, LOW); buzzerOn = false; beepAt = millis(); }
  else if (beepsLeft > 0) { digitalWrite(PIN_BUZZER, HIGH); buzzerOn = true; beepsLeft--; beepAt = millis(); }
}

// ---- Events ----
static void record(const char* result, float after) {
  current.result = result;
  current.after = after;
  if (eventTotal == 10) { // full: drop the oldest
    for (int i = 1; i < 10; i++) events[i - 1] = events[i];
    eventTotal--;
  }
  events[eventTotal++] = current;
}
int eventCount() { return eventTotal; }
const FeedEvent& event(int i) { return events[i]; }
void removeEvent(const String& id) {
  for (int i = 0; i < eventTotal; i++) {
    if (events[i].id != id) continue;
    for (int j = i + 1; j < eventTotal; j++) events[j - 1] = events[j];
    eventTotal--;
    return;
  }
}

// ---- Gate ----
static void setState(Gate g) { state = g; stateSince = millis(); }

/** Moves one degree every 10 ms, the original speed. True once it arrives. */
static bool moveTowards(int target) {
  if (angle == target) return true;
  if (millis() - stepAt < 10) return false;
  stepAt = millis();
  angle += target > angle ? 1 : -1;
  servo.write(angle);
  return angle == target;
}

bool feeding() { return state == Gate::Feeding || state == Gate::Settling; }
bool shaking() { return state == Gate::Feeding; }
const char* gate() { return feeding() ? "feeding" : state == Gate::Closed ? "closed" : "open"; }
const char* status() { return statusText; }

bool openGate() {
  if (feeding()) return false;
  setState(Gate::Opening);
  statusText = "Gate open";
  return true;
}
bool closeGate() {
  if (feeding()) return false;
  if (state != Gate::Closed) setState(Gate::Closing);
  return true;
}

static const char* refuse(const char* result, const char* text) {
  statusText = text;
  record(result, current.before);
  Display::message("Not feeding", text, 5000);
  beep(5, 100);
  return text;
}

const char* feed(const char* trigger) {
  if (state != Gate::Closed) return "Gate is busy";
  const FoodLevel& jar = Sensors::jar;
  const FoodLevel& tray = Sensors::tray;
  const bool manual = !strcmp(trigger, "manual"), byInterval = !strcmp(trigger, "interval");

  current.id = String(esp_random(), HEX) + String(esp_random(), HEX);
  current.at = now();
  current.trigger = trigger;
  current.before = jar.ok() ? jar.grams : NAN;

  if (jar.ok() && jar.pct <= Settings::config.jar.emptyPct) return refuse("jar_empty", "Jar empty");
  // Pressing "Feed now" is a deliberate choice, so a tray with food only blocks automatic feeds.
  if (!manual && tray.ok() && tray.pct > Settings::config.tray.emptyPct) return refuse("tray_full", "Tray has food");
  // Without a tray reading, feed times still run so the pet is not left hungry. Interval
  // feeding does not, because it repeats and could overfill the tray.
  if (byInterval && !tray.ok()) return refuse("no_reading", "No tray reading");

  sweepsLeft = Settings::config.cycles * 2;
  setState(Gate::Feeding);
  statusText = "Feeding";
  beep(3, 50);
  return nullptr;
}

static void gateLoop() {
  const FeederConfig& c = Settings::config;
  switch (state) {
    case Gate::Closed: moveTowards(c.closedDeg); break; // also follows a changed setting
    case Gate::Opening: if (moveTowards(c.openDeg)) setState(Gate::Open); break;
    case Gate::Open: if (millis() - stateSince > GATE_MAX_OPEN_MS) setState(Gate::Closing); break;
    case Gate::Closing:
      if (moveTowards(c.closedDeg)) { setState(Gate::Closed); statusText = "Gate closed"; }
      break;
    case Gate::Feeding: // even = opening, odd = closing
      if (moveTowards(sweepsLeft % 2 == 0 ? c.openDeg : c.closedDeg) && --sweepsLeft == 0) setState(Gate::Settling);
      break;
    case Gate::Settling: { // give the sensors time to measure the new level
      if (millis() - stateSince < 3000) break;
      bool checked = Sensors::jar.ok() && Sensors::tray.ok();
      record(checked ? "done" : "done_unchecked", Sensors::jar.ok() ? Sensors::jar.grams : NAN);
      statusText = "Feed done";
      setState(Gate::Closed);
      break;
    }
  }
}

// ---- Feed times ----
uint32_t now() {
  time_t t = time(nullptr);
  return t > 1700000000 ? (uint32_t)t : 0;
}

static void scheduleLoop() {
  const FeederConfig& c = Settings::config;
  static unsigned long intervalStart = millis();
  static int intervalMin = 0;
  if (c.intervalMin != intervalMin) { intervalMin = c.intervalMin; intervalStart = millis(); }
  if (state != Gate::Closed) return; // a feed that is due starts right after this one

  if (uint32_t utc = now()) {
    uint32_t minute = (utc + c.tzOffsetMin * 60) / 60;
    int ofDay = minute % 1440;
    static const char* names[] = {"A", "B", "C"};
    for (int i = 0; i < 3; i++) {
      const SlotConfig& s = c.slots[i];
      if (!s.enabled || s.hour * 60 + s.minute != ofDay || Settings::lastFired(i) == minute) continue;
      Settings::setLastFired(i, minute);
      feed(names[i]);
      return;
    }
  }
  if (intervalMin > 0 && millis() - intervalStart >= intervalMin * 60000UL) {
    intervalStart = millis();
    feed("interval");
  }
}

void begin() {
  pinMode(PIN_BUZZER, OUTPUT);
  angle = Settings::config.closedDeg;
  servo.attach(PIN_SERVO);
  servo.write(angle);
}

void loop() {
  buzzerLoop();
  gateLoop();
  scheduleLoop();
}
}
