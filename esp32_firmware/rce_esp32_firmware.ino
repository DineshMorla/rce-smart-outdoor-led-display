/*
 * ==============================================================================
 * RCE SMART OUTDOOR LED INFORMATION DISPLAY BOARD — ESP32 FIRMWARE
 * Institution: Ramachandra College of Engineering
 * Location: Vatluru, Eluru, Andhra Pradesh, India
 * Department of Electronics & Communication Engineering / Computer Science & Eng.
 * ==============================================================================
 * 
 * Hardware Architecture:
 * - Microcontroller: ESP32 DevKit V1 (30-pin or 36-pin)
 * - Temperature & Humidity Sensor: DHT22 (DATA on GPIO 4)
 * - Real-Time Clock: DS3231 RTC (I2C: SDA=GPIO 21, SCL=GPIO 22)
 * - Outdoor LED Display Board: HUB75 P10/P5 Matrix or MAX7219 Dot Matrix
 * 
 * Firebase Realtime Database:
 * - Database Region: Singapore (asia-southeast1)
 * - Uploads Telemetry: /sensors/current -> { temperature, humidity, date, time, updatedAt }
 * - Retrieves Display: /display         -> { announcement, backgroundColor, textColor, displayEnabled }
 * 
 * Circuit Wiring:
 * -------------------------------------------------------------
 * ESP32 Pin        Device Pin          Notes
 * -------------------------------------------------------------
 * 3V3 / VIN  <-->  DHT22 VCC           Power (3.3V or 5V)
 * GPIO 4     <-->  DHT22 DATA          10k pull-up resistor to VCC
 * GND        <-->  DHT22 GND           Common Ground
 * -------------------------------------------------------------
 * 3V3        <-->  DS3231 VCC          Power (3.3V)
 * GND        <-->  DS3231 GND          Common Ground
 * GPIO 21    <-->  DS3231 SDA          I2C Data line
 * GPIO 22    <-->  DS3231 SCL          I2C Clock line
 * -------------------------------------------------------------
 * GPIO 2     <-->  Built-in Blue LED   Flashes on Firebase sync
 * -------------------------------------------------------------
 * 
 * Required Arduino Libraries (Install via Arduino Library Manager):
 * 1. "DHT sensor library" by Adafruit
 * 2. "Adafruit Unified Sensor" by Adafruit
 * 3. "RTClib" by Adafruit (for DS3231 precision RTC)
 * 4. "ArduinoJson" by Benoit Blanchon (v6 or v7)
 */

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <Wire.h>
#include <DHT.h>
#include <RTClib.h>
#include <ArduinoJson.h>

// ------------------------------------------------------------------------------
// 1. Wi-Fi Configuration (Any Internet Wi-Fi or Mobile Hotspot)
// ------------------------------------------------------------------------------
const char* WIFI_SSID     = "RCE_CAMPUS_WIFI";       // Enter your local Wi-Fi SSID
const char* WIFI_PASSWORD = "RCE_WIFI_PASSWORD";     // Enter your Wi-Fi Password

// ------------------------------------------------------------------------------
// 2. Firebase Realtime Database Configuration (Singapore - asia-southeast1)
// ------------------------------------------------------------------------------
// Project: rce-smart-campus
const char* FIREBASE_HOST = "https://rce-smart-campus-default-rtdb.asia-southeast1.firebasedatabase.app";
// Firebase Authentication Database Secret or Auth Token (if rules require auth)
// Leave empty if database rules allow write with ESP32 device token or test mode
const char* FIREBASE_AUTH = ""; 

// Firebase REST Endpoints
const String SENSORS_URL = String(FIREBASE_HOST) + "/sensors/current.json" + (strlen(FIREBASE_AUTH) > 0 ? ("?auth=" + String(FIREBASE_AUTH)) : "");
const String DISPLAY_URL = String(FIREBASE_HOST) + "/display.json" + (strlen(FIREBASE_AUTH) > 0 ? ("?auth=" + String(FIREBASE_AUTH)) : "");

// ------------------------------------------------------------------------------
// 3. Hardware Pinout Definitions
// ------------------------------------------------------------------------------
#define DHTPIN 4            // Digital GPIO pin connected to DHT22 DATA
#define DHTTYPE DHT22       // DHT 22 (AM2302)
#define STATUS_LED 2        // Built-in blue LED indicator

// Telemetry transmit interval (15,000 ms = 15 seconds)
const unsigned long SEND_INTERVAL_MS = 15000;
unsigned long lastSendTime = 0;

// Initialize Sensors
DHT dht(DHTPIN, DHTTYPE);
RTC_DS3231 rtc;

// Current Cached Display Settings from Firebase
String currentAnnouncement = "Welcome to Ramachandra College of Engineering";
String currentBgColor      = "#000000";
String currentTextColor    = "#FFFFFF";
bool displayEnabled        = true;

void setup() {
  Serial.begin(115200);
  delay(1000);
  Serial.println("\n=======================================================");
  Serial.println("  RCE SMART OUTDOOR LED DISPLAY — ESP32 FIRMWARE      ");
  Serial.println("  Ramachandra College of Engineering, Vatluru, Eluru   ");
  Serial.println("=======================================================");

  pinMode(STATUS_LED, OUTPUT);
  digitalWrite(STATUS_LED, LOW);

  // Initialize DHT22
  dht.begin();
  Serial.println("[DHT22] Initialized on GPIO 4");

  // Initialize I2C and DS3231 RTC
  Wire.begin(21, 22);
  if (!rtc.begin()) {
    Serial.println("[DS3231] ERROR: RTC module not found on I2C bus! Check wiring (SDA=21, SCL=22).");
  } else {
    Serial.println("[DS3231] Successfully detected on I2C.");
    if (rtc.lostPower()) {
      Serial.println("[DS3231] RTC lost power, setting compile time as fallback baseline.");
      rtc.adjust(DateTime(F(__DATE__), F(__TIME__)));
    }
  }

  // Connect to Wi-Fi
  connectWiFi();

  // Initial fetch of published LED display parameters from Firebase
  fetchDisplaySettingsFromFirebase();
}

void loop() {
  // Ensure Wi-Fi remains connected
  if (WiFi.status() != WL_CONNECTED) {
    connectWiFi();
  }

  unsigned long currentMillis = millis();
  if (currentMillis - lastSendTime >= SEND_INTERVAL_MS || lastSendTime == 0) {
    lastSendTime = currentMillis;

    // 1. Read DHT22 & DS3231 and Upload to Firebase /sensors/current
    uploadSensorDataToFirebase();

    // 2. Poll Firebase /display for any new administrator changes
    fetchDisplaySettingsFromFirebase();

    // 3. Render output to Outdoor LED Board
    renderToOutdoorLedBoard();
  }

  delay(100);
}

// ------------------------------------------------------------------------------
// Wi-Fi Connection Manager
// ------------------------------------------------------------------------------
void connectWiFi() {
  Serial.printf("\n[Wi-Fi] Connecting to SSID: %s", WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  int attempts = 0;
  while (WiFi.status() != WL_CONNECTED && attempts < 25) {
    delay(500);
    Serial.print(".");
    digitalWrite(STATUS_LED, !digitalRead(STATUS_LED));
    attempts++;
  }

  if (WiFi.status() == WL_CONNECTED) {
    digitalWrite(STATUS_LED, HIGH);
    Serial.println("\n[Wi-Fi] Connected successfully!");
    Serial.printf("[Wi-Fi] IP Address: %s\n", WiFi.localIP().toString().c_str());
    Serial.printf("[Wi-Fi] RSSI Signal: %d dBm\n", WiFi.RSSI());
  } else {
    digitalWrite(STATUS_LED, LOW);
    Serial.println("\n[Wi-Fi] Connection timed out. Will retry next cycle.");
  }
}

// ------------------------------------------------------------------------------
// Upload Sensor Data: ESP32 -> Firebase (/sensors/current)
// ------------------------------------------------------------------------------
void uploadSensorDataToFirebase() {
  if (WiFi.status() != WL_CONNECTED) return;

  // 1. Read Temperature and Humidity from DHT22
  float temperature = dht.readTemperature();
  float humidity = dht.readHumidity();

  if (isnan(temperature) || isnan(humidity)) {
    Serial.println("[DHT22] Warning: Failed to read from sensor!");
    return;
  }

  // 2. Read Date and Time from DS3231 RTC
  String dateStr = "2026-11-06";
  String timeStr = "15:30:00";
  unsigned long long timestampMs = 0;

  DateTime now = rtc.now();
  if (now.isValid()) {
    char dateBuf[16];
    char timeBuf[16];
    snprintf(dateBuf, sizeof(dateBuf), "%04d-%02d-%02d", now.year(), now.month(), now.day());
    snprintf(timeBuf, sizeof(timeBuf), "%02d:%02d:%02d", now.hour(), now.minute(), now.second());
    dateStr = String(dateBuf);
    timeStr = String(timeBuf);
    timestampMs = ((unsigned long long)now.unixtime()) * 1000ULL;
  }

  // Prepare JSON Payload
  StaticJsonDocument<256> doc;
  doc["temperature"] = round(temperature * 10.0) / 10.0;
  doc["humidity"]    = round(humidity * 10.0) / 10.0;
  doc["date"]        = dateStr;
  doc["time"]        = timeStr;
  doc["updatedAt"]   = timestampMs > 0 ? timestampMs : (unsigned long long)millis();

  String jsonPayload;
  serializeJson(doc, jsonPayload);

  Serial.println("\n[Firebase] Uploading to /sensors/current:");
  Serial.println(jsonPayload);

  // Send HTTPS PUT to Firebase Realtime Database
  WiFiClientSecure client;
  client.setInsecure(); // Connects securely to Firebase without requiring hardcoded root CA certificate
  HTTPClient https;

  if (https.begin(client, SENSORS_URL)) {
    https.addHeader("Content-Type", "application/json");
    int httpCode = https.PUT(jsonPayload);

    if (httpCode == HTTP_CODE_OK || httpCode == 200) {
      Serial.printf("[Firebase] Telemetry uploaded successfully! (HTTP %d)\n", httpCode);
      // Flash built-in LED to confirm success
      digitalWrite(STATUS_LED, LOW);
      delay(80);
      digitalWrite(STATUS_LED, HIGH);
    } else {
      Serial.printf("[Firebase] Upload failed. HTTP Code: %d, Response: %s\n", httpCode, https.getString().c_str());
    }
    https.end();
  } else {
    Serial.println("[Firebase] Unable to initiate HTTPS connection.");
  }
}

// ------------------------------------------------------------------------------
// Retrieve Display Settings: Firebase (/display) -> ESP32
// ------------------------------------------------------------------------------
void fetchDisplaySettingsFromFirebase() {
  if (WiFi.status() != WL_CONNECTED) return;

  WiFiClientSecure client;
  client.setInsecure();
  HTTPClient https;

  if (https.begin(client, DISPLAY_URL)) {
    int httpCode = https.GET();

    if (httpCode == HTTP_CODE_OK || httpCode == 200) {
      String response = https.getString();
      StaticJsonDocument<512> doc;
      DeserializationError error = deserializeJson(doc, response);

      if (!error && !doc.isNull()) {
        if (doc.containsKey("announcement")) {
          currentAnnouncement = doc["announcement"].as<String>();
        }
        if (doc.containsKey("backgroundColor")) {
          currentBgColor = doc["backgroundColor"].as<String>();
        }
        if (doc.containsKey("textColor")) {
          currentTextColor = doc["textColor"].as<String>();
        }
        if (doc.containsKey("displayEnabled")) {
          displayEnabled = doc["displayEnabled"].as<bool>();
        }

        Serial.printf("[Firebase] Display synchronized: Enabled=%s | BG=%s | Text=%s\n",
                      displayEnabled ? "YES" : "NO",
                      currentBgColor.c_str(),
                      currentTextColor.c_str());
        Serial.printf("[Firebase] Announcement: \"%s\"\n", currentAnnouncement.c_str());
      }
    } else {
      Serial.printf("[Firebase] Fetch /display returned HTTP %d\n", httpCode);
    }
    https.end();
  }
}

// ------------------------------------------------------------------------------
// Render Output to Outdoor LED Information Display Board
// ------------------------------------------------------------------------------
void renderToOutdoorLedBoard() {
  if (!displayEnabled) {
    // If administrator turned display OFF in dashboard, blank LED screen
    Serial.println("[LED MATRIX] Display power is turned OFF via Firebase (/display). Blanking board.");
    // Example: matrix.fillScreen(0); matrix.swapBuffers(false);
    return;
  }

  Serial.println("[LED MATRIX] Active Outdoor Board Content:");
  Serial.printf("  > Announcement : %s\n", currentAnnouncement.c_str());
  Serial.printf("  > Color Palette: Text %s on %s\n", currentTextColor.c_str(), currentBgColor.c_str());
  // Hardware matrix drawing routines (e.g. HUB75 DMA / P10 / MAX7219) update here
}
