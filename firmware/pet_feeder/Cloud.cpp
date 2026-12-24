#include "Cloud.h"
#include "Display.h"
#include "Feeder.h"
#include "Relays.h"
#include "Sensors.h"
#include "Settings.h"
#include "config.h"
#include <ArduinoJson.h>
#include <WebSocketsClient.h>
#include <WiFi.h>
#include <atomic>
#include <sys/time.h>

// Mozilla's root certificates, included in the ESP32 core. Used to verify https servers.
extern const uint8_t caBundleStart[] asm("_binary_x509_crt_bundle_start");
extern const uint8_t caBundleEnd[] asm("_binary_x509_crt_bundle_end");

namespace Cloud {
static WebSocketsClient ws;                 // only touched by the task
static QueueHandle_t inbox, outbox;         // char* messages, freed by the receiver
static SemaphoreHandle_t lock;              // guards the four values below
static String host, path = "/ws/device", key;
static uint16_t port = 0;
static bool secure = false;
static std::atomic<bool> reconfigure{false};
static std::atomic<State> current{State::Idle};
static std::atomic<uint32_t> session{0};    // goes up with every accepted connection

State state() { return current; }
String statusText() {
  switch (current.load()) {
    case State::Online: return "Server online";
    case State::Refused: return "Key refused";
    case State::Connecting: return "Server offline";
    default: return "Not set up";
  }
}

// ---- Address and key checks ----
static bool parseServer(String a, bool& tls, String& h, uint16_t& p) {
  a.trim();
  if (a.startsWith("https://") || a.startsWith("wss://")) tls = true;
  else if (a.startsWith("http://") || a.startsWith("ws://")) tls = false;
  else return false;
  h = a.substring(a.indexOf("://") + 3);
  if (h.endsWith("/")) h.remove(h.length() - 1);
  long number = tls ? 443 : 80;
  int colon = h.indexOf(':');
  if (colon >= 0) { number = h.substring(colon + 1).toInt(); h = h.substring(0, colon); }
  p = number;
  return h.length() && h.indexOf('/') < 0 && h.indexOf(' ') < 0 && number > 0 && number < 65536;
}
bool validServer(const String& a) { bool t; String h; uint16_t p; return parseServer(a, t, h, p); }
bool validKey(const String& k) {
  if (k.length() != 44 || !k.startsWith("PF-") || k[11] != '-') return false;
  for (unsigned i = 3; i < k.length(); i++) if (i != 11 && !isUpperCase(k[i]) && !(k[i] >= '2' && k[i] <= '9')) return false;
  return true;
}

// ---- Network task ----
static void sendHello() {
  JsonDocument d;
  d["t"] = "hello";
  xSemaphoreTake(lock, portMAX_DELAY);
  d["key"] = key;
  xSemaphoreGive(lock);
  d["hw"] = WiFi.macAddress();
  d["fw"] = FIRMWARE_VERSION;
  d["rev"] = Settings::revision;
  String text;
  serializeJson(d, text);
  ws.sendTXT(text);
}

static void onEvent(WStype_t type, uint8_t* payload, size_t length) {
  if (type == WStype_CONNECTED) sendHello();
  else if (type == WStype_DISCONNECTED) { if (current == State::Online) current = State::Connecting; }
  else if (type == WStype_TEXT) {
    // Read just the type here, so the state is right before loop() sees the message.
    if (strstr((char*)payload, "\"t\":\"welcome\"")) { session++; current = State::Online; ws.setReconnectInterval(5000); }
    else if (strstr((char*)payload, "\"t\":\"denied\"")) { current = State::Refused; ws.setReconnectInterval(60000); }
    char* copy = strndup((char*)payload, length);
    if (copy && xQueueSend(inbox, &copy, 0) != pdTRUE) free(copy);
  }
}

static void task(void*) {
  bool started = false;
  for (;;) {
    if (reconfigure.exchange(false)) {
      if (started) ws.disconnect();
      xSemaphoreTake(lock, portMAX_DELAY);
      started = host.length() && key.length();
      if (started) {
        if (secure) ws.beginSslWithBundle(host.c_str(), port, path.c_str(), caBundleStart, caBundleEnd - caBundleStart, "");
        else ws.begin(host.c_str(), port, path.c_str(), "");
      }
      xSemaphoreGive(lock);
      ws.onEvent(onEvent);
      ws.setReconnectInterval(5000);
      ws.enableHeartbeat(15000, 5000, 2);
      current = started ? State::Connecting : State::Idle;
    }
    if (started && WiFi.status() == WL_CONNECTED) ws.loop();
    else if (current == State::Online) { ws.disconnect(); current = State::Connecting; }
    char* text;
    while (xQueueReceive(outbox, &text, 0) == pdTRUE) {
      if (current == State::Online) ws.sendTXT(text);
      free(text);
    }
    vTaskDelay(pdMS_TO_TICKS(10));
  }
}

void begin() {
  inbox = xQueueCreate(8, sizeof(char*));
  outbox = xQueueCreate(16, sizeof(char*));
  lock = xSemaphoreCreateMutex();
  xTaskCreatePinnedToCore(task, "cloud", 12288, nullptr, 1, nullptr, 0);
}

void configure(const String& server, const String& newKey) {
  xSemaphoreTake(lock, portMAX_DELAY);
  if (!parseServer(server, secure, host, port)) host = "";
  key = newKey;
  xSemaphoreGive(lock);
  current = State::Connecting;
  reconfigure = true;
}

// ---- Main loop side ----
static void send(const JsonDocument& d) {
  size_t size = measureJson(d) + 1;
  char* text = (char*)malloc(size);
  if (!text) return;
  serializeJson(d, text, size);
  if (xQueueSend(outbox, &text, 0) != pdTRUE) free(text);
}

static void number(JsonVariant v, float value, bool known) { if (known) v.set(value); else v.set(nullptr); }

static void addFood(JsonObject o, const FoodLevel& l) {
  number(o["mm"].to<JsonVariant>(), roundf(l.mm), !isnan(l.mm));
  number(o["g"].to<JsonVariant>(), roundf(l.grams), l.ok());
  number(o["pct"].to<JsonVariant>(), l.pct, l.ok());
  o["st"] = l.ok() ? "ok" : l.state == LevelState::Fault ? "fault" : "uncal";
}

static void sendTelemetry() {
  JsonDocument d;
  d["t"] = "tele";
  addFood(d["jar"].to<JsonObject>(), Sensors::jar);
  addFood(d["tray"].to<JsonObject>(), Sensors::tray);
  JsonObject w = d["water"].to<JsonObject>();
  w["raw"] = Sensors::water.raw;
  number(w["pct"].to<JsonVariant>(), Sensors::water.pct, Sensors::water.ok);
  w["st"] = Sensors::water.ok ? "ok" : "fault";
  number(d["temp"].to<JsonVariant>(), Sensors::temperature, !isnan(Sensors::temperature));
  d["gate"] = Feeder::gate();
  d["refill"] = Relays::refill();
  d["cooling"] = Relays::cooling();
  d["clock"] = Feeder::now() != 0;
  d["status"] = Feeder::status();
  d["rssi"] = WiFi.RSSI();
  d["ip"] = WiFi.localIP().toString();
  d["ssid"] = WiFi.SSID();
  d["up"] = millis() / 1000;
  send(d);
}

static void sendEvents() {
  if (!Feeder::now()) return; // the time is needed to date them
  for (int i = 0; i < Feeder::eventCount(); i++) {
    const FeedEvent& e = Feeder::event(i);
    JsonDocument d;
    d["t"] = "feed";
    d["id"] = e.id;
    d["at"] = e.at ? e.at : Feeder::now();
    d["trigger"] = e.trigger;
    d["result"] = e.result;
    number(d["before"].to<JsonVariant>(), roundf(e.before), !isnan(e.before));
    number(d["after"].to<JsonVariant>(), roundf(e.after), !isnan(e.after));
    send(d);
  }
}

static void runCommand(const char* id, const String& name) {
  const char* error = nullptr;
  if (name == "feed") error = Feeder::feed("manual");
  else if (name == "gate_open") error = Feeder::openGate() ? nullptr : "Already feeding";
  else if (name == "gate_close") error = Feeder::closeGate() ? nullptr : "Already feeding";
  else if (name == "refill_reset") Relays::resetRefill();
  else if (name == "beep") Feeder::beep(3, 150);
  else error = "Unknown command";
  JsonDocument d;
  d["t"] = "cmdAck";
  d["id"] = id;
  d["ok"] = error == nullptr;
  d["msg"] = error ? error : "OK";
  send(d);
}

static void handle(char* text) {
  JsonDocument d;
  if (deserializeJson(d, (const char*)text)) return;
  String type = d["t"] | "";
  if (type == "welcome" || type == "cfg") {
    if (type == "welcome") {
      Settings::saveName(d["name"] | Settings::network.name.c_str());
      if (!Feeder::now()) { // no internet time yet: use the server's
        timeval tv = {(time_t)(d["time"] | 0L), 0};
        settimeofday(&tv, nullptr);
      }
    }
    if (!d["cfg"].is<JsonObject>()) return;
    String cfg;
    serializeJson(d["cfg"], cfg);
    int rev = d["rev"] | 0;
    if (!Settings::applyConfig(cfg, rev)) return;
    if (type == "cfg") { Display::message("Settings saved", "from the app", 2000); Feeder::beep(1, 100); }
    JsonDocument ack;
    ack["t"] = "cfgAck";
    ack["rev"] = rev;
    send(ack);
  } else if (type == "ack") Feeder::removeEvent(d["id"] | "");
  else if (type == "cmd") runCommand(d["id"] | "", d["name"] | "");
  else if (type == "denied") Display::message("Key refused", d["error"] | "", 5000);
}

void loop() {
  char* text;
  while (xQueueReceive(inbox, &text, 0) == pdTRUE) { handle(text); free(text); }
  if (current != State::Online) return;
  static unsigned long lastTelemetry = 0, lastEvents = 0;
  static uint32_t seen = 0;
  static int sentEvents = 0;
  bool fresh = seen != session;
  seen = session;
  if (fresh || millis() - lastTelemetry >= 2000) { lastTelemetry = millis(); sendTelemetry(); }
  // Send new events at once, and unconfirmed ones again every 10 seconds.
  if (fresh || Feeder::eventCount() > sentEvents || millis() - lastEvents >= 10000) { lastEvents = millis(); sendEvents(); }
  sentEvents = Feeder::eventCount();
}
}
