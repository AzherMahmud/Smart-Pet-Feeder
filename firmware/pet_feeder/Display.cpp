#include "Display.h"
#include "Cloud.h"
#include "Feeder.h"
#include "Relays.h"
#include "Sensors.h"
#include "Settings.h"
#include "config.h"
#include <LiquidCrystal_I2C.h>
#include <WiFi.h>

namespace Display {
static LiquidCrystal_I2C lcd(LCD_ADDRESS, 16, 2);
static String shown[2], msg[2], setupText[2];
static unsigned long messageUntil = 0;
static bool inSetup = false;

/** Only rewrites a line that changed, so the screen does not flicker. */
static void line(int row, String text) {
  text = text.substring(0, 16);
  while (text.length() < 16) text += ' ';
  if (text == shown[row]) return;
  shown[row] = text;
  lcd.setCursor(0, row);
  lcd.print(text);
}
static void show(const String& a, const String& b) { line(0, a); line(1, b); }

void begin() {
  lcd.init();
  lcd.backlight();
  show("Smart Pet Feeder", "Version " FIRMWARE_VERSION);
}
void message(const String& a, const String& b, unsigned long ms) { msg[0] = a; msg[1] = b; messageUntil = millis() + ms; }
void setup(const String& a, const String& b) { inSetup = true; setupText[0] = a; setupText[1] = b; }
void clearSetup() { inSetup = false; }

static String percent(const FoodLevel& l) {
  return l.state == LevelState::Ok ? String(l.pct) + "%" : l.state == LevelState::Fault ? "ERR" : "--%";
}
static String slot(int i) {
  const SlotConfig& s = Settings::config.slots[i];
  char text[8];
  if (s.enabled) snprintf(text, sizeof(text), "%c%02d:%02d", 'A' + i, s.hour, s.minute);
  else snprintf(text, sizeof(text), "%c--:--", 'A' + i);
  return text;
}

static void page(int n) {
  const FeederConfig& c = Settings::config;
  if (n == 0) {
    char clock[9] = "--:--:--";
    if (uint32_t utc = Feeder::now()) {
      uint32_t s = (utc + c.tzOffsetMin * 60) % 86400;
      snprintf(clock, sizeof(clock), "%02lu:%02lu:%02lu", (unsigned long)(s / 3600), (unsigned long)(s / 60 % 60), (unsigned long)(s % 60));
    }
    show(clock, Feeder::status());
  } else if (n == 1) {
    show("Jar " + percent(Sensors::jar) + (Sensors::jar.ok() ? " " + String((int)Sensors::jar.grams) + "g" : ""),
         "Tray " + percent(Sensors::tray) + (Sensors::tray.ok() ? " " + String((int)Sensors::tray.grams) + "g" : ""));
  } else if (n == 2) {
    show("Water " + (Sensors::water.ok ? String(Sensors::water.pct) + "%" : String("ERR")), String("Refill ") + Relays::refill());
  } else if (n == 3) {
    show("Temp " + (isnan(Sensors::temperature) ? String("ERR") : String(Sensors::temperature, 1) + "C"),
         "Set " + String(c.targetTempC) + "C Fan " + (Relays::cooling() ? "on" : "off"));
  } else if (n == 4) {
    show(slot(0) + " " + slot(1), slot(2) + (c.intervalMin ? " ev " + String(c.intervalMin) + "m" : ""));
  } else {
    show(WiFi.status() == WL_CONNECTED ? "WiFi " + String(WiFi.RSSI()) + "dBm" : String("WiFi offline"), Cloud::statusText());
  }
}

void loop() {
  static unsigned long last = 0;
  if (millis() - last < 200) return;
  last = millis();
  if ((long)(messageUntil - millis()) > 0) show(msg[0], msg[1]);
  else if (inSetup) show(setupText[0], setupText[1]);
  else if (Feeder::feeding()) show("Feeding...", percent(Sensors::jar) + " in jar");
  else page(millis() / 3000 % 6);
}
}
