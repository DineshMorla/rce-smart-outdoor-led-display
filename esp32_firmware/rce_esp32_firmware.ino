/*
 * ==============================================================================
 * RCE SMART OUTDOOR LED INFORMATION DISPLAY BOARD — ESP32 SENSOR NODE FIRMWARE
 * Institution: Ramachandra College of Engineering
 * Location: Vatluru, Eluru, Andhra Pradesh, India
 * Department of Electronics & Communication Engineering / Computer Science & Eng.
 * ==============================================================================
 * 
 * Hardware Compatibility:
 * - Microcontroller: ESP32 DevKit V1 (30-pin or 36-pin)
 * - Supported Temperature & Humidity Sensors:
 *     Option A: DHT22 / AM2302 (Digital 1-Wire Pin)
 *     Option B: BME280 / BMP280 (I2C: SDA=GPIO 21, SCL=GPIO 22)
 * 
 * Circuit Wiring (DHT22 Option - Default):
 * -------------------------------------------------------------
 * ESP32 Pin        DHT22 Pin           Notes
 * -------------------------------------------------------------
 * 3V3 / VIN  <-->  Pin 1 (VCC)         3.3V or 5V Power
 * GPIO 4     <-->  Pin 2 (DATA)        10k pull-up resistor to VCC
 * N/C        <-->  Pin 3 (No connect)  Leave floating
 * GND        <-->  Pin 4 (GND)         Common Ground
 * GPIO 2     <-->  Built-in LED        Flashes on successful HTTP POST
 * -------------------------------------------------------------
 * 
 * Required Arduino Libraries (Install via Arduino Library Manager):
 * 1. "DHT sensor library" by Adafruit
 * 2. "Adafruit Unified Sensor" by Adafruit
 * 3. (Optional for BME280) "Adafruit BME280 Library"
 */

#include <WiFi.h>
#include <HTTPClient.h>
#include <DHT.h>

// ------------------------------------------------------------------------------
// Configuration Parameters (Update with your local network settings)
// ------------------------------------------------------------------------------
const char* WIFI_SSID     = "RCE_CAMPUS_WIFI";       // Enter your local Wi-Fi SSID
const char* WIFI_PASSWORD = "RCE_WIFI_PASSWORD";   // Enter your Wi-Fi Password

// Flask Server Ingestion URL (Use PC's local IP on the same Wi-Fi network)
// Example: "http://192.168.1.150:5000/api/sensor-data"
const char* SERVER_URL    = "http://192.168.1.100:5000/api/sensor-data";

// Security API Key (MUST match SENSOR_API_KEY in backend .env file)
const char* API_KEY       = "rce_esp32_secret_token_2026";

// Unique Hardware Identifier
const char* DEVICE_ID     = "ESP32-RCE-01";

// Pinout Definitions
#define DHTPIN 4            // Digital pin connected to the DHT22 data pin
#define DHTTYPE DHT22       // DHT 22 (AM2302)
#define STATUS_LED 2        // Built-in blue LED on ESP32

// Telemetry interval in milliseconds (30,000 ms = 30 seconds)
const unsigned long SEND_INTERVAL_MS = 30000;
unsigned long lastSendTime = 0;

// Initialize DHT sensor
DHT dht(DHTPIN, DHTTYPE);

void setup() {
  Serial.begin(115200);
  delay(1000);

  pinMode(STATUS_LED, OUTPUT);
  digitalWrite(STATUS_LED, LOW);

  Serial.println("\n=======================================================");
  Serial.println(" RAMACHANDRA COLLEGE OF ENGINEERING - SENSOR NODE");
  Serial.println(" Smart Outdoor LED Information Display Board");
  Serial.println(" Device ID: " + String(DEVICE_ID));
  Serial.println("=======================================================");

  // Initialize Physical Sensor
  dht.begin();
  Serial.println("[SENSOR] DHT22 Temperature & Humidity Sensor initialized on GPIO " + String(DHTPIN));

  // Connect to Campus Wi-Fi
  connectWiFi();
}

void loop() {
  // Verify Wi-Fi connectivity and reconnect if dropped
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("[WIFI] Connection lost. Attempting reconnection...");
    connectWiFi();
  }

  // Periodic sensor read and HTTP push
  unsigned long currentMillis = millis();
  if (currentMillis - lastSendTime >= SEND_INTERVAL_MS || lastSendTime == 0) {
    lastSendTime = currentMillis;
    readAndTransmitSensorData();
  }
}

void connectWiFi() {
  Serial.print("[WIFI] Connecting to SSID: ");
  Serial.println(WIFI_SSID);

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  int attempts = 0;
  while (WiFi.status() != WL_CONNECTED && attempts < 25) {
    delay(500);
    Serial.print(".");
    attempts++;
  }

  if (WiFi.status() == WL_CONNECTED) {
    Serial.println("\n[WIFI] Connected successfully!");
    Serial.print("[WIFI] Assigned IP Address: ");
    Serial.println(WiFi.localIP());
    Serial.print("[WIFI] Signal Strength (RSSI): ");
    Serial.print(WiFi.RSSI());
    Serial.println(" dBm");
  } else {
    Serial.println("\n[WIFI] Failed to connect to Wi-Fi. Will retry in next loop cycle.");
  }
}

void readAndTransmitSensorData() {
  // Read sensor values
  float temperature = dht.readTemperature(); // Celsius
  float humidity = dht.readHumidity();       // Relative Humidity %

  // Validate readings
  if (isnan(temperature) || isnan(humidity)) {
    Serial.println("[ERROR] Failed to read from DHT sensor! Check physical wiring and pull-up resistor.");
    return;
  }

  // Sanity check physical range
  if (temperature < -40.0 || temperature > 85.0 || humidity < 0.0 || humidity > 100.0) {
    Serial.println("[ERROR] Sensor reading out of physical bounds! Skipping corrupted packet.");
    return;
  }

  Serial.printf("\n[SENSOR DATA] Temp: %.1f °C | Humidity: %.1f %%\n", temperature, humidity);

  // Prepare HTTP POST request
  if (WiFi.status() == WL_CONNECTED) {
    HTTPClient http;
    http.begin(SERVER_URL);
    http.addHeader("Content-Type", "application/json");
    http.addHeader("X-API-KEY", API_KEY);
    http.setTimeout(8000); // 8-second timeout

    // Build JSON Payload
    String jsonPayload = "{";
    jsonPayload += "\"temperature\":" + String(temperature, 1) + ",";
    jsonPayload += "\"humidity\":" + String(humidity, 1) + ",";
    jsonPayload += "\"device_id\":\"" + String(DEVICE_ID) + "\"";
    jsonPayload += "}";

    Serial.println("[HTTP] Transmitting payload to: " + String(SERVER_URL));
    Serial.println("[HTTP] Payload: " + jsonPayload);

    int httpCode = http.POST(jsonPayload);

    if (httpCode > 0) {
      Serial.printf("[HTTP] Server responded with code: %d\n", httpCode);
      if (httpCode == HTTP_CODE_OK || httpCode == HTTP_CODE_CREATED) {
        String response = http.getString();
        Serial.println("[HTTP] Response: " + response);

        // Flash status LED on success
        digitalWrite(STATUS_LED, HIGH);
        delay(200);
        digitalWrite(STATUS_LED, LOW);
      } else {
        Serial.printf("[WARNING] Server returned non-success HTTP status %d\n", httpCode);
      }
    } else {
      Serial.printf("[ERROR] HTTP POST failed, error: %s\n", http.errorToString(httpCode).c_str());
    }

    http.end();
  } else {
    Serial.println("[ERROR] Cannot transmit: Wi-Fi disconnected.");
  }
}

