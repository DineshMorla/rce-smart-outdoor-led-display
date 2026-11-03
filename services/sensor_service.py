"""
Sensor Service for RCE Smart Outdoor LED Information Display Board
Handles physical ESP32 sensor ingestion, SQLite historical persistence,
data validation, connectivity tracking, and development simulation mode.
"""

import os
import sqlite3
import time
import random
import logging
from datetime import datetime
from threading import Lock
from contextlib import contextmanager
import requests

logger = logging.getLogger(__name__)

def get_db_path():
    """Resolves SQLite DB path dynamically for local development and Vercel serverless."""
    custom_path = os.getenv("DATABASE_PATH")
    if custom_path:
        return custom_path
    if os.getenv("VERCEL"):
        return os.path.join("/tmp", "weather_history.db")
    return os.path.join(
        os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
        "instance",
        "weather_history.db"
    )

DB_PATH = get_db_path()


class SensorService:
    def __init__(self, db_path=None):
        self.db_path = db_path or get_db_path()
        self.lock = Lock()
        self.timeout_seconds = int(os.getenv("SENSOR_TIMEOUT_SECONDS", "300"))
        
        # Demo mode state (can be toggled at runtime or via environment)
        default_demo = os.getenv("DEMO_MODE_DEFAULT", "true").lower() in ("true", "1", "yes")
        self.demo_mode_enabled = default_demo
        
        # Last known states (in-memory fast cache)
        self.last_physical_reading = None
        self.last_demo_reading = None
        
        # Initialize database tables
        self._init_db()
        
        # Load most recent reading from DB if exists
        self._load_latest_from_db()
        
        # If demo mode enabled and DB is empty, generate initial baseline data
        if self.demo_mode_enabled and not self._has_any_readings():
            self._seed_initial_demo_history()

    @contextmanager
    def _get_connection(self):
        """Creates a thread-safe connection to SQLite and closes it upon exit."""
        os.makedirs(os.path.dirname(self.db_path), exist_ok=True)
        conn = sqlite3.connect(self.db_path, timeout=10)
        conn.row_factory = sqlite3.Row
        try:
            yield conn
        finally:
            conn.close()

    def _init_db(self):
        """Initializes tables for sensor readings, announcements, display configuration, and theme."""
        with self._get_connection() as conn:
            cursor = conn.cursor()
            
            # 1. Sensor Readings History
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS sensor_readings (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    timestamp TEXT NOT NULL,
                    temperature REAL NOT NULL,
                    humidity REAL NOT NULL,
                    device_id TEXT NOT NULL,
                    source TEXT NOT NULL,
                    open_meteo_temp REAL,
                    open_meteo_humidity REAL,
                    rain_probability INTEGER,
                    weather_code INTEGER
                )
            """)
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_sensor_timestamp ON sensor_readings(timestamp)")
            cursor.execute("CREATE INDEX IF NOT EXISTS idx_sensor_source ON sensor_readings(source)")

            # 2. Announcements
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS announcements (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    title TEXT NOT NULL,
                    content TEXT NOT NULL,
                    priority TEXT NOT NULL DEFAULT 'normal',
                    is_active INTEGER NOT NULL DEFAULT 1,
                    display_order INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
            """)

            # 3. LED Display Configuration
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS display_config (
                    id INTEGER PRIMARY KEY CHECK (id = 1),
                    settings_json TEXT NOT NULL,
                    is_published INTEGER NOT NULL DEFAULT 0,
                    updated_at TEXT NOT NULL,
                    published_at TEXT
                )
            """)

            # 4. Theme & Appearance Configuration
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS theme_config (
                    id INTEGER PRIMARY KEY CHECK (id = 1),
                    settings_json TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
            """)
            
            # Seed default announcements if none exist
            cursor.execute("SELECT COUNT(*) FROM announcements")
            if cursor.fetchone()[0] == 0:
                now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
                initial_announcements = [
                    (
                        "Admissions Open 2026-27",
                        "Ramachandra College of Engineering invites applications for B.Tech, M.Tech, and MBA programs. NAAC 'A' Grade Accredited.",
                        "high", 1, 1, now_str, now_str
                    ),
                    (
                        "Campus Safety & Speed Limit",
                        "Drive safely inside campus premises. Strict speed limit 20 km/h. Helmets mandatory for two-wheelers.",
                        "normal", 1, 2, now_str, now_str
                    ),
                    (
                        "Annual National Technical Symposium",
                        "Join 'TECH-FEST 2026' organized by RCE Department of ECE & CSE. Registration open at college portal.",
                        "normal", 1, 3, now_str, now_str
                    )
                ]
                cursor.executemany("""
                    INSERT INTO announcements (title, content, priority, is_active, display_order, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                """, initial_announcements)

            conn.commit()

        # Seed initial sensor history if empty so tables and exports work immediately
        if not self._has_any_readings():
            self._seed_initial_demo_history()
        else:
            self._load_latest_from_db()

    def _has_any_readings(self):
        with self._get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT COUNT(*) FROM sensor_readings")
            return cursor.fetchone()[0] > 0

    def _load_latest_from_db(self):
        """Loads the most recent reading from the database into memory."""
        try:
            with self._get_connection() as conn:
                cursor = conn.cursor()
                cursor.execute("""
                    SELECT * FROM sensor_readings 
                    ORDER BY id DESC LIMIT 1
                """)
                row = cursor.fetchone()
                if row:
                    reading = dict(row)
                    if reading["source"] == "physical_sensor":
                        self.last_physical_reading = reading
                    else:
                        self.last_demo_reading = reading
        except Exception as e:
            logger.error(f"Error loading latest reading from DB: {e}")

    def _seed_initial_demo_history(self):
        """Generates realistic baseline readings for initial local development/demo."""
        now = time.time()
        base_temp = 30.5
        base_hum = 68.0
        readings = []
        
        # 12 hours of past history spaced by 30 minutes
        for i in range(24, 0, -1):
            past_time = now - (i * 1800)
            dt_str = datetime.fromtimestamp(past_time).strftime("%Y-%m-%d %H:%M:%S")
            # Realistic diurnal curve
            hour = datetime.fromtimestamp(past_time).hour
            temp_variation = 3.5 * random.uniform(0.85, 1.15) if (10 <= hour <= 16) else -2.0 * random.uniform(0.8, 1.1)
            temp = round(base_temp + temp_variation, 1)
            hum = round(max(35.0, min(95.0, base_hum - (temp_variation * 2.2) + random.uniform(-3, 3))), 1)
            
            readings.append((
                dt_str,
                temp,
                hum,
                "ESP32-DEMO-SIM",
                "demo_simulator",
                round(temp + random.uniform(-0.8, 0.8), 1),
                round(hum + random.uniform(-2, 2), 1),
                random.choice([0, 5, 10, 15, 20]),
                3 # Overcast
            ))
            
        with self._get_connection() as conn:
            cursor = conn.cursor()
            cursor.executemany("""
                INSERT INTO sensor_readings 
                (timestamp, temperature, humidity, device_id, source, open_meteo_temp, open_meteo_humidity, rain_probability, weather_code)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, readings)
            conn.commit()
            
        self._load_latest_from_db()

    def validate_reading(self, data):
        """
        Validates incoming sensor payload:
        - Temperature must be between -40°C and 85°C (standard DHT22/BME280 range)
        - Humidity must be between 0% and 100%
        - Device ID must be present and non-empty
        """
        if not isinstance(data, dict):
            return False, "Payload must be a valid JSON object"

        if "temperature" not in data or "humidity" not in data:
            return False, "Payload missing required keys 'temperature' or 'humidity'"

        try:
            temperature = float(data["temperature"])
            humidity = float(data["humidity"])
        except (ValueError, TypeError):
            return False, "Temperature and humidity must be numeric values"

        if not (-40.0 <= temperature <= 85.0):
            return False, f"Temperature {temperature}°C out of valid physical range (-40°C to 85°C)"

        if not (0.0 <= humidity <= 100.0):
            return False, f"Humidity {humidity}% out of valid physical range (0% to 100%)"

        device_id = str(data.get("device_id", "")).strip()
        if not device_id:
            return False, "Missing or blank 'device_id'"

        return True, {
            "temperature": round(temperature, 1),
            "humidity": round(humidity, 1),
            "device_id": device_id[:50]
        }

    def record_reading(self, temperature, humidity, device_id, source="physical_sensor", 
                       open_meteo_ref=None, custom_timestamp=None):
        """
        Records a validated sensor reading once into the SQLite database.
        Never duplicates on dashboard page refreshes.
        """
        now_dt = datetime.now()
        timestamp = custom_timestamp or now_dt.strftime("%Y-%m-%d %H:%M:%S")

        om_temp = None
        om_hum = None
        rain_prob = None
        w_code = None

        if open_meteo_ref and isinstance(open_meteo_ref, dict):
            om_temp = open_meteo_ref.get("reference_temperature")
            om_hum = open_meteo_ref.get("reference_humidity")
            rain_prob = open_meteo_ref.get("rain_probability")
            w_code = open_meteo_ref.get("weather_code")

        with self.lock:
            with self._get_connection() as conn:
                cursor = conn.cursor()
                cursor.execute("""
                    INSERT INTO sensor_readings
                    (timestamp, temperature, humidity, device_id, source, open_meteo_temp, open_meteo_humidity, rain_probability, weather_code)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, (
                    timestamp,
                    temperature,
                    humidity,
                    device_id,
                    source,
                    om_temp,
                    om_hum,
                    rain_prob,
                    w_code
                ))
                new_id = cursor.lastrowid
                conn.commit()

            reading_dict = {
                "id": new_id,
                "timestamp": timestamp,
                "temperature": temperature,
                "humidity": humidity,
                "device_id": device_id,
                "source": source,
                "open_meteo_temp": om_temp,
                "open_meteo_humidity": om_hum,
                "rain_probability": rain_prob,
                "weather_code": w_code,
                "recorded_at": time.time()
            }

            if source == "physical_sensor":
                self.last_physical_reading = reading_dict
            else:
                self.last_demo_reading = reading_dict

            return reading_dict

    def generate_demo_tick(self, open_meteo_ref=None):
        """
        Generates a realistic simulated reading tick when demo mode is active.
        Clearly marked as simulated demo data.
        """
        last = self.last_demo_reading or self.last_physical_reading
        if last:
            # Smooth gentle walk around previous reading
            prev_t = last["temperature"]
            prev_h = last["humidity"]
            new_t = round(prev_t + random.uniform(-0.4, 0.4), 1)
            new_t = max(24.0, min(42.0, new_t))
            new_h = round(prev_h + random.uniform(-1.0, 1.0), 1)
            new_h = max(30.0, min(95.0, new_h))
        else:
            new_t = round(31.2 + random.uniform(-1.0, 1.0), 1)
            new_h = round(65.0 + random.uniform(-3.0, 3.0), 1)

        return self.record_reading(
            temperature=new_t,
            humidity=new_h,
            device_id="ESP32-DEMO-SIM",
            source="demo_simulator",
            open_meteo_ref=open_meteo_ref
        )

    def get_latest_status(self):
        """
        Determines current active sensor reading, connection status, and mode.
        - If physical sensor has communicated within SENSOR_TIMEOUT_SECONDS, status is 'online'.
        - If physical sensor has not communicated recently, but demo mode is on, returns demo reading visibly marked.
        - If physical sensor is offline and demo mode is off, reports offline without fabricating data.
        """
        now = time.time()
        
        # Check physical sensor health
        is_physical_online = False
        time_since_physical = None
        
        if self.last_physical_reading:
            recorded_time = self.last_physical_reading.get("recorded_at")
            if recorded_time:
                time_since_physical = now - recorded_time
                is_physical_online = (time_since_physical <= self.timeout_seconds)
            else:
                # Attempt parse from timestamp string
                try:
                    dt = datetime.strptime(self.last_physical_reading["timestamp"], "%Y-%m-%d %H:%M:%S")
                    time_since_physical = now - dt.timestamp()
                    is_physical_online = (time_since_physical <= self.timeout_seconds)
                except Exception:
                    is_physical_online = False

        # Active reading logic:
        # Priority 1: Real physical sensor (if online or present)
        # Priority 2: Demo simulator (if explicitly enabled)
        # Priority 3: Offline / No data state
        
        esp_url = self.get_esp32_url()
        if is_physical_online:
            reading = self.last_physical_reading
            return {
                "reading": reading,
                "is_online": True,
                "is_simulated": False,
                "status_code": "online",
                "status_label": "PHYSICAL SENSOR ONLINE",
                "device_id": reading["device_id"],
                "last_seen_seconds": int(time_since_physical) if time_since_physical else 0,
                "demo_mode_active": self.demo_mode_enabled,
                "esp32_url": esp_url,
                "time_source": "esp32_sensor",
                "time_source_label": "ESP32 Sensor Hardware",
                "is_esp32_connected": True
            }
        elif self.demo_mode_enabled:
            # If physical sensor is offline, fallback to demo simulator if enabled
            reading = self.last_demo_reading or self.last_physical_reading
            return {
                "reading": reading,
                "is_online": True,
                "is_simulated": True,
                "status_code": "simulated",
                "status_label": "DEMO MODE (SIMULATED DATA)",
                "device_id": reading["device_id"] if reading else "ESP32-DEMO-SIM",
                "last_seen_seconds": 0,
                "demo_mode_active": True,
                "physical_status": "offline",
                "notice": "Simulated readings active for preview and testing. Real ESP32 not connected.",
                "esp32_url": esp_url,
                "time_source": "temporary_source",
                "time_source_label": "Open-Meteo Source (IST - Temporary)",
                "is_esp32_connected": False
            }
        else:
            # Demo mode is off AND physical sensor is offline
            # Return true offline state — NEVER fabricate readings!
            return {
                "reading": self.last_physical_reading,
                "is_online": False,
                "is_simulated": False,
                "status_code": "offline",
                "status_label": "SENSOR OFFLINE",
                "device_id": self.last_physical_reading["device_id"] if self.last_physical_reading else "None",
                "last_seen_seconds": int(time_since_physical) if time_since_physical else None,
                "demo_mode_active": False,
                "notice": "Physical sensor offline. No sensor data received within timeout period.",
                "esp32_url": esp_url,
                "time_source": "temporary_source",
                "time_source_label": "Open-Meteo Source (IST - Temporary)",
                "is_esp32_connected": False
            }

    def get_history(self, limit=100, start_date=None, end_date=None, source_filter=None):
        """
        Retrieves historical sensor readings with optional date-range and source filtering.
        """
        query = "SELECT * FROM sensor_readings WHERE 1=1"
        params = []

        if start_date:
            s_date = str(start_date).strip()
            if len(s_date) <= 10:
                s_date += " 00:00:00"
            query += " AND timestamp >= ?"
            params.append(s_date)

        if end_date:
            e_date = str(end_date).strip()
            if len(e_date) <= 10:
                e_date += " 23:59:59"
            query += " AND timestamp <= ?"
            params.append(e_date)

        if source_filter and source_filter != "all":
            query += " AND source = ?"
            params.append(source_filter)

        query += " ORDER BY id DESC LIMIT ?"
        params.append(limit)

        with self._get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute(query, params)
            rows = cursor.fetchall()
            return [dict(r) for r in rows]

    def set_demo_mode(self, enabled: bool):
        """Allows enabling or disabling the development sensor simulator."""
        self.demo_mode_enabled = bool(enabled)
        return self.demo_mode_enabled

    def get_esp32_url(self):
        """Resolves the configured ESP32 target URL."""
        url = os.getenv("ESP32_URL", "").strip()
        if not url:
            ip = os.getenv("LED_HARDWARE_IP", "192.168.68.72").strip()
            port = os.getenv("LED_HARDWARE_PORT", "80").strip()
            if ip:
                url = f"http://{ip}:{port}" if port not in ("80", "443") else f"http://{ip}"
            else:
                url = "http://192.168.68.72"
        if not url.startswith("http://") and not url.startswith("https://"):
            url = f"http://{url}"
        return url

    def ping_esp32(self, custom_url=None):
        """
        Tests connectivity to the ESP32 node.
        Returns: { 'connected': bool, 'url': str, 'latency_ms': float, 'message': str }
        """
        target_url = custom_url or self.get_esp32_url()
        start = time.time()
        try:
            resp = requests.get(target_url, timeout=2.0)
            latency = (time.time() - start) * 1000.0
            return {
                "connected": True,
                "url": target_url,
                "status_code": resp.status_code,
                "latency_ms": round(latency, 1),
                "message": f"ESP32 is online and responding at {target_url} (HTTP {resp.status_code}, {latency:.1f}ms)"
            }
        except Exception as e:
            latency = (time.time() - start) * 1000.0
            return {
                "connected": False,
                "url": target_url,
                "status_code": None,
                "latency_ms": round(latency, 1),
                "message": f"Cannot reach ESP32 at {target_url} ({str(e)})"
            }

    def poll_esp32_sensor(self, custom_url=None, open_meteo_ref=None):
        """
        Actively queries ESP32 at target URL (e.g. http://192.168.68.72/data or /)
        to pull real-time DHT22/BME280 sensor readings into the database.
        """
        base_url = custom_url or self.get_esp32_url()
        candidate_paths = ["/data", "/sensor", "/readings", ""]

        last_error = None
        for path in candidate_paths:
            query_url = f"{base_url.rstrip('/')}{path}"
            try:
                resp = requests.get(query_url, timeout=2.0)
                if resp.status_code == 200:
                    try:
                        data = resp.json()
                    except Exception:
                        continue

                    if isinstance(data, dict) and "temperature" in data and "humidity" in data:
                        is_valid, validated = self.validate_reading(data)
                        if is_valid:
                            reading = self.record_reading(
                                temperature=validated["temperature"],
                                humidity=validated["humidity"],
                                device_id=validated["device_id"],
                                source="physical_sensor",
                                open_meteo_ref=open_meteo_ref
                            )
                            return {
                                "success": True,
                                "url": query_url,
                                "reading": reading,
                                "message": f"Successfully pulled live telemetry from ESP32 at {query_url}"
                            }
            except Exception as err:
                last_error = err

        return {
            "success": False,
            "url": base_url,
            "reading": None,
            "message": f"Could not pull data from ESP32 at {base_url} ({last_error or 'No valid telemetry JSON returned'})"
        }


# Global singleton instance
sensor_service = SensorService()
