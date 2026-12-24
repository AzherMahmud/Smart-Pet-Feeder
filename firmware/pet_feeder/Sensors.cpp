#include "Sensors.h"
#include "Settings.h"
#include "config.h"
#include <DHT.h>
#include <algorithm>

namespace Sensors {
FoodLevel jar, tray;
WaterLevel water;
float temperature = NAN;
static DHT dht(PIN_DHT, DHT11);

/** One ultrasonic sensor. The median of 7 readings ignores stray echoes off uneven food. */
struct Ultrasonic {
  int trig, echo;
  float samples[7];
  int count = 0, next = 0;

  float read() {
    digitalWrite(trig, LOW);
    delayMicroseconds(3);
    digitalWrite(trig, HIGH);
    delayMicroseconds(10);
    digitalWrite(trig, LOW);
    unsigned long us = pulseIn(echo, HIGH, 12000); // 12 ms covers about 2 m
    if (us == 0) return NAN;
    float celsius = isnan(temperature) ? 25 : temperature;
    float mm = us * (331.3f + 0.606f * celsius) / 2000.0f;
    return mm < 15 ? NAN : mm; // too close for this kind of sensor
  }

  float median() {
    samples[next] = read();
    next = (next + 1) % 7;
    if (count < 7) count++;
    float good[7];
    int n = 0;
    for (int i = 0; i < count; i++) if (!isnan(samples[i])) good[n++] = samples[i];
    if (n < 3) return NAN;
    std::sort(good, good + n);
    return good[n / 2];
  }
};
static Ultrasonic jarSensor{PIN_JAR_TRIG, PIN_JAR_ECHO};
static Ultrasonic traySensor{PIN_TRAY_TRIG, PIN_TRAY_ECHO};

/** Turns a distance into grams by drawing straight lines between the calibration points. */
static void measure(Ultrasonic& sensor, const ContainerConfig& c, FoodLevel& out) {
  out.mm = sensor.median();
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

static void readTemperature() {
  static unsigned long last = 0;
  static int failures = 0;
  if (millis() - last < 3000) return;
  last = millis();
  float t = dht.readTemperature();
  if (!isnan(t)) { temperature = t; failures = 0; }
  else if (++failures >= 5) temperature = NAN;
}

void begin() {
  for (int pin : {PIN_JAR_TRIG, PIN_TRAY_TRIG}) pinMode(pin, OUTPUT);
  for (int pin : {PIN_JAR_ECHO, PIN_TRAY_ECHO}) pinMode(pin, INPUT);
  pinMode(PIN_WATER, INPUT);
  dht.begin();
}

void loop(bool feeding) {
  readWater();
  readTemperature();
  static unsigned long last = 0;
  static bool jarTurn = true; // one at a time, so they do not hear each other
  if (feeding || millis() - last < 100) return;
  last = millis();
  if (jarTurn) measure(jarSensor, Settings::config.jar, jar);
  else measure(traySensor, Settings::config.tray, tray);
  jarTurn = !jarTurn;
}
}
