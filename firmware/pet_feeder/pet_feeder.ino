/**
 * Smart Pet Feeder, version 2.
 *
 * Nothing here may block: feeding, the water relay and the button all depend on loop()
 * coming around quickly. Slow network work runs in Cloud's own task.
 */
#include "Cloud.h"
#include "Display.h"
#include "Feeder.h"
#include "Portal.h"
#include "Relays.h"
#include "Sensors.h"
#include "Settings.h"
#include "SetupButton.h"
#include "config.h"
#include <WiFi.h>

void setup() {
  Relays::begin(); // first, so both relays are off while everything else starts
  Serial.begin(115200);
  Settings::load();
  Display::begin();
  Sensors::begin();
  Feeder::begin();
  SetupButton::begin();
  Cloud::begin();

  WiFi.persistent(false); // Settings stores the credentials
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  configTime(0, 0, "asia.pool.ntp.org", "pool.ntp.org"); // UTC; the app sets the time zone

  const NetworkSettings& n = Settings::network;
  if (n.complete()) {
    WiFi.begin(n.ssid.c_str(), n.password.length() ? n.password.c_str() : nullptr);
    Cloud::configure(n.server, n.key);
  } else {
    Portal::open();
  }
}

void loop() {
  Sensors::loop(Feeder::shaking());
  Feeder::loop();
  Relays::loop();
  if (SetupButton::longPressed()) {
    Feeder::beep(2, 80);
    if (Portal::active()) Portal::close(); else Portal::open();
  }
  Portal::loop();
  Cloud::loop();
  Display::loop();
  delay(1);
}
