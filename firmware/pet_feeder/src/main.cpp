/**
 * The original pet feeder sketch, without the keypad and MQTT.
 * Added: ultrasonic food level, water level, setup button, and the link to the new app.
 */
#include <Arduino.h>
#include <Wire.h>
#include <LiquidCrystal_I2C.h>
#include <WiFi.h>
#include "time.h"
#include <ESP32Servo.h>
#include <DHT.h>
#include "Cloud.h"
#include "FeedLog.h"
#include "FeederData.h"
#include "Portal.h"
#include "Sensors.h"
#include "Settings.h"
#include "SetupButton.h"
#include "config.h"

const char* ntpServer = "asia.pool.ntp.org";
long gmtOffset_sec = 6 * 3600;
const int daylightOffset_sec = 0;

Servo feederServo;
Servo doorServo; // added: the cage door

// New Features Hardware
#define DHTPIN 23
#define DHTTYPE DHT11
DHT dht(DHTPIN, DHTTYPE);

const int waterSensorPin = 34; // Soil sensor
const int relayWater = 16;     // Relay channel 1
const int relayTemp = 17;      // Relay channel 2

float realtem = 0;
int set_temperature = 25; // Default set temp
String waterTankStatus = "Empty";

LiquidCrystal_I2C lcd(0x27, 16, 2);

int hours = 0, minutes = 0, seconds = 0;
const int maxFeeds = 3;  // Only 3 slots now (A, B, C)
int alarmHour[maxFeeds] = { -1, -1, -1 };
int alarmMinute[maxFeeds] = { -1, -1, -1 };
bool alarmSet[maxFeeds] = { false, false, false };
bool alarmTriggered[maxFeeds] = { false, false, false };

int buzzer = 4;
int servoPin = 15;
int retry = 0;
const int maxRetries = 20;

unsigned long previousMillis = 0;
unsigned long lastAutoFeedTime = 0;  // Track last auto feed time
int autoFeedInterval = 0;            // Auto feed interval in ms (set from the app)

unsigned long interval = 5000;  // 5 seconds for other checks

// Set from the app. The angles are the original values; the original used 10 turns.
int feedTurns = 3;
int closedAngle = 40;
int openAngle = 70;

// Added: control from the app
const int feedWindow = 20;    // seconds; a feed time may start this late if the feeder was busy
FeederData feederData;
String pendingCommand;        // from the app, carried out by loop()
bool settingsArrived = false;
bool feedingNow = false;
bool gateOpen = false;
unsigned long gateOpenedAt = 0;
int doorAngle = -1;           // where the door servo is now, -1 until it first moves
unsigned long lastTempAt = 0;

// Function declarations
void applySettings();
void background();
void waitMs(unsigned long ms);
void showPortal();
void handleApp();
bool waterFull();
bool dailyLimitReached();
void stuckAlert();
void feedNow();
void closeGate();
void setDoor(Settings::Door position);
void moveDoor();
void startFeed(const char* trigger);
void endFeed();
uint32_t localMinute();
void updateClock();
void displayTime();
void checkAlarms();
void autoFeed();
void soundBuzzer(int times, int duration);
void moveServoSlowly(int startAngle, int endAngle);
void publishFeederData(String value1, String value2, String value3, String value4, String value5);

void setup() {
  Serial.begin(115200);
  pinMode(buzzer, OUTPUT);
  
  pinMode(relayWater, OUTPUT);
  pinMode(relayTemp, OUTPUT);
  digitalWrite(relayWater, HIGH); 
  digitalWrite(relayTemp, HIGH);

  pinMode(18, INPUT);  // LDR for food jar
  pinMode(19, INPUT);  // LDR for food tray

  Settings::load();
  applySettings();
  Sensors::begin();
  SetupButton::begin();
  Cloud::begin();

  feederServo.attach(servoPin);
  feederServo.write(closedAngle);
  
  if (Settings::door() != Settings::Door::Unknown) setDoor(Settings::door()); // as it was before the power cut
  
  dht.begin();

  lcd.init();
  lcd.backlight();
  lcd.setCursor(0, 0);
  lcd.print("Connecting WiFi");

  WiFi.persistent(false); // Settings stores the Wi-Fi details
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false); // answers the app faster
  if (Settings::network.hasKey()) {
    WiFi.begin(Settings::network.ssid.c_str(), Settings::network.password.c_str());
    Cloud::configure(Settings::network.key);
  } else {
    Portal::open(); // a new feeder: open its own Wi-Fi for the setup page
  }
  unsigned long wifiStart = millis();
  // Carries on when the feeder has its Wi-Fi and key, and the setup page has closed.
  while (WiFi.status() != WL_CONNECTED || !Settings::network.hasKey() || Portal::active()) {
    waitMs(500); // the setup button works here too
    if (Portal::active()) showPortal();
    else if (WiFi.status() != WL_CONNECTED && millis() - wifiStart > WIFI_WAIT_MS) Portal::open(true);
    Serial.print(".");
  }
  Serial.println("WiFi connected");

  configTime(gmtOffset_sec, daylightOffset_sec, ntpServer);
  lcd.clear();
  lcd.setCursor(0, 0);
  lcd.print("Syncing NTP...");
  struct tm timeinfo;

  while (retry < maxRetries) {
    if (getLocalTime(&timeinfo)) {
      Serial.println("Time obtained from NTP.");
      break;
    }
    waitMs(500);
    Serial.println("Waiting for time...");
    retry++;
  }

  if (retry == maxRetries) {
    Serial.println("Failed to get NTP time after 20 tries, setting to 00:00:00");
    memset(&timeinfo, 0, sizeof(timeinfo));
    timeinfo.tm_hour = 0;
    timeinfo.tm_min = 0;
    timeinfo.tm_sec = 0;
  }

  lcd.clear();
}

void loop() {
  handleApp();
  if (FeedLog::takeStuck()) stuckAlert();

  // Soil water sensor logic
  int waterVal = analogRead(waterSensorPin);
  if (waterVal < 3500) {
    waterTankStatus = "Available";
    digitalWrite(relayWater, HIGH); // Off if available
  } else {
    waterTankStatus = "Empty";
    digitalWrite(relayWater, waterFull() ? HIGH : LOW); // On if empty, until the level sensor reads 80%
  }

  // DHT11 and Temperature Relay logic
  float t = dht.readTemperature();
  if (!isnan(t)) {
    realtem = t;
    lastTempAt = millis();
    Sensors::airTemperature = t;
    if (realtem > set_temperature) {
      digitalWrite(relayTemp, LOW); // Relay 17 ON
    } else {
      digitalWrite(relayTemp, HIGH);  // Relay 17 OFF
    }
  }

  updateClock();
  if (Portal::active()) showPortal();
  autoFeed();
  // Same 1 second pause as before, but it ends at once when the app asks for something.
  unsigned long start = millis();
  while (millis() - start < 1000 && !pendingCommand.length() && !settingsArrived) waitMs(1);
}

void updateClock() {
  struct tm timeinfo;
  if (getLocalTime(&timeinfo, 10)) { // without a limit it blocks for 5 seconds while the time is unknown
    hours = timeinfo.tm_hour;
    minutes = timeinfo.tm_min;
    seconds = timeinfo.tm_sec;

    displayTime();
    checkAlarms();
  }
}

void displayTime() {
  if (Portal::active()) return;
  lcd.clear();
  lcd.setCursor(0, 0);
  // Row 1: Time, Auto Interval, and Set Temperature at the end
  lcd.printf("%02d:%02d:%02d %dm T%d", hours, minutes, seconds, autoFeedInterval / 60000, set_temperature);

  lcd.setCursor(0, 1);
  for (int i = 0; i < maxFeeds; i++) {
    if (alarmSet[i]) {
      lcd.print((char)('A' + i));
      lcd.print(":");
      lcd.printf("%02d:%02d ", alarmHour[i], alarmMinute[i]);
    }
  }
}

void checkAlarms() {
  int jarStatus = digitalRead(18);   // HIGH = Empty
  int trayStatus = digitalRead(19);  // HIGH = Food already present

  String jarFood = (jarStatus == LOW) ? "Empty" : "Available";
  String foodTray = (trayStatus == LOW) ? "Empty" : "Available";

  // Updated Payload: jarfood, foodtray, temperature, watertank, status
  publishFeederData(jarFood, foodTray, String(realtem), waterTankStatus, "Waiting for update");

  for (int i = 0; i < maxFeeds; i++) {
    if (alarmSet[i] && hours == alarmHour[i] && minutes == alarmMinute[i] && seconds < feedWindow && !alarmTriggered[i] && Settings::lastFired(i) != localMinute()) {
      Settings::setLastFired(i, localMinute()); // saved, so a restart cannot feed twice
      const char* trigger = i == 0 ? "A" : i == 1 ? "B" : "C";
      if (jarStatus == LOW) {
        publishFeederData(jarFood, foodTray, String(realtem), waterTankStatus, "Jar Empty");
        FeedLog::skipped(trigger, "jar_empty");
        lcd.clear();
        lcd.setCursor(0, 0);
        lcd.print("Feeding Failed!");
        lcd.setCursor(0, 1);
        lcd.print("Jar Empty");
        soundBuzzer(5, 100);
        alarmTriggered[i] = true;
        waitMs(5000);
        return; 
      }
      if (trayStatus == HIGH) {
        publishFeederData(jarFood, foodTray, String(realtem), waterTankStatus, "Tray Has Food");
        FeedLog::skipped(trigger, "tray_full");
        lcd.clear();
        lcd.setCursor(0, 0);
        lcd.print("Tray Has Food");
        lcd.setCursor(0, 1);
        lcd.print("Skip Feeding");
        soundBuzzer(5, 100);
        alarmTriggered[i] = true;
        waitMs(5000);
        return; 
      }

      if (dailyLimitReached()) {
        publishFeederData(jarFood, foodTray, String(realtem), waterTankStatus, "Daily Limit Reached");
        FeedLog::skipped(trigger, "limit");
        lcd.clear();
        lcd.setCursor(0, 0);
        lcd.print("Daily Limit");
        lcd.setCursor(0, 1);
        lcd.print("Skip Feeding");
        soundBuzzer(5, 100);
        alarmTriggered[i] = true;
        waitMs(5000);
        return;
      }

      publishFeederData(jarFood, foodTray, String(realtem), waterTankStatus, "Feeding Food");
      soundBuzzer(3, 50);
      lcd.clear();
      lcd.setCursor(0, 0);
      lcd.print("Feeding Slot ");
      lcd.print((char)('A' + i));
      startFeed(trigger);
      for (int j = 0; j < feedTurns; j++) {
        moveServoSlowly(closedAngle, openAngle);
        moveServoSlowly(openAngle, closedAngle);
        Cloud::loop();
      }
      endFeed();
      publishFeederData(jarFood, foodTray, String(realtem), waterTankStatus, "Feeding Food");
      waitMs(5000);
      alarmTriggered[i] = true;
    }
    if (seconds >= feedWindow) {
      alarmTriggered[i] = false;
    }
  }
}

void autoFeed() {
  unsigned long currentMillis = millis();

  if (autoFeedInterval == 0) {
    lastAutoFeedTime = currentMillis;
  }
  if (autoFeedInterval > 0 && currentMillis - lastAutoFeedTime >= autoFeedInterval) {
    lastAutoFeedTime = currentMillis;

    int jarStatus = digitalRead(18);   // LDR for food jar
    int trayStatus = digitalRead(19);  // LDR for food tray

    String jarFood = (jarStatus == LOW) ? "Empty" : "Available";
    String foodTray = (trayStatus == LOW) ? "Empty" : "Available";

    publishFeederData(jarFood, foodTray, String(realtem), waterTankStatus, "Waiting for auto feed");

    if (jarStatus == LOW) {
      lcd.clear();
      lcd.setCursor(0, 0);
      lcd.print("Auto Feed Failed");
      lcd.setCursor(0, 1);
      lcd.print("Jar Empty");
      soundBuzzer(5, 100);
      publishFeederData(jarFood, foodTray, String(realtem), waterTankStatus, "Auto Feed Failed: Jar Empty");
      FeedLog::skipped("interval", "jar_empty");
      return; 
    }

    if (trayStatus == HIGH) {
      lcd.clear();
      lcd.setCursor(0, 0);
      lcd.print("Auto Feed Skipped");
      lcd.setCursor(0, 1);
      lcd.print("Tray Has Food");
      soundBuzzer(5, 100);
      publishFeederData(jarFood, foodTray, String(realtem), waterTankStatus, "Auto Feed Skipped: Tray Has Food");
      FeedLog::skipped("interval", "tray_full");
      return; 
    }

    if (dailyLimitReached()) {
      publishFeederData(jarFood, foodTray, String(realtem), waterTankStatus, "Daily Limit Reached");
      FeedLog::skipped("interval", "limit");
      lcd.clear();
      lcd.setCursor(0, 0);
      lcd.print("Daily Limit");
      lcd.setCursor(0, 1);
      lcd.print("Skip Feeding");
      soundBuzzer(5, 100);
      return;
    }

    soundBuzzer(3, 50);
    lcd.clear();
    lcd.setCursor(0, 0);
    lcd.print("Auto Feeding");

    startFeed("interval");
    for (int j = 0; j < feedTurns; j++) {
      moveServoSlowly(closedAngle, openAngle);
      moveServoSlowly(openAngle, closedAngle);
      Cloud::loop();
    }
    endFeed();

    lcd.clear();
    lcd.setCursor(0, 0);
    lcd.print("Auto Feed Done");

    publishFeederData(jarFood, foodTray, String(realtem), waterTankStatus, "Auto Feed Done");
    waitMs(1000);
  }
}


void soundBuzzer(int times, int duration) {
  for (int i = 0; i < times; i++) {
    digitalWrite(buzzer, HIGH);
    delay(duration);
    digitalWrite(buzzer, LOW);
    delay(duration);
  }
}

void moveServoSlowly(int startAngle, int endAngle) {
  int step = (endAngle > startAngle) ? 1 : -1;
  for (int pos = startAngle; pos != endAngle; pos += step) {
    feederServo.write(pos);
    delay(10);
  }
}

void publishFeederData(String value1, String value2, String value3, String value4, String value5) {
  // payload: jarfood, foodtray, temperature, watertank, status
  String payload = value1 + "," + value2 + "," + value3 + "," + value4 + "," + value5;
  bool changed = value5 != feederData.status;
  feederData.jarFood = value1;
  feederData.foodTray = value2;
  feederData.temperature = value3.toFloat();
  feederData.temperatureKnown = lastTempAt && millis() - lastTempAt < 15000;
  feederData.waterTank = value4;
  feederData.status = value5;
  feederData.cooling = digitalRead(relayTemp) == LOW;
  feederData.pump = digitalRead(relayWater) == LOW;
  if (changed) Cloud::publish();
  Cloud::loop();
  Serial.print("Published to the app: ");
  Serial.println(payload);
}

// ---------- Added for the new app, sensors and button ----------

/** Copies the settings made in the app into the original variables. */
void applySettings() {
  const FeederConfig& c = Settings::config;
  for (int i = 0; i < maxFeeds; i++) {
    alarmSet[i] = c.slots[i].enabled;
    alarmHour[i] = alarmSet[i] ? c.slots[i].hour : -1;
    alarmMinute[i] = alarmSet[i] ? c.slots[i].minute : -1;
  }
  autoFeedInterval = c.intervalMin * 60000;
  set_temperature = c.targetTempC;
  gmtOffset_sec = c.tzOffsetMin * 60L;
  feedTurns = c.cycles;
  closedAngle = c.closedDeg;
  openAngle = c.openDeg;
}

/** Only notes that settings arrived: this can be called in the middle of a feed. */
void onSettings() { settingsArrived = true; }

const char* gateState() { return feedingNow || FeedLog::measuring() ? "feeding" : gateOpen ? "open" : "closed"; }

const char* doorState() {
  const Settings::Door d = Settings::door();
  return d == Settings::Door::Unknown ? nullptr : d == Settings::Door::Open ? "open" : "closed";
}

const char* onCommand(const String& name) {
  // The door has its own servo, so it does not wait for a feed or a measurement.
  if (name == "door_open" || name == "door_close") {
    setDoor(name == "door_open" ? Settings::Door::Open : Settings::Door::Closed);
    return nullptr;
  }
  if (name != "feed" && name != "gate_open" && name != "gate_close" && name != "beep") return "Unknown command";
  if (feedingNow || FeedLog::measuring() || pendingCommand.length()) return "The feeder is busy. Try again in a few seconds";
  if (name == "feed" && digitalRead(18) == LOW) {
    FeedLog::skipped("manual", "jar_empty");
    return "Jar empty";
  }
  pendingCommand = name;
  return nullptr;
}

/** Carries out what the app asked for. Only called from loop(), never during a feed. */
void handleApp() {
  if (settingsArrived) {
    settingsArrived = false;
    long oldOffset = gmtOffset_sec;
    if (gateOpen) closeGate(); // with the old angles, before they change
    applySettings();
    feederServo.write(closedAngle);
    if (gmtOffset_sec != oldOffset) configTime(gmtOffset_sec, daylightOffset_sec, ntpServer);
    soundBuzzer(1, 100);
  }
  String command = pendingCommand;
  pendingCommand = "";
  if (command == "feed") feedNow();
  else if (command == "gate_open") {
    if (!gateOpen) {
      FeedLog::start("gate");
      moveServoSlowly(closedAngle, openAngle);
    }
    gateOpen = true;
    gateOpenedAt = millis();
    Cloud::publish();
  } else if (command == "gate_close") closeGate();
  else if (command == "beep") soundBuzzer(3, 150);

  if (gateOpen && millis() - gateOpenedAt > GATE_MAX_OPEN_MS) closeGate();
}

/** "Feed now" in the app. Like the auto feed, but food in the tray does not stop it. */
void feedNow() {
  publishFeederData(feederData.jarFood, feederData.foodTray, String(realtem), waterTankStatus, "Feeding Food");
  soundBuzzer(3, 50);
  lcd.clear();
  lcd.setCursor(0, 0);
  lcd.print("Feeding Now");
  startFeed("manual");
  for (int j = 0; j < feedTurns; j++) {
    moveServoSlowly(closedAngle, openAngle);
    moveServoSlowly(openAngle, closedAngle);
    Cloud::loop();
  }
  endFeed();
}

/** The new water level sensor stops the pump. Without a reading, only the original sensor decides. */
bool waterFull() {
  static bool full = false;
  if (!Sensors::water.ok) full = false;
  else if (Sensors::water.pct >= PUMP_STOP_PCT) full = true;
  else if (Sensors::water.pct < PUMP_AGAIN_PCT) full = false; // the gap stops it switching on and off
  return full;
}

/** Only for feed times and auto feed. "Feed now" is always allowed. */
bool dailyLimitReached() {
  const int limit = Settings::config.dailyLimitG;
  return limit > 0 && FeedLog::today() >= limit;
}

/** The gate moved but the jar did not get lighter. */
void stuckAlert() {
  publishFeederData(feederData.jarFood, feederData.foodTray, String(realtem), waterTankStatus, "Food Stuck");
  lcd.clear();
  lcd.setCursor(0, 0);
  lcd.print("Food Stuck!");
  lcd.setCursor(0, 1);
  lcd.print("Check the gate");
  soundBuzzer(5, 100);
  waitMs(3000);
}

void startFeed(const char* trigger) {
  if (gateOpen) closeGate();
  feedingNow = true;
  FeedLog::start(trigger);
  Cloud::publish(); // show it in the app before the gate moves
  Cloud::loop();
}

void endFeed() {
  feedingNow = false;
  FeedLog::stop();
}

void closeGate() {
  if (!gateOpen) return;
  moveServoSlowly(openAngle, closedAngle);
  gateOpen = false;
  FeedLog::stop();
  Cloud::publish();
}

/** Remembers where the door must be. moveDoor() takes it there. */
void setDoor(Settings::Door position) {
  Settings::saveDoor(position);
  Cloud::publish();
}

/** Moves the cage door 1 degree per 10 ms, the same speed as the food gate, without stopping the rest. */
void moveDoor() {
  static unsigned long last = 0;
  if (Settings::door() == Settings::Door::Unknown || millis() - last < 10) return;
  const int target = Settings::door() == Settings::Door::Open ? Settings::config.doorOpenDeg : Settings::config.doorClosedDeg;
  if (doorAngle == target) return;
  last = millis();
  if (doorAngle < 0) { // first move since power on: the servo's own position is not known
    doorServo.attach(PIN_DOOR);
    doorAngle = target;
  } else doorAngle += target > doorAngle ? 1 : -1;
  doorServo.write(doorAngle);
}

uint32_t localMinute() { return (FeedLog::now() + gmtOffset_sec) / 60; }

/** delay(), but the sensors, setup page and app connection keep working. */
void waitMs(unsigned long ms) {
  unsigned long start = millis();
  do {
    background();
    delay(1);
  } while (millis() - start < ms);
}

void background() {
  moveDoor();
  Sensors::loop();
  FeedLog::loop();
  if (waterFull()) digitalWrite(relayWater, HIGH); // also during long pauses
  Cloud::loop();
  if (SetupButton::longPressed()) {
    soundBuzzer(2, 80);
    if (Portal::active()) Portal::close();
    else Portal::open();
  }
  Portal::loop();
}

void showPortal() {
  lcd.clear();
  lcd.setCursor(0, 0);
  lcd.print(Portal::line(0));
  lcd.setCursor(0, 1);
  lcd.print(Portal::line(1));
}
