#pragma once
#include <Arduino.h>

struct CalPoint { float mm; float g; };

struct ContainerConfig {
  CalPoint points[10];
  int count = 0;            // below 2 means "not calibrated"
  float lowPct = 20, emptyPct = 5;
};

struct SlotConfig { bool enabled = false; int hour = 0, minute = 0; };

/** Settings edited in the app. Calibration arrives from the server on the first connection. */
struct FeederConfig {
  SlotConfig slots[3];
  int intervalMin = 0;
  int targetTempC = 25;
  int tzOffsetMin = 360;
  int cycles = 10, closedDeg = 40, openDeg = 70;
  ContainerConfig jar, tray;
  int waterPoints[5] = {400, 1400, 1950, 2020, 2175};
  bool refillEnabled = true;
  float refillStartPct = 20, refillStopPct = 80;
  int refillMaxSec = 60;
};

/** Settings entered in the setup page. */
struct NetworkSettings {
  String ssid, password, name, key, server;
  bool complete() const { return ssid.length() && key.length() && server.length(); }
};

/** Everything that must survive a power cut. Stored in the ESP32's flash. */
namespace Settings {
  extern FeederConfig config;
  extern int revision;
  extern NetworkSettings network;

  void load();
  bool applyConfig(const String& json, int rev); // false if the JSON is not usable
  void saveNetwork(const NetworkSettings& n);
  void saveName(const String& name);

  // The minute each slot last fed, so a restart cannot feed twice.
  uint32_t lastFired(int slot);
  void setLastFired(int slot, uint32_t minute);
}
