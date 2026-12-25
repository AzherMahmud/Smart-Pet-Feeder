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
  extern FoodLevel jar;
  extern WaterLevel water;
  extern float airTemperature; // set by main.cpp; sound travels faster in warm air

  void begin();
  void loop(); // call often
  /** Forgets earlier distances, so the next level comes only from readings taken after this. */
  void restartJar();
  bool jarSettled(); // enough new readings since then
}
