#include "Portal.h"
#include "Cloud.h"
#include "PortalPage.h"
#include "Settings.h"
#include "config.h"
#include <ArduinoJson.h>
#include <DNSServer.h>
#include <WebServer.h>
#include <WiFi.h>

namespace Portal {
enum class Step { Form, JoiningWifi, WifiFailed, JoiningServer, ServerFailed, KeyRefused, Done };

static WebServer web(80);
static DNSServer dns;
static bool running = false, routesReady = false;
static bool byItself = false; // opened because the saved Wi-Fi was not found
static bool joining = false;  // WiFi.begin() was called for the new details
static bool resultSeen = false;
static int phones = 0;
static Step step = Step::Form;
static unsigned long stepSince = 0, lastUsed = 0;
static NetworkSettings pending;

static String lines[2];
static void show(const String& a, const String& b) { lines[0] = a; lines[1] = b; }
/** Once a phone has joined, the LCD also shows the address, in case the page does not open by itself. */
String line(int row) {
  static const char* address[] = {"Open in browser:", "192.168.4.1"};
  return step == Step::Form && phones && millis() / 4000 % 2 ? String(address[row]) : lines[row];
}

bool active() { return running; }
static void go(Step s) { step = s; stepSince = millis(); }

static void sendJson(int code, const JsonDocument& d) {
  String text;
  serializeJson(d, text);
  web.sendHeader("Cache-Control", "no-store");
  web.send(code, "application/json", text);
}

/** While joining the home Wi-Fi the page would also be reachable from there. Only allow the setup network. */
static bool allowed() {
  lastUsed = millis();
  if (web.client().localIP() == WiFi.softAPIP()) return true;
  web.send(403, "text/plain", "Forbidden");
  return false;
}

/** The saved password and key are never sent to the page, only whether they exist. */
static void handleInfo() {
  if (!allowed()) return;
  JsonDocument d;
  const NetworkSettings& n = Settings::network;
  d["ssid"] = n.ssid;
  d["name"] = n.name;
  d["hasKey"] = n.key.length() > 0;
  JsonArray list = d["networks"].to<JsonArray>();
  int found = WiFi.scanComplete();
  d["scanning"] = found == WIFI_SCAN_RUNNING;
  for (int i = 0; i < found && list.size() < 20; i++) { // sorted by the ESP32, strongest first
    String name = WiFi.SSID(i);
    bool known = !name.length();
    for (JsonObject o : list) if (o["name"] == name) known = true; // one router can have several access points
    if (known) continue;
    JsonObject o = list.add<JsonObject>();
    o["name"] = name;
    o["rssi"] = WiFi.RSSI(i);
    o["lock"] = WiFi.encryptionType(i) != WIFI_AUTH_OPEN;
  }
  sendJson(200, d);
}

static void handleScan() {
  if (!allowed()) return;
  if (step != Step::JoiningWifi && WiFi.scanComplete() != WIFI_SCAN_RUNNING) WiFi.scanNetworks(true);
  web.send(200, "application/json", "{}");
}

static void handleStatus() {
  if (!allowed()) return;
  if (step == Step::Done) resultSeen = true;
  static const char* names[] = {"form", "wifi", "wifi_failed", "server", "server_failed", "key_refused", "done"};
  JsonDocument d;
  d["step"] = names[(int)step];
  d["ip"] = WiFi.localIP().toString();
  sendJson(200, d);
}

static void handleSave() {
  if (!allowed()) return;
  NetworkSettings n;
  const NetworkSettings& old = Settings::network;
  n.ssid = web.arg("ssid");
  n.password = web.arg("password");
  n.name = old.name; // the app sends the real name
  n.key = web.arg("key");
  n.key.trim(); n.key.toUpperCase();
  if (!n.password.length() && n.ssid == old.ssid) n.password = old.password; // left empty = unchanged
  if (!n.key.length()) n.key = old.key;

  const char* error = nullptr;
  if (!n.ssid.length() || n.ssid.length() > 32) error = "Enter the Wi-Fi name (up to 32 characters).";
  else if (n.password.length() && (n.password.length() < 8 || n.password.length() > 63)) error = "A Wi-Fi password has 8 to 63 characters.";
  else if (!Cloud::validKey(n.key)) error = "This secret key is not valid. Copy it again from the app.";
  JsonDocument d;
  if (error) { d["error"] = error; return sendJson(400, d); }

  d["ok"] = true;
  sendJson(200, d);
  pending = n;
  joining = resultSeen = false;
  go(Step::JoiningWifi); // loop() starts it, after this answer has reached the phone
  show("Connecting to", n.ssid);
}

void open(bool automatic) {
  if (running) return;
  running = true;
  byItself = automatic;
  phones = 0;
  lastUsed = millis();
  go(Step::Form);
  String mac = WiFi.macAddress();
  String ssid = "PetFeeder-" + mac.substring(12, 14) + mac.substring(15);
  String password = String(10000000 + esp_random() % 90000000); // new every time, shown only on the LCD
  WiFi.mode(WIFI_AP_STA);
  if (WiFi.status() != WL_CONNECTED) WiFi.disconnect(); // stop trying to join, or the scan finds nothing
  WiFi.softAP(ssid.c_str(), password.c_str());
  WiFi.scanNetworks(true);
  dns.start(53, "*", WiFi.softAPIP()); // every address leads here, which makes phones open the page
  if (!routesReady) {
    routesReady = true;
    web.on("/", HTTP_GET, [] { if (allowed()) web.send_P(200, "text/html", PORTAL_PAGE); });
    web.on("/info", HTTP_GET, handleInfo);
    web.on("/status", HTTP_GET, handleStatus);
    web.on("/save", HTTP_POST, handleSave);
    web.on("/scan", HTTP_POST, handleScan);
    web.onNotFound([] {
      if (!allowed()) return;
      web.sendHeader("Location", "http://192.168.4.1/");
      web.send(302, "text/plain", "");
    });
  }
  web.begin();
  show(ssid, "Pass: " + password);
  Serial.printf("Setup mode: join %s with password %s, then open http://192.168.4.1\n", ssid.c_str(), password.c_str());
}

void close() {
  if (!running) return;
  running = false;
  web.stop();
  dns.stop();
  WiFi.softAPdisconnect(true);
  WiFi.mode(WIFI_STA);
  // Setup left unfinished: go back to the saved network.
  if (WiFi.status() != WL_CONNECTED && Settings::network.ssid.length())
    WiFi.begin(Settings::network.ssid.c_str(), Settings::network.password.c_str());
}

void loop() {
  if (!running) return;
  dns.processNextRequest();
  web.handleClient();
  const unsigned long waited = millis() - stepSince;
  const bool connected = WiFi.status() == WL_CONNECTED;

  // Keep looking for the saved Wi-Fi, for example while the router restarts after a power cut.
  // Not while a phone is here: searching interrupts the setup Wi-Fi.
  static unsigned long lastTry = 0;
  const int joined = WiFi.softAPgetStationNum();
  if (joined && !phones && !connected && step == Step::Form) {
    WiFi.disconnect();
    if (WiFi.scanComplete() != WIFI_SCAN_RUNNING) WiFi.scanNetworks(true);
  }
  phones = joined;
  if (step == Step::Form && !phones && Settings::network.hasKey()) {
    if (byItself && connected) return close();
    if (!connected && waited > 10000 && millis() - lastTry > 20000) {
      lastTry = millis();
      WiFi.begin(Settings::network.ssid.c_str(), Settings::network.password.c_str());
    }
  }

  switch (step) {
    case Step::JoiningWifi:
      if (!joining) {
        if (waited < 700 || (waited < 8000 && WiFi.scanComplete() == WIFI_SCAN_RUNNING)) break;
        joining = true;
        stepSince = millis();
        WiFi.disconnect();
        WiFi.begin(pending.ssid.c_str(), pending.password.length() ? pending.password.c_str() : nullptr);
        break;
      }
      if (waited < 1500) break; // the previous connection may still be closing
      if (connected && WiFi.SSID() == pending.ssid) {
        Settings::saveNetwork(pending); // only saved once the Wi-Fi details are known to work
        Cloud::configure(pending.key);
        go(Step::JoiningServer);
        show("WiFi connected", "Finding app...");
      } else if (waited > 20000) {
        WiFi.disconnect();
        go(Step::WifiFailed);
        show("WiFi failed", "Check password");
      }
      break;
    case Step::JoiningServer:
    case Step::ServerFailed: // it may still connect a little later
      if (Cloud::state() == Cloud::State::Online) { go(Step::Done); show("App connected", "Starting feeder"); }
      else if (Cloud::state() == Cloud::State::Refused) { go(Step::KeyRefused); show("Key not accepted", "Check the key"); }
      else if (step == Step::JoiningServer && waited > 90000) { // a sleeping server needs about a minute
        go(Step::ServerFailed);
        show("App not found", "Still trying...");
      }
      break;
    case Step::Done:
      if (waited > (resultSeen ? 5000 : 30000)) return close(); // leaves time for the page to show the result
      break;
    default: break;
  }
  if (connected && Settings::network.hasKey() && step != Step::JoiningWifi && millis() - lastUsed > PORTAL_IDLE_MS) close();
}
}
