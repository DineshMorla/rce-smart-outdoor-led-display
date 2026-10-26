# RCE Smart Outdoor LED Information Display Board

### An IoT Meteorological Telemetry & Digital Signage Management Platform
**Institution:** Ramachandra College of Engineering (Autonomous)  
**Location:** Vatluru, Eluru – 534007, West Godavari District, Andhra Pradesh, India  
**Accreditation:** Approved by AICTE | Permanently Affiliated to JNTUK, Kakinada | NAAC 'A' Grade  
**Departments:** Electronics & Communication Engineering / Computer Science & Engineering  

---

## 1. Project Overview

The **RCE Smart Outdoor LED Information Display Board** is an integrated IoT campus information system designed to display:
1. **Live Physical Weather Telemetry:** Ambient temperature (°C) and relative humidity (%) measured in real time by physical sensors (DHT22 / BME280) connected to an ESP32 microcontroller node deployed on the college campus.
2. **Meteorological Rain Probability & Atmospheric Conditions:** High-accuracy precipitation probability, WMO condition codes, and hourly forecasts retrieved server-side from the **Open-Meteo API** configured specifically for the campus coordinates at Vatluru, Eluru.
3. **Campus Announcements & Emergency Notices:** High-priority notices, examination schedules, placement updates, and safety alerts published dynamically by college administrators.
4. **Time & Date:** Real-time Indian Standard Time (IST, UTC+05:30) with synchronized date and ticking seconds.

---

## 2. System Architecture & Telemetry Separation

A fundamental engineering principle of this system is the **strict separation of telemetry data sources**:

```
+-------------------------------------------------------------+
|                     CAMPUS SENSORS                          |
|  ESP32 Microcontroller + DHT22 / BME280 Sensor              |
|  Transmits via Wi-Fi: POST /api/sensor-data                 |
+------------------------------+------------------------------+
                               |
                               v
+-------------------------------------------------------------+
|                  FLASK SERVER BACKEND                       |
|  - Validates temperature (-40°C to 85°C) & humidity (0-100%)|
|  - SQLite storage (weather_history.db)                      |
|  - Token Authentication (X-API-KEY header)                  |
|  - Open-Meteo Client (Rain probability & WMO code)          |
|  - Hardware Display Adapter (HUB75 P10 / Serial / Network)  |
+------------------------------+------------------------------+
                               |
             +-----------------+-----------------+
             |                                   |
             v                                   v
+---------------------------+       +---------------------------+
|    ADMIN WEB DASHBOARD    |       |   OUTDOOR LED SIGN BOARD  |
|  - Navy & Gold UI         |       |  - P10 / HUB75 LED Panel  |
|  - Real-time IST Clock    |       |  - Polls /api/display/curr|
|  - Live Matrix Simulator  |       |  - High-contrast display  |
|  - Excel / CSV Exports    |       |  - Scrolling LED Marquee  |
+---------------------------+       +---------------------------+
```

* **Physical Campus Telemetry:** Temperature and humidity displayed as the primary dashboard metrics come exclusively from the physical ESP32 sensor.
* **Precipitation Probability & Sky Conditions:** Rain probability and weather condition codes originate from the Open-Meteo API.
* **Secondary Reference Telemetry:** Open-Meteo temperature and humidity are displayed separately for comparison and **never silently substitute physical sensor readings**.
* **Simulation Transparency:** When the physical ESP32 is offline, a configurable Developer Demo Simulator can generate test readings. These are **visibly labelled everywhere as simulated demo data**.

---

## 3. Workspace Directory Layout

```
RCE_smart_display/
├── app.py                      # Main Flask application, routes, and API endpoints
├── requirements.txt            # Python dependencies (Flask, openpyxl, requests, python-dotenv)
├── .env.example                # Template of environment variables
├── .env                        # Local development environment configuration
├── README.md                   # Complete documentation and setup manual
├── templates/
│   ├── login.html              # Administrator authentication view
│   └── index.html              # Main single-page IoT control dashboard
├── static/
│   ├── css/
│   │   └── style.css           # Navy Blue & Gold styling and LED matrix simulation
│   ├── js/
│   │   └── dashboard.js        # Polling, live IST clock, Chart.js trends, LED preview
│   └── images/
│       ├── college_logo.svg    # Official RCE vector emblem placeholder
│       └── college_logo.png    # Official RCE raster logo placeholder
├── instance/
│   └── weather_history.db      # SQLite database (auto-created on startup)
├── services/
│   ├── __init__.py             # Services package definition
│   ├── weather_service.py      # Open-Meteo API integration, caching & WMO mapping
│   ├── sensor_service.py       # Sensor ingestion, SQLite persistence, and simulator
│   ├── excel_service.py        # openpyxl Excel workbook generator (RCE_Weather_Data.xlsx)
│   ├── display_service.py      # LED screen manager, publish workflow & hardware adapter
│   ├── announcement_service.py # Campus announcements CRUD and sanitization
│   └── theme_service.py        # Dashboard and LED theme presets & custom palettes
├── esp32_firmware/
│   └── rce_esp32_firmware.ino  # Production-ready ESP32 Arduino C++ firmware
└── tests/
    ├── test_services.py        # Unit tests for services and business logic
    └── test_api.py             # Integration tests for Flask endpoints and authentication
```

---

## 4. Step-by-Step Installation & Execution (Windows PowerShell)

### Step 1: Open the Project in VS Code
1. Launch **Visual Studio Code**.
2. Press `Ctrl + K, Ctrl + O` (or click **File → Open Folder...**).
3. Select the project folder: `C:\Users\dines\RCE_`.
4. Open the integrated terminal using `Ctrl + \`` (backtick).

### Step 2: Create and Activate a Python Virtual Environment
In the PowerShell terminal, execute:
```powershell
# Create a virtual environment named 'venv'
python -m venv venv

# If PowerShell restricts script execution, run:
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass

# Activate the virtual environment
.\venv\Scripts\Activate.ps1
```

### Step 3: Install Required Dependencies
```powershell
pip install -r requirements.txt
```

### Step 4: Configure Environment Variables
Copy `.env.example` to `.env` if not already present:
```powershell
Copy-Item .env.example .env
```
Default configuration values in `.env`:
* **Admin Login:** Set your desired credentials in `.env` (`ADMIN_USERNAME` and `ADMIN_PASSWORD`)
* **Sensor Key:** Set your secret key in `.env` (`SENSOR_API_KEY`)
* **Coordinates:** Latitude: `16.7460`, Longitude: `81.1448` (Vatluru, Eluru, AP)
* **Timezone:** `Asia/Kolkata`
* **Demo Mode:** `true` (enables simulated data out of the box for immediate demonstration)

### Step 5: Start the Flask Application
```powershell
python app.py
```
Output:
```
======================================================================
 RCE SMART OUTDOOR LED INFORMATION DISPLAY BOARD
 Ramachandra College of Engineering, Vatluru, Eluru, Andhra Pradesh
======================================================================
 * Server running on: http://127.0.0.1:5000
 * Admin login at:   http://127.0.0.1:5000/login
 * Demo Mode:        ACTIVE (Simulated Data)
======================================================================
```

### Step 6: Open the Dashboard in a Web Browser
Navigate to:
```
http://127.0.0.1:5000
```
Sign in using the credentials configured in your `.env` file:
* **Username:** Configured in `ADMIN_USERNAME` (default `admin`)
* **Password:** Configured in `ADMIN_PASSWORD`

---

## 5. College Logo Customization

The project includes high-resolution SVG and PNG logo placeholders at:
* `static/images/college_logo.svg`
* `static/images/college_logo.png`

### Replacing with the Official College Logo:
1. Obtain the official high-resolution PNG image of the **Ramachandra College of Engineering** crest/logo.
2. Save the image file as `college_logo.png`.
3. Copy or overwrite the file in:
   ```
   c:\Users\dines\RCE_\static\images\college_logo.png
   ```
4. The dashboard automatically preserves the original aspect ratio and displays the logo in the header and LED board preview.

---

## 6. LED Screen Management Workflow

The **LED Screen Management** module allows administrators to design, customize, and publish content to outdoor LED signage:

1. **Content Fields:**
   * College Name banner (e.g. `RAMACHANDRA COLLEGE OF ENGINEERING`)
   * Display Sub-Heading (e.g. `SMART CAMPUS INFORMATION DISPLAY`)
   * Main Title Notice (e.g. `WELCOME TO RCE CAMPUS`)
   * Secondary Message / Safety Notice (e.g. `Campus Speed Limit 20 km/h | Drive Safely`)
   * Primary Announcement Text (scrolling marquee text)
2. **Feature Toggles:**
   * Toggle visibility of: Date/Time, Temperature gauge, Humidity gauge, Rain probability, Weather icon, and Scrolling ticker.
3. **Appearance Controls:**
   * LED background color, matrix text color, accent gold color.
   * Scrolling speed slider (1 to 10).
   * Text sizing (Small, Medium, Large) and alignment (Left, Center, Right).
4. **Publishing States:**
   * **Save Draft:** Persists edits in the SQLite backend without immediately deploying to hardware.
   * **Preview Changes:** Updates the in-browser matrix simulator in real time.
   * **Publish to LED:** Deploys configuration to the hardware adapter. If physical hardware is not detected, the system displays:  
     `"Preview only — LED device not connected"`  
     *(The system never falsely claims physical hardware updated when communication was not verified)*.
   * **Reset to Defaults:** Restores default campus configuration.

---

## 7. Connecting Physical Sensors & ESP32 Hardware

### Expected Circuit Connections (DHT22 on ESP32):
| ESP32 DevKit Pin | DHT22 / AM2302 Pin | Notes |
| :--- | :--- | :--- |
| **3V3** or **VIN** | **Pin 1 (VCC)** | 3.3V or 5V Power Supply |
| **GPIO 4** | **Pin 2 (DATA)** | Data line with 10kΩ pull-up resistor to VCC |
| **N/C** | **Pin 3 (No Connect)** | Leave unconnected |
| **GND** | **Pin 4 (GND)** | Common ground |
| **GPIO 2** | Built-in Blue LED | Flashes upon successful HTTP transmission |

### Deploying the ESP32 Firmware:
1. Open `esp32_firmware/rce_esp32_firmware.ino` in the Arduino IDE.
2. Install the **DHT sensor library** (by Adafruit) from the Library Manager.
3. Update `WIFI_SSID` and `WIFI_PASSWORD` with your local campus Wi-Fi network.
4. Update `SERVER_URL` with your computer's local Wi-Fi IP address:
   ```cpp
   const char* SERVER_URL = "http://192.168.1.150:5000/api/sensor-data";
   ```
5. Ensure `API_KEY` matches `SENSOR_API_KEY` in `.env`.
6. Select **Board: "ESP32 Dev Module"**, connect the USB cable, and click **Upload**.

### Testing the Ingestion Endpoint via PowerShell (Simulated ESP32 Packet):
```powershell
curl.exe -X POST http://127.0.0.1:5000/api/sensor-data `
  -H "Content-Type: application/json" `
  -H "X-API-KEY: YOUR_ESP32_SECRET_TOKEN" `
  -d '{\"temperature\": 31.8, \"humidity\": 62.4, \"device_id\": \"ESP32-RCE-01\"}'
```
Response:
```json
{
  "status": "success",
  "message": "Physical sensor data ingested and persisted successfully",
  "data": {
    "temperature": 31.8,
    "humidity": 62.4,
    "device_id": "ESP32-RCE-01",
    "source": "physical_sensor"
  }
}
```

---

## 8. Open-Meteo Weather API Integration

* **Endpoint:** `https://api.open-meteo.com/v1/forecast`
* **Campus Coordinates:** Latitude: `16.7460`, Longitude: `81.1448` (Vatluru, Eluru, Andhra Pradesh)
* **Timezone:** `Asia/Kolkata`
* **Requested Parameters:** `hourly=precipitation_probability,temperature_2m,weather_code`, `current=temperature_2m,relative_humidity_2m,precipitation,rain,weather_code`
* **Hour Alignment:** The backend calculates the current local hour in `Asia/Kolkata` and extracts the corresponding hourly `precipitation_probability` index.
* **Rate-Limit & Offline Protection:** Telemetry is cached in memory for 15 minutes. If Open-Meteo is unreachable, cached data is served with an `is_stale: true` warning, or an explicit unavailable message is displayed. Fake rain probabilities are never fabricated.

---

## 9. Reports & Excel Export

1. Navigate to the **Reports & Excel Export** section in the dashboard sidebar.
2. Click **Download Excel Workbook (.xlsx)**:
   * File name: `RCE_Weather_Data.xlsx`
   * Includes Ramachandra College of Engineering title banner, summary metrics (min/max/average), unit formatting (`°C`, `%`), and color-coded data source badges.
3. Click **Download Raw CSV Data (.csv)**:
   * File name: `RCE_Weather_Data.csv`
   * RFC-4180 compliant CSV stream with UTF-8 BOM encoding for direct import into Excel, MATLAB, or pandas.

---

## 10. Running Automated Tests

Execute the complete automated test suite (unit and integration tests):
```powershell
python -m unittest discover -s tests
```
Output:
```
----------------------------------------------------------------------
Ran 22 tests in 5.051s

OK
```

---

## 11. Troubleshooting Common Issues

| Issue | Cause | Solution |
| :--- | :--- | :--- |
| `PermissionError: [WinError 32]` on database | Database file locked by another process | Ensure previous Flask or Python instances are terminated using `Get-Process python \| Stop-Process`. |
| ESP32 shows `HTTP 403 Forbidden` | `X-API-KEY` header mismatch | Verify that `apiKey` in `rce_esp32_firmware.ino` matches `SENSOR_API_KEY` in `.env`. |
| Weather says `Weather data unavailable` | Internet connection offline or Open-Meteo timed out | Ensure computer has internet access. The system serves stale cache if available. |
| Dashboard says `Preview only — LED device not connected` | Physical LED controller IP not configured or reachable | Normal behavior when testing in development without physical LED matrix panels connected. |
| Port 5000 already in use | Another application is bound to port 5000 | Change `PORT=5001` in `.env` and restart `python app.py`. |

---

## 12. Deployment (GitHub & Vercel)

### 12.1 Deploying to GitHub
1. Ensure `.env` is **never committed** to git. Check `.gitignore` to confirm `.env`, local `.db` files, and virtual environments are ignored:
   ```bash
   git status
   ```
2. Initialize repository and commit the clean codebase:
   ```bash
   git init
   git add .
   git commit -m "Initial commit: RCE Smart Display Board"
   ```
3. Push to your private or organization GitHub repository:
   ```bash
   git remote add origin https://github.com/<your-org-or-username>/<repo-name>.git
   git branch -M main
   git push -u origin main
   ```

### 12.2 Deploying to Vercel
This repository is pre-configured for one-click Vercel deployment with:
* [`api/index.py`](file:///api/index.py) — WSGI application bridge for `@vercel/python`.
* [`vercel.json`](file:///vercel.json) — URL rewrites directing all web requests to the Flask application.

#### Steps:
1. Import the repository in your [Vercel Dashboard](https://vercel.com/new).
2. Under **Environment Variables**, configure the following production keys:
   * `SECRET_KEY`: A secure 64-character hex string (generate via `python -c "import secrets; print(secrets.token_hex(32))"`).
   * `ADMIN_USERNAME`: Your administrative username (e.g., `admin`).
   * `ADMIN_PASSWORD`: Your strong administrative password.
   * `SENSOR_API_KEY`: Secret token for ESP32 sensor ingestion.
   * `FLASK_ENV`: `production`
   * `DEMO_MODE_DEFAULT`: `true` (recommended for public cloud preview).
3. Click **Deploy**.

### 12.3 Vercel Serverless Architecture & Limitations
When deployed on Vercel's serverless infrastructure, keep the following architectural constraints in mind:
* **Ephemeral SQLite:** Vercel functions run in ephemeral, read-only containers. SQLite databases are created in `/tmp/weather_history.db`. Any data modified via the admin console is temporary and resets when container instances spin down. For permanent cloud storage, connect an external managed database (e.g. Neon, Supabase, or PostgreSQL).
* **Stateless Execution:** Serverless instances freeze between HTTP requests. There is no long-running background Python daemon; all telemetry polling is driven by browser client timers.
* **Physical Hardware Ingestion:** Real ESP32 microcontrollers deployed inside the campus local LAN cannot reach private local IPs (`192.168.x.x`). To send real sensor readings to Vercel, the ESP32 must post to your public Vercel URL (`https://your-app.vercel.app/api/sensor-data`) using HTTPS and the configured `X-API-KEY`.


