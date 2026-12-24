#include <Wire.h>
#include <LiquidCrystal_I2C.h>
#include <Keypad.h>
#include <WiFi.h>
#include "time.h"
#include <ESP32Servo.h>
#include <PubSubClient.h>
#include <DHT.h>

// WiFi credentials
const char* ssid = "pet";
const char* password = "12121212";
const char* ntpServer = "asia.pool.ntp.org";
const long gmtOffset_sec = 6 * 3600;
const int daylightOffset_sec = 0;

// MQTT broker
const char* mqtt_server = "broker.emqx.io";
WiFiClient espClient;
PubSubClient client(espClient);

Servo feederServo;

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

const byte ROWS = 4;
const byte COLS = 4;
char keys[ROWS][COLS] = {
  { '1', '2', '3', 'A' },
  { '4', '5', '6', 'B' },
  { '7', '8', '9', 'C' },
  { '*', '0', '#', 'D' }
};
byte rowPins[ROWS] = { 13, 12, 14, 27 };
byte colPins[COLS] = { 26, 25, 33, 32 };

Keypad keypad = Keypad(makeKeymap(keys), rowPins, colPins, ROWS, COLS);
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
int autoFeedInterval = 0;            // Auto feed interval in minutes (set via keypad)

unsigned long interval = 5000;  // 5 seconds for other checks

// Function declarations
void viewOrSetAlarm(int slot);
void getTimeInputWithColon(int& hour, int& minute); 

void setup() {
  Serial.begin(115200);
  pinMode(buzzer, OUTPUT);
  
  pinMode(relayWater, OUTPUT);
  pinMode(relayTemp, OUTPUT);
  digitalWrite(relayWater, HIGH); 
  digitalWrite(relayTemp, HIGH);

  pinMode(18, INPUT);  // LDR for food jar
  pinMode(19, INPUT);  // LDR for food tray

    feederServo.attach(servoPin);
  feederServo.write(40);
  
  dht.begin();

  lcd.init();
  lcd.backlight();
  lcd.setCursor(0, 0);
  lcd.print("Connecting WiFi");

  WiFi.begin(ssid, password);
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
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
    delay(500);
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


  client.setServer(mqtt_server, 1883);
  client.setCallback(callback);
  connectMQTT();
}

void loop() {
  if (!client.connected()) {
    connectMQTT();
  }
  client.loop();
  
  // Soil water sensor logic
  int waterVal = analogRead(waterSensorPin);
  if (waterVal < 3500) {
    waterTankStatus = "Available";
    digitalWrite(relayWater, HIGH); // Off if available
  } else {
    waterTankStatus = "Empty";
    digitalWrite(relayWater, LOW); // On if empty
  }

  // DHT11 and Temperature Relay logic
  float t = dht.readTemperature();
  if (!isnan(t)) {
    realtem = t;
    if (realtem > set_temperature) {
      digitalWrite(relayTemp, LOW); // Relay 17 ON
    } else {
      digitalWrite(relayTemp, HIGH);  // Relay 17 OFF
    }
  }

  updateClock();
  handleKeypad();
  autoFeed();
  delay(1000);
}

void updateClock() {
  struct tm timeinfo;
  if (getLocalTime(&timeinfo)) {
    hours = timeinfo.tm_hour;
    minutes = timeinfo.tm_min;
    seconds = timeinfo.tm_sec;

    displayTime();
    checkAlarms();
  }
}

void displayTime() {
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
    if (alarmSet[i] && hours == alarmHour[i] && minutes == alarmMinute[i] && seconds == 0 && !alarmTriggered[i]) {
      if (jarStatus == LOW) {
        publishFeederData(jarFood, foodTray, String(realtem), waterTankStatus, "Jar Empty");
        lcd.clear();
        lcd.setCursor(0, 0);
        lcd.print("Feeding Failed!");
        lcd.setCursor(0, 1);
        lcd.print("Jar Empty");
        soundBuzzer(5, 100);
        alarmTriggered[i] = true;
        delay(5000);
        return; 
      }
      if (trayStatus == HIGH) {
        publishFeederData(jarFood, foodTray, String(realtem), waterTankStatus, "Tray Has Food");
        lcd.clear();
        lcd.setCursor(0, 0);
        lcd.print("Tray Has Food");
        lcd.setCursor(0, 1);
        lcd.print("Skip Feeding");
        soundBuzzer(5, 100);
        alarmTriggered[i] = true;
        delay(5000);
        return; 
      }

      publishFeederData(jarFood, foodTray, String(realtem), waterTankStatus, "Feeding Food");
      soundBuzzer(3, 50);
      lcd.clear();
      lcd.setCursor(0, 0);
      lcd.print("Feeding Slot ");
      lcd.print((char)('A' + i));
      for (int j = 0; j < 10; j++) {
        moveServoSlowly(40, 70);
        moveServoSlowly(70, 40);
      }
      publishFeederData(jarFood, foodTray, String(realtem), waterTankStatus, "Feeding Food");
      delay(5000);
      alarmTriggered[i] = true;
    }
    if (seconds != 0) {
      alarmTriggered[i] = false;
    }
  }
}

void handleKeypad() {
  char key = keypad.getKey();
  if (key >= 'A' && key <= 'C') {
    int index = key - 'A';
    soundBuzzer(1, 50);
    viewOrSetAlarm(index);
  }
  if (key == 'D') {
    setAutoFeedInterval();
  }
}

void viewOrSetAlarm(int slot) {
  lcd.clear();
  if (alarmSet[slot]) {
    lcd.setCursor(0, 0);
    lcd.printf("Slot %c: %02d:%02d", (char)('A' + slot), alarmHour[slot], alarmMinute[slot]);
    lcd.setCursor(0, 1);
    lcd.print("#:Rem *:Exit");
    
    char choice;
    do { choice = keypad.getKey(); } while (!choice);
    
    if (choice == '#') {
      alarmHour[slot] = -1;
      alarmMinute[slot] = -1;
      alarmSet[slot] = false;
      lcd.clear();
      lcd.print("Alarm Removed");
      delay(2000);
      return;
    } else if (choice == '*') {
      return;
    }
  }

  lcd.clear();
  lcd.setCursor(0, 0);
  lcd.print("Set ");
  lcd.print((char)('A' + slot));
  lcd.print(" (HH:MM)");
  lcd.setCursor(0, 1);

  int hr, mn;
  getTimeInputWithColon(hr, mn);

  char confirmKey;
  do {
    confirmKey = keypad.getKey();
  } while (!confirmKey);

  if (confirmKey == '#') {
    if (hr >= 0 && hr <= 23 && mn >= 0 && mn <= 59) {
      alarmHour[slot] = hr;
      alarmMinute[slot] = mn;
      alarmSet[slot] = true;
      lcd.clear();
      lcd.setCursor(0, 0);
      lcd.print("Time Saved");
      lcd.setCursor(0, 1);
      lcd.printf("%02d:%02d", hr, mn);
    } else {
      lcd.clear();
      lcd.setCursor(0, 0);
      lcd.print("Not Valid Time!");
    }
  } else if (confirmKey == '*') {
    lcd.clear();
    lcd.setCursor(0, 0);
    lcd.print("Cancelled!");
  }
  delay(2000);
}

void getTimeInputWithColon(int& hour, int& minute) {
  char digits[4] = { ' ', ' ', ' ', ' ' };
  int count = 0;
  hour = 0;
  minute = 0;

  while (count < 4) {
    char key = keypad.getKey();
    if (key && key >= '0' && key <= '9') {
      digits[count] = key;
      count++;
      lcd.setCursor(0, 1);
      for (int i = 0; i < count; i++) {
        lcd.print(digits[i]);
        if (i == 1) lcd.print(':');
      }
    }
  }

  hour = (digits[0] - '0') * 10 + (digits[1] - '0');
  minute = (digits[2] - '0') * 10 + (digits[3] - '0');
}

void setAutoFeedInterval() {
  lcd.clear();
  if (autoFeedInterval > 0) {
    lcd.setCursor(0, 0);
    lcd.printf("Auto: %d min", autoFeedInterval / 60000);
    lcd.setCursor(0, 1);
    lcd.print("#:Rem *:Exit");
    
    char choice;
    do { choice = keypad.getKey(); } while (!choice);
    
    if (choice == '#') {
      autoFeedInterval = 0;
      lcd.clear();
      lcd.print("Auto Feed Reset");
      delay(2000);
      return;
    } else if (choice == '*') {
      return;
    }
  }

  lcd.clear();
  lcd.setCursor(0, 0);
  lcd.print("Set Auto Feed");
  lcd.setCursor(0, 1);
  lcd.print("Minutes:");

  int minutesInput = getNumericInput();
  if (minutesInput > 0) {
    autoFeedInterval = minutesInput * 60000;
    lcd.clear();
    lcd.setCursor(0, 0);
    lcd.print("Auto Feed Set");
    lcd.setCursor(0, 1);
    lcd.printf("%d Minutes", minutesInput);
  } else {
    lcd.clear();
    lcd.print("Cancelled");
  }
  delay(2000);
}

int getNumericInput() {
  int num = 0;
  int count = 0;
  lcd.print(">");  
  while (true) {
    char key = keypad.getKey();
    if (key) {
      if (key >= '0' && key <= '9') {
        num = num * 10 + (key - '0');
        lcd.print(key);
        count++;
      } else if (key == '#') {
        break;
      } else if (key == '*') {
        return 0; 
      }
      if (count >= 2) break;
    }
  }
  return num;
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
      return; 
    }

    soundBuzzer(3, 50);
    lcd.clear();
    lcd.setCursor(0, 0);
    lcd.print("Auto Feeding");

    for (int j = 0; j < 10; j++) {
      moveServoSlowly(40, 70);
      moveServoSlowly(70, 40);
    }

    lcd.clear();
    lcd.setCursor(0, 0);
    lcd.print("Auto Feed Done");

    publishFeederData(jarFood, foodTray, String(realtem), waterTankStatus, "Auto Feed Done");
    delay(1000);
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

void connectMQTT() {
  while (!client.connected()) {
    Serial.print("Connecting to MQTT...");
    if (client.connect("Feeder992025")) {
      Serial.println("Connected");
      client.subscribe("Feeder992025Sub");
    } else {
      Serial.print("Failed, rc=");
      Serial.print(client.state());
      delay(2000);
    }
  }
}

void callback(char* topic, byte* payload, unsigned int length) {
  soundBuzzer(1, 100);
  String msg;
  for (unsigned int i = 0; i < length; i++) {
    msg += (char)payload[i];
  }
  Serial.print("Received: ");
  Serial.println(msg);

  msg.trim(); 

  // SET TEMPERATURE VIA MQTT (T30)
  if (msg.charAt(0) == 'T' && msg.length() > 1) {
    set_temperature = msg.substring(1).toInt();
    Serial.print("New Set Temp: ");
    Serial.println(set_temperature);
    return;
  }

  // CLEAR SLOT 
  if (msg.length() == 1) {
    char slot = msg.charAt(0);
    int index = slot - 'A';
    if (index >= 0 && index < maxFeeds) {
      alarmHour[index] = -1;
      alarmMinute[index] = -1;
      alarmSet[index] = false;
      Serial.printf("Slot %c cleared via MQTT\n", slot);
      return;
    }
  }

  // SET SLOT TIME 
  if (msg.length() == 5) {
    char slot = msg.charAt(0);
    int hr = msg.substring(1, 3).toInt();
    int mn = msg.substring(3, 5).toInt();

    int index = slot - 'A';
    if (index >= 0 && index < maxFeeds && hr >= 0 && hr <= 23 && mn >= 0 && mn <= 59) {
      alarmHour[index] = hr;
      alarmMinute[index] = mn;
      alarmSet[index] = true;
      Serial.printf("Slot %c set to %02d:%02d via MQTT\n", slot, hr, mn);
    }
  }

  // SET AUTO FEED INTERVAL 
  if (msg.charAt(0) == 'D' && msg.length() > 1) {
    String intervalStr = msg.substring(1); 
    int newInterval = intervalStr.toInt(); 

    if (newInterval > 0) {
      autoFeedInterval = newInterval * 60000; 
      Serial.printf("Auto feed interval set to: %d minutes\n", newInterval);
    }
  }

  if (msg == "D") {
    autoFeedInterval = 0; 
    Serial.println("Auto feed interval reset to 0");
  }
}

void publishFeederData(String value1, String value2, String value3, String value4, String value5) {
  // payload: jarfood, foodtray, temperature, watertank, status
  String payload = value1 + "," + value2 + "," + value3 + "," + value4 + "," + value5;
  client.publish("Feeder992025Pub", payload.c_str());
  Serial.print("Published to Feeder992025Pub: ");
  Serial.println(payload);
}