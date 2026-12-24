#pragma once
#include <Arduino.h>

enum class LevelState { Ok, Uncalibrated, Fault };

struct FoodLevel {
  LevelState state = LevelState::Fault;
  float mm = NAN;   // NAN when the sensor gives no usable echo
  float grams = 0;  // grams and pct are only valid when state is Ok
  int pct = 0;
  bool ok() const { return state == LevelState::Ok; }
};

struct WaterLevel {
  bool ok = false;
  int raw = 0;
  int pct = 0;
};

namespace Sensors {
  extern FoodLevel jar, tray;
  extern WaterLevel water;
  extern float temperature; // NAN when the DHT11 does not answer

  void begin();
  /** Call often. Ultrasonic readings pause while the servo shakes the food. */
  void loop(bool feeding);
}
