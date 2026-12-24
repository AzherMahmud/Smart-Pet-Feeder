#include "Portal.h"
#include "Cloud.h"
#include "Display.h"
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
static Step step = Step::Form;
static unsigned long stepSince = 0, lastUsed = 0;
static NetworkSettings pending;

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
  d["server"] = n.server;
  d["hasKey"] = n.key.length() > 0;
  JsonArray list = d["networks"].to<JsonArray>();
  int found = WiFi.scanComplete();
  for (int i = 0; i < found && i < 20; i++) list.add(WiFi.SSID(i));
  sendJson(200, d);
}

static void handleStatus() {
  if (!allowed()) return;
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
  n.name = web.arg("name");
  n.key = web.arg("key");
  n.server = web.arg("server");
  n.name.trim(); n.key.trim(); n.key.toUpperCase(); n.server.trim();
  if (!n.password.length() && n.ssid == old.ssid) n.password = old.password; // left empty = unchanged
  if (!n.key.length()) n.key = old.key;

  const char* error = nullptr;
  if (!n.ssid.length() || n.ssid.length() > 32) error = "Enter the Wi-Fi name (up to 32 characters).";
  else if (n.password.length() && (n.password.length() < 8 || n.password.length() > 63)) error = "A Wi-Fi password has 8 to 63 characters.";
  else if (!n.name.length() || n.name.length() > 40) error = "Enter a device name (up to 40 characters).";
  else if (!Cloud::validKey(n.key)) error = "This secret key is not valid. Copy it again from the app.";
  else if (!Cloud::validServer(n.server)) error = "Enter the server address, starting with http:// or https://";
  JsonDocument d;
  if (error) { d["error"] = error; return sendJson(400, d); }

  d["ok"] = true;
  sendJson(200, d);
  pending = n;
  go(Step::JoiningWifi);
  WiFi.disconnect();
  WiFi.begin(n.ssid.c_str(), n.password.length() ? n.password.c_str() : nullptr);
}

void open() {
  if (running) return;
  running = true;
  lastUsed = millis();
  go(Step::Form);
  String mac = WiFi.macAddress();
  String ssid = "PetFeeder-" + mac.substring(12, 14) + mac.substring(15);
  String password = String(10000000 + esp_random() % 90000000); // new every time, shown only on the LCD
  WiFi.mode(WIFI_AP_STA);
  WiFi.softAP(ssid.c_str(), password.c_str());
  WiFi.scanNetworks(true);
  dns.start(53, "*", WiFi.softAPIP()); // every address leads here, which makes phones open the page
  if (!routesReady) {
    routesReady = true;
    web.on("/", HTTP_GET, [] { if (allowed()) web.send_P(200, "text/html", PORTAL_PAGE); });
    web.on("/info", HTTP_GET, handleInfo);
    web.on("/status", HTTP_GET, handleStatus);
    web.on("/save", HTTP_POST, handleSave);
    web.onNotFound([] {
      if (!allowed()) return;
      web.sendHeader("Location", "http://192.168.4.1/");
      web.send(302, "text/plain", "");
    });
  }
  web.begin();
  Display::setup(ssid, "Pass: " + password);
  Serial.printf("Setup mode: join %s with password %s, then open http://192.168.4.1\n", ssid.c_str(), password.c_str());
}

void close() {
  if (!running) return;
  running = false;
  web.stop();
  dns.stop();
  WiFi.softAPdisconnect(true);
  WiFi.mode(WIFI_STA);
  Display::clearSetup();
  // Setup left unfinished: go back to the saved network.
  if (WiFi.status() != WL_CONNECTED && Settings::network.ssid.length())
    WiFi.begin(Settings::network.ssid.c_str(), Settings::network.password.c_str());
}

void loop() {
  if (!running) return;
  dns.processNextRequest();
  web.handleClient();
  const unsigned long waited = millis() - stepSince;

  switch (step) {
    case Step::JoiningWifi:
      if (waited < 1500) break; // the previous connection may still be closing
      if (WiFi.status() == WL_CONNECTED && WiFi.SSID() == pending.ssid) {
        Settings::saveNetwork(pending); // only saved once the Wi-Fi details are known to work
        Cloud::configure(pending.server, pending.key);
        go(Step::JoiningServer);
        Display::message("WiFi connected", "Joining server", 3000);
      } else if (waited > 20000) {
        WiFi.disconnect();
        go(Step::WifiFailed);
        Display::message("WiFi failed", "Check password", 5000);
      }
      break;
    case Step::JoiningServer:
    case Step::ServerFailed: // it may still connect a little later
      if (Cloud::state() == Cloud::State::Online) { go(Step::Done); Display::message("Setup complete", Settings::network.name, 4000); }
      else if (Cloud::state() == Cloud::State::Refused) go(Step::KeyRefused);
      else if (step == Step::JoiningServer && waited > 20000) go(Step::ServerFailed);
      break;
    case Step::Done:
      if (waited > 8000) return close(); // leaves time for the page to show the result
      break;
    default: break;
  }
  // A feeder that already works leaves setup mode by itself. A new one waits.
  if (Settings::network.complete() && millis() - lastUsed > PORTAL_IDLE_MS) close();
}
}
