#include "Settings.h"
#include "Cloud.h"
#include "config.h"
#include <ArduinoJson.h>
#include <Preferences.h>

namespace Settings {
FeederConfig config;
int revision = 0;
NetworkSettings network;
Served served;
static Preferences store;
static uint32_t fired[3];
static Door savedDoor = Door::Unknown;

static void readContainer(JsonObjectConst o, ContainerConfig& c) {
  c.lowPct = o["lowPct"] | c.lowPct;
  c.emptyPct = o["emptyPct"] | c.emptyPct;
  c.count = 0;
  for (JsonObjectConst p : o["points"].as<JsonArrayConst>()) {
    if (c.count == 10) break;
    c.points[c.count++] = {p["mm"] | 0.0f, p["g"] | 0.0f};
  }
}

static bool parse(const String& json, FeederConfig& c) {
  JsonDocument d;
  if (deserializeJson(d, json) || !d["schedules"].is<JsonArray>()) return false;
  for (int i = 0; i < 3; i++) {
    JsonObjectConst s = d["schedules"][i];
    c.slots[i].enabled = s["enabled"] | false;
    c.slots[i].hour = s["hour"] | 0;
    c.slots[i].minute = s["minute"] | 0;
  }
  c.intervalMin = d["intervalMin"] | 0;
  c.dailyLimitG = max(0, d["dailyLimitG"] | 0);
  c.targetTempC = d["targetTempC"] | c.targetTempC;
  c.tzOffsetMin = d["tzOffsetMin"] | c.tzOffsetMin;
  c.cycles = constrain(d["feed"]["cycles"] | c.cycles, 1, 30);
  c.closedDeg = constrain(d["feed"]["closedDeg"] | c.closedDeg, 0, 180);
  c.openDeg = constrain(d["feed"]["openDeg"] | c.openDeg, 0, 180);
  c.doorClosedDeg = constrain(d["door"]["closedDeg"] | c.doorClosedDeg, 0, 180);
  c.doorOpenDeg = constrain(d["door"]["openDeg"] | c.doorOpenDeg, 0, 180);
  readContainer(d["jar"], c.jar);
  JsonObjectConst w = d["water"];
  for (int i = 0; i < 5; i++) c.waterPoints[i] = w["points"][i] | c.waterPoints[i];
  return true;
}

/** Values from wifi_config.h replace the saved ones once after each change to that file, so the
    setup page can still change them later. */
static void applyFixed() {
  const String fixed = String(WIFI_SSID) + "\n" + WIFI_PASSWORD + "\n" + FEEDER_KEY;
  if (fixed.length() == 2 || store.getString("fixed", "") == fixed) return;
  NetworkSettings n = network;
  if (strlen(WIFI_SSID)) { n.ssid = WIFI_SSID; n.password = WIFI_PASSWORD; }
  String key = FEEDER_KEY;
  key.trim();
  key.toUpperCase();
  if (Cloud::validKey(key)) n.key = key;
  else if (key.length()) Serial.println("FEEDER_KEY in wifi_config.h is not valid. Copy it again from the app.");
  saveNetwork(n);
  store.putString("fixed", fixed);
}

void load() {
  store.begin("feeder", false);
  network.ssid = store.getString("ssid", "");
  network.password = store.getString("pass", "");
  network.name = store.getString("name", "Pet Feeder");
  network.key = store.getString("key", "");
  applyFixed();
  FeederConfig saved;
  if (parse(store.getString("cfg", ""), saved)) {
    config = saved;
    revision = store.getInt("rev", 0);
  }
  savedDoor = (Door)min<uint8_t>(store.getUChar("door", 0), 2);
  store.getBytes("fired", fired, sizeof(fired));
  store.getBytes("served", &served, sizeof(served));
}

bool applyConfig(const String& json, int rev) {
  FeederConfig next;
  if (!parse(json, next)) return false;
  config = next;
  revision = rev;
  store.putString("cfg", json);
  store.putInt("rev", rev);
  return true;
}

void saveNetwork(const NetworkSettings& n) {
  // A different key means a different device entry, whose settings must be fetched again.
  if (n.key != network.key) {
    revision = 0;
    store.putInt("rev", 0);
  }
  network = n;
  store.putString("ssid", n.ssid);
  store.putString("pass", n.password);
  store.putString("name", n.name);
  store.putString("key", n.key);
}

void saveName(const String& name) {
  if (name == network.name) return;
  network.name = name;
  store.putString("name", name);
}

Door door() { return savedDoor; }
void saveDoor(Door d) {
  if (d == savedDoor) return;
  savedDoor = d;
  store.putUChar("door", (uint8_t)d);
}

void saveServed() { store.putBytes("served", &served, sizeof(served)); }

uint32_t lastFired(int slot) { return fired[slot]; }
void setLastFired(int slot, uint32_t minute) {
  fired[slot] = minute;
  store.putBytes("fired", fired, sizeof(fired));
}
}
