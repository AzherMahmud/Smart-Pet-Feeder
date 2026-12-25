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
  int dailyLimitG = 0; // for automatic feeds; 0 = no limit
  int targetTempC = 25;
  int tzOffsetMin = 360;
  int cycles = 3, closedDeg = 40, openDeg = 70;
  int doorClosedDeg = 0, doorOpenDeg = 90;
  ContainerConfig jar;
  int waterPoints[5] = {400, 1400, 1950, 2020, 2175};
};

/** Settings entered in the setup page. */
struct NetworkSettings {
  String ssid, password, name, key;
  bool hasKey() const { return key.length(); }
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

  // The cage door stays as it was after a power cut.
  enum class Door : uint8_t { Unknown, Closed, Open };
  Door door();
  void saveDoor(Door d);

  // Food served on one day, so a restart does not reset the daily limit.
  struct Served { uint32_t day = 0; float grams = 0; };
  extern Served served;
  void saveServed();
}
