#include "Sensors.h"
#include "Settings.h"
#include "config.h"
#include <algorithm>

namespace Sensors {
FoodLevel jar;
WaterLevel water;
float airTemperature = NAN;

// ---- Food jar: one ultrasonic sensor, used for both the stock and the food served ----
constexpr int WINDOW = 25, MIN_READINGS = 15; // at 10 readings per second
static float samples[WINDOW];
static int count = 0, next = 0;

static float readDistance() {
  digitalWrite(PIN_JAR_TRIG, LOW);
  delayMicroseconds(3);
  digitalWrite(PIN_JAR_TRIG, HIGH);
  delayMicroseconds(10);
  digitalWrite(PIN_JAR_TRIG, LOW);
  unsigned long us = pulseIn(PIN_JAR_ECHO, HIGH, 12000); // 12 ms covers about 2 m
  if (us == 0) return NAN;
  float celsius = isnan(airTemperature) ? 25 : airTemperature;
  float mm = us * (331.3f + 0.606f * celsius) / 2000.0f;
  return mm < 15 ? NAN : mm; // too close for this kind of sensor
}

/**
 * Average of the middle half of the readings. Leaving out the rest ignores stray echoes, and
 * averaging matters here: in this jar 1 mm is about 6 g, and a portion is a small difference.
 */
static float average() {
  float good[WINDOW];
  int n = 0;
  for (int i = 0; i < count; i++) if (!isnan(samples[i])) good[n++] = samples[i];
  if (n < 8) return NAN;
  std::sort(good, good + n);
  float sum = 0;
  int used = 0;
  for (int i = n / 4; i < n - n / 4; i++, used++) sum += good[i];
  return sum / used;
}

void restartJar() { count = next = 0; }
bool jarSettled() { return count >= MIN_READINGS; }

/** Turns a distance into grams by drawing straight lines between the calibration points. */
static void readJar() {
  samples[next] = readDistance();
  next = (next + 1) % WINDOW;
  if (count < WINDOW) count++;
  if (count < MIN_READINGS) return; // keep the last level until there are enough new readings
  const ContainerConfig& c = Settings::config.jar;
  FoodLevel& out = jar;
  out.mm = average();
  if (isnan(out.mm)) { out.state = LevelState::Fault; return; }
  if (c.count < 2) { out.state = LevelState::Uncalibrated; return; }
  const CalPoint* p = c.points;
  const float full = p[c.count - 1].g;
  float g = full;
  if (out.mm >= p[0].mm) g = 0;
  else for (int i = 1; i < c.count; i++) {
    if (out.mm >= p[i].mm) {
      g = p[i - 1].g + (p[i].g - p[i - 1].g) * (p[i - 1].mm - out.mm) / (p[i - 1].mm - p[i].mm);
      break;
    }
  }
  out.grams = g;
  out.pct = full > 0 ? lroundf(100 * g / full) : 0;
  out.state = LevelState::Ok;
}

/** Same maths as the owner's calibrated water sketch. */
static int rawToLevel(int raw, const int* points) {
  if (raw <= points[0]) return 0;
  for (int i = 1; i < 5; i++) {
    if (raw <= points[i]) return map(raw, points[i - 1], points[i], (i - 1) * 25, i * 25);
  }
  return 100;
}

/** 50 samples averaged, then 70% old value + 30% new, as in that sketch but without delay(). */
static void readWater() {
  static unsigned long last = 0;
  static long total = 0;
  static int n = 0;
  static float smooth = -1;
  if (millis() - last < 5) return;
  last = millis();
  total += analogRead(PIN_WATER);
  if (++n < 50) return;
  float average = total / 50.0f;
  total = n = 0;
  smooth = smooth < 0 ? average : 0.7f * smooth + 0.3f * average;
  water.raw = (int)smooth;
  // Dry reads near the first point. Far below that, the sensor is unplugged or has no power.
  water.ok = water.raw >= Settings::config.waterPoints[0] / 4;
  water.pct = rawToLevel(water.raw, Settings::config.waterPoints);
}

void begin() {
  pinMode(PIN_JAR_TRIG, OUTPUT);
  pinMode(PIN_JAR_ECHO, INPUT);
  pinMode(PIN_WATER, INPUT);
}

void loop() {
  readWater();
  static unsigned long last = 0;
  if (millis() - last < 100) return;
  last = millis();
  readJar();
}
}
