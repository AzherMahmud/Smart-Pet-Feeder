#pragma once
#include <Arduino.h>

/** What main.cpp last published. Cloud sends it to the app. */
struct FeederData {
  String jarFood, foodTray, waterTank; // "Available" or "Empty", from the original sensors
  String status;
  float temperature = 0;
  bool temperatureKnown = false;
  bool cooling = false, pump = false;
};
extern FeederData feederData;

// Implemented in main.cpp, called by Cloud.
const char* gateState();
const char* doorState(); // nullptr until the door is used for the first time                    // "closed", "open" or "feeding"
const char* onCommand(const String& name);  // nullptr if accepted, otherwise the reason it was not
void onSettings();                          // new settings from the app are in Settings::config
