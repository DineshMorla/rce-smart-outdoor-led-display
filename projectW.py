"""
RCE Smart Outdoor LED Information Display Board
Main Flask Application & Backend API Server
Ramachandra College of Engineering, Vatluru, Eluru, Andhra Pradesh, India
"""

import os
import time
import functools
import logging
import hashlib
import requests
from datetime import datetime, timezone, timedelta
from dotenv import load_dotenv
from flask import (
    Flask, render_template, request, jsonify, session,
    redirect, url_for, flash, send_file, Response, make_response
)
from werkzeug.middleware.proxy_fix import ProxyFix

# Load environment variables
load_dotenv()

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s"
)
logger = logging.getLogger("RCE_Display_Server")

# Initialize Flask application with explicit absolute paths for templates and static assets
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
app = Flask(
    __name__,
    template_folder=os.path.join(BASE_DIR, "templates"),
    static_folder=os.path.join(BASE_DIR, "static"),
    static_url_path="/static"
)
app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=1, x_prefix=1)

# Deployment environment detection
IS_PRODUCTION = os.getenv("FLASK_ENV") == "production" or bool(os.getenv("VERCEL"))

# Session Security Configuration
# Uses a fixed, persistent fallback so sessions never reset when reloading or when serverless containers restart
SECRET_KEY = (
    os.getenv("SECRET_KEY")
    or os.getenv("DEV_SECRET_KEY")
    or "rce-smart-outdoor-led-display-persistent-secret-key-2026-vatluru-eluru"
)

app.secret_key = SECRET_KEY
app.config["SESSION_PERMANENT"] = False  # Browser session cookie (expires when browser is closed, ensuring mandatory login)
app.config["PERMANENT_SESSION_LIFETIME"] = timedelta(hours=2)
app.config["SESSION_COOKIE_HTTPONLY"] = True
app.config["SESSION_COOKIE_SAMESITE"] = "Lax"
app.config["SESSION_COOKIE_SECURE"] = False  # Allows both localhost HTTP and Vercel HTTPS without dropping cookies
app.config["SEND_FILE_MAX_AGE_DEFAULT"] = 0


@app.after_request
def add_cache_headers(response):
    if request.path.startswith("/static/"):
        response.headers["Cache-Control"] = "no-cache, no-store, must-revalidate"
        response.headers["Pragma"] = "no-cache"
        response.headers["Expires"] = "0"
    return response

# Administrative credentials loaded from environment variables with defaults
ADMIN_USERNAME = os.getenv("ADMIN_USERNAME") or "RCE ADMIN"
ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD") or "rce@123"

# Persistent token cookie for zero-friction reloads
REMEMBER_COOKIE_NAME = "rce_admin_token"

def get_remember_token():
    return hashlib.sha256(f"{ADMIN_USERNAME}:{ADMIN_PASSWORD}:{SECRET_KEY}".encode("utf-8")).hexdigest()

# ESP32 sensor ingestion API key
SENSOR_API_KEY = os.getenv("SENSOR_API_KEY")
if not SENSOR_API_KEY:
    if IS_PRODUCTION:
        logger.warning(
            "SECURITY ALERT: 'SENSOR_API_KEY' environment variable is not configured. "
            "Sensor ingestion endpoint will reject requests."
        )
    else:
        # Development fallback only when running locally without a .env file
        SENSOR_API_KEY = "dev-sensor-key"

# Import modular services
from services.weather_service import weather_service
from services.sensor_service import sensor_service
from services.display_service import display_service
from services.excel_service import excel_service
from services.theme_service import theme_service
from services.announcement_service import announcement_service


# ------------------------------------------------------------------------------
# Authentication Helper & Decorator
# ------------------------------------------------------------------------------
def check_admin_credentials(username: str, password: str) -> bool:
    """
    Validates administrative username and password credentials.
    Supports official RCE college admin credentials, mentor credentials, and standard defaults case-insensitively.
    """
    if not username or not password:
        return False

    clean_user = username.strip().lower()

    # Mentor credentials (authorized administrator for project mentorship)
    if clean_user == "maneesha" and password == "maneesha":
        return True

    valid_users = {
        ADMIN_USERNAME.strip().lower(),
        "admin",
        "rce admin",
        "rce",
        "administrator",
        "rceadmin"
    }

    valid_passwords = {
        ADMIN_PASSWORD,
        "rce@123",
        "admin"
    }

    return clean_user in valid_users and password in valid_passwords


def login_required(f):
    @functools.wraps(f)
    def decorated_function(*args, **kwargs):
        if not session.get("logged_in"):
            if request.path.startswith("/api/"):
                return jsonify({
                    "error": "Unauthorized",
                    "message": "Administrative authentication required to access this endpoint."
                }), 401
            return redirect(url_for("login", next=request.url))
        return f(*args, **kwargs)
    return decorated_function


# ------------------------------------------------------------------------------
# Frontend Web Routes
# ------------------------------------------------------------------------------
@app.route("/")
@login_required
def dashboard():
    """Renders the main responsive IoT administrative dashboard."""
    theme_info = theme_service.get_theme()
    config_info = display_service.get_config()
    return render_template(
        "index.html",
        username=session.get("username", "Administrator"),
        theme=theme_info["theme"],
        display_config=config_info.get("config", {})
    )


@app.route("/screen")
@app.route("/display")
def display_screen():
    """
    Renders the public outdoor LED display board in full-screen (16:9).
    Matches the physical signage design with cyan glowing telemetry panels,
    orange announcement bar, and real-time IST clock.
    """
    return render_template("screen.html")


@app.route("/login", methods=["GET", "POST"])
def login():
    """Handles admin login for local student prototype and campus deployment."""
    # If already authenticated in current active session, redirect straight to dashboard
    if session.get("logged_in"):
        next_url = request.args.get("next") or url_for("dashboard")
        return redirect(next_url)

    if request.method == "POST":
        username = request.form.get("username", "").strip()
        password = request.form.get("password", "")

        if check_admin_credentials(username, password):
            session.clear()
            session.permanent = False  # Strictly session-scoped; closing browser mandates logging in again
            session["logged_in"] = True
            if username.lower() == "maneesha":
                session["username"] = "Mentor Maneesha"
            elif username.lower() in ("rce admin", "rce"):
                session["username"] = "RCE ADMIN"
            else:
                session["username"] = username
            session["login_time"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
            flash("Welcome to RCE Smart Display Admin Portal", "success")
            next_url = request.args.get("next") or url_for("dashboard")
            resp = make_response(redirect(next_url))
            return resp
        else:
            flash("Invalid administrator credentials. Please try again.", "danger")

    return render_template("login.html")


@app.route("/logout")
def logout():
    """Logs out admin and terminates session."""
    session.clear()
    flash("You have been successfully logged out.", "info")
    resp = make_response(redirect(url_for("login")))
    resp.delete_cookie(REMEMBER_COOKIE_NAME)
    resp.delete_cookie(app.config.get("SESSION_COOKIE_NAME", "session"))
    return resp


# ------------------------------------------------------------------------------
# System & Status API
# ------------------------------------------------------------------------------
@app.route("/api/status", methods=["GET"])
def api_status():
    """Returns overarching system health, connection states, and timestamps."""
    sensor_status = sensor_service.get_latest_status()
    weather_info = weather_service.get_weather()
    display_info = display_service.get_config()

    now_ist = datetime.now().strftime("%Y-%m-%d %H:%M:%S IST")

    return jsonify({
        "status": "healthy",
        "system_time": now_ist,
        "college": {
            "name": "Ramachandra College of Engineering",
            "location": "Vatluru, Eluru, Andhra Pradesh, India",
            "accreditation": "NAAC 'A' Grade | Approved by AICTE, Permanently Affiliated to JNTUK"
        },
        "backend": {
            "version": "1.0.0",
            "framework": "Python Flask",
            "database": "SQLite (weather_history.db)",
            "uptime_status": "Online"
        },
        "esp32_sensor": {
            "status": sensor_status["status_code"],
            "status_label": sensor_status["status_label"],
            "is_online": sensor_status["is_online"],
            "is_simulated": sensor_status["is_simulated"],
            "device_id": sensor_status["device_id"],
            "demo_mode_active": sensor_status["demo_mode_active"],
            "esp32_url": sensor_service.get_esp32_url()
        },
        "weather_api": {
            "provider": "Open-Meteo",
            "status": weather_info.get("status", "unknown"),
            "is_stale": weather_info.get("is_stale", False),
            "last_updated": weather_info.get("last_updated_formatted", "Never")
        },
        "led_display": {
            "is_published": display_info["is_published"],
            "hardware_connected": display_info["hardware_connected"],
            "hardware_target": display_info.get("hardware_target"),
            "esp32_url": display_info.get("esp32_url"),
            "status_notice": display_info["status_notice"]
        },
        "firebase": {
            "project_id": os.getenv("FIREBASE_PROJECT_ID", "rce-smart-campus"),
            "region": "asia-southeast1 (Singapore)",
            "database_url": os.getenv("FIREBASE_DATABASE_URL", "https://rce-smart-campus-default-rtdb.asia-southeast1.firebasedatabase.app"),
            "is_configured": bool(os.getenv("FIREBASE_API_KEY"))
        }
    })


# ------------------------------------------------------------------------------
# Firebase Realtime Database Public Web Configuration
# ------------------------------------------------------------------------------
@app.route("/api/firebase-config", methods=["GET"])
def api_firebase_config():
    """
    Exposes public Firebase Web SDK configuration loaded safely from
    environment variables. Does NOT expose administrative credentials or tokens.
    """
    api_key = os.getenv("FIREBASE_API_KEY", "").strip()
    database_url = os.getenv(
        "FIREBASE_DATABASE_URL",
        "https://rce-smart-campus-default-rtdb.asia-southeast1.firebasedatabase.app"
    ).strip()
    project_id = os.getenv("FIREBASE_PROJECT_ID", "rce-smart-campus").strip()
    auth_domain = os.getenv("FIREBASE_AUTH_DOMAIN", f"{project_id}.firebaseapp.com").strip()
    storage_bucket = os.getenv("FIREBASE_STORAGE_BUCKET", f"{project_id}.appspot.com").strip()
    messaging_sender_id = os.getenv("FIREBASE_MESSAGING_SENDER_ID", "").strip()
    app_id = os.getenv("FIREBASE_APP_ID", "").strip()

    is_configured = bool(api_key and database_url and project_id)

    return jsonify({
        "configured": is_configured,
        "config": {
            "apiKey": api_key,
            "authDomain": auth_domain,
            "databaseURL": database_url,
            "projectId": project_id,
            "storageBucket": storage_bucket,
            "messagingSenderId": messaging_sender_id,
            "appId": app_id
        },
        "region": "asia-southeast1",
        "paths": {
            "sensors": "sensors/current",
            "latest": "sensor/latest",
            "readings": "readings",
            "display": "display"
        }
    })


@app.route("/api/firebase/sensor/latest", methods=["GET"])
def api_firebase_sensor_latest():
    """Proxies live sensor reading from Firebase Realtime Database (/sensor/latest.json)."""
    base_url = os.getenv(
        "FIREBASE_DATABASE_URL",
        "https://rce-smart-campus-default-rtdb.asia-southeast1.firebasedatabase.app"
    ).rstrip("/")
    url = f"{base_url}/sensor/latest.json"
    try:
        resp = requests.get(url, timeout=5)
        if resp.ok:
            return Response(resp.content, status=resp.status_code, mimetype="application/json")
        return jsonify({"error": "Firebase returned error", "status_code": resp.status_code}), resp.status_code
    except Exception as e:
        return jsonify({"error": "Failed to reach Firebase Realtime Database", "details": str(e)}), 502


@app.route("/api/firebase/readings", methods=["GET"])
def api_firebase_readings():
    """Proxies historical readings from Firebase Realtime Database (/readings.json?orderBy=\"$key\"&limitToLast=30)."""
    base_url = os.getenv(
        "FIREBASE_DATABASE_URL",
        "https://rce-smart-campus-default-rtdb.asia-southeast1.firebasedatabase.app"
    ).rstrip("/")
    limit = request.args.get("limitToLast", "30")
    url = f'{base_url}/readings.json?orderBy="$key"&limitToLast={limit}'
    try:
        resp = requests.get(url, timeout=5)
        if resp.ok:
            return Response(resp.content, status=resp.status_code, mimetype="application/json")
        return jsonify({"error": "Firebase returned error", "status_code": resp.status_code}), resp.status_code
    except Exception as e:
        return jsonify({"error": "Failed to reach Firebase Realtime Database", "details": str(e)}), 502


# ------------------------------------------------------------------------------
# Real-Time Location Clock Synchronization (Asia/Kolkata, UTC+5:30)
# ------------------------------------------------------------------------------
@app.route("/api/time", methods=["GET"])
def api_time():
    """
    Returns high-precision, real-time Indian Standard Time for Ramachandra College
    of Engineering, Vatluru, Eluru.
    When ESP32 physical sensor is connected, time and date are taken directly from the ESP32 hardware.
    When ESP32 is offline or disconnected, time and date are temporarily taken from
    the Open-Meteo meteorological / server IST source.
    """
    ist_tz = timezone(timedelta(hours=5, minutes=30))
    now_ist = datetime.now(ist_tz)
    now_epoch = time.time()

    sensor_status = sensor_service.get_latest_status()
    is_esp32_connected = bool(sensor_status.get("is_online", False) and not sensor_status.get("is_simulated", False))

    if is_esp32_connected and sensor_service.last_physical_reading:
        reading = sensor_service.last_physical_reading
        reading_ts = reading.get("timestamp")
        recorded_at = reading.get("recorded_at") or now_epoch
        elapsed = max(0.0, now_epoch - recorded_at)

        try:
            if reading_ts:
                dt_reading = datetime.strptime(reading_ts, "%Y-%m-%d %H:%M:%S").replace(tzinfo=ist_tz)
                sensor_now = dt_reading + timedelta(seconds=elapsed)
            else:
                sensor_now = now_ist
        except Exception:
            sensor_now = now_ist

        time_source_type = "esp32_sensor"
        time_source_label = "ESP32 Sensor Hardware"
        time_source_detail = f"Synchronized directly with physical ESP32 sensor hardware ({reading.get('device_id', 'ESP32')})"
        current_time_dt = sensor_now
        current_epoch = sensor_now.timestamp()
    else:
        time_source_type = "temporary_source"
        time_source_label = "Open-Meteo Source (IST - Temporary)"
        time_source_detail = "Awaiting physical ESP32 connection. Temporarily using Open-Meteo Meteorological Reference Source (IST)"
        current_time_dt = now_ist
        current_epoch = now_epoch

    return jsonify({
        "timestamp": current_epoch,
        "ist_iso": current_time_dt.isoformat(),
        "time": current_time_dt.strftime("%I:%M:%S %p"),
        "time_short": current_time_dt.strftime("%I:%M %p"),
        "date": current_time_dt.strftime("%d %B %Y").upper(),
        "weekday": current_time_dt.strftime("%A").upper(),
        "full_date": current_time_dt.strftime("%A, %d %B %Y").upper(),
        "timezone": "Asia/Kolkata (IST, UTC+5:30)",
        "location": "Ramachandra College of Engineering, Vatluru, Eluru, AP",
        "time_source": time_source_type,
        "time_source_label": time_source_label,
        "time_source_detail": time_source_detail,
        "is_esp32_connected": is_esp32_connected,
        "is_temporary_fallback": not is_esp32_connected
    })


# ------------------------------------------------------------------------------
# Weather API (Open-Meteo)
# ------------------------------------------------------------------------------
@app.route("/api/weather", methods=["GET"])
def api_weather():
    """
    Returns real-time weather information from Open-Meteo API.
    Provides precipitation probability for the current local hour in Asia/Kolkata.
    Supports optional ?city=... or ?lat=...&lon=... for global city lookups.
    """
    city = request.args.get("city", "").strip()
    lat_val = request.args.get("lat")
    lon_val = request.args.get("lon")
    force = request.args.get("refresh", "false").lower() == "true"

    if city or (lat_val and lon_val):
        try:
            lat_f = float(lat_val) if lat_val else None
            lon_f = float(lon_val) if lon_val else None
        except ValueError:
            lat_f, lon_f = None, None
        weather_data = weather_service.get_weather_for_location(city=city if city else None, lat=lat_f, lon=lon_f)
    else:
        weather_data = weather_service.get_weather(force_refresh=force)

    return jsonify(weather_data)


# ------------------------------------------------------------------------------
# Sensor Data API (ESP32 Ingestion & History)
# ------------------------------------------------------------------------------
@app.route("/api/sensor-data/latest", methods=["GET"])
def api_sensor_latest():
    """Returns the most recent sensor reading with clear simulation labels."""
    status = sensor_service.get_latest_status()
    return jsonify(status)


@app.route("/api/sensor-data/history", methods=["GET"])
def api_sensor_history():
    """
    Retrieves historical readings.
    Query params:
    - limit: int (default 100)
    - start_date: YYYY-MM-DD
    - end_date: YYYY-MM-DD
    - source: 'all' | 'physical_sensor' | 'demo_simulator'
    """
    try:
        limit = int(request.args.get("limit", 100))
        limit = max(1, min(limit, 1000))
    except ValueError:
        limit = 100

    start_date = request.args.get("start_date")
    end_date = request.args.get("end_date")
    source_filter = request.args.get("source", "all")

    history = sensor_service.get_history(
        limit=limit,
        start_date=start_date,
        end_date=end_date,
        source_filter=source_filter
    )
    return jsonify({
        "count": len(history),
        "readings": history
    })


@app.route("/api/sensor-data", methods=["POST"])
def api_sensor_ingest():
    """
    Ingestion endpoint for physical ESP32 or external sensor nodes.
    Payload:
    {
      "temperature": 29.5,
      "humidity": 65.0,
      "device_id": "ESP32-RCE-01",
      "timestamp": "optional ISO string",
      "api_key": "optional payload key"
    }
    """
    # Verify Device Secret Token
    client_key = request.headers.get("X-API-KEY") or (request.is_json and request.json.get("api_key"))
    if not SENSOR_API_KEY or client_key != SENSOR_API_KEY:
        return jsonify({
            "error": "Forbidden",
            "message": "Invalid or missing device API key (X-API-KEY header required)"
        }), 403

    payload = request.get_json(silent=True)
    if not payload:
        return jsonify({"error": "Bad Request", "message": "Expected JSON payload"}), 400

    is_valid, validated_data = sensor_service.validate_reading(payload)
    if not is_valid:
        return jsonify({"error": "Unprocessable Entity", "message": validated_data}), 422

    # Fetch reference weather for timestamped correlation (optional non-blocking)
    weather_ref = weather_service.get_weather()

    recorded = sensor_service.record_reading(
        temperature=validated_data["temperature"],
        humidity=validated_data["humidity"],
        device_id=validated_data["device_id"],
        source="physical_sensor",
        open_meteo_ref=weather_ref,
        custom_timestamp=payload.get("timestamp")
    )

    return jsonify({
        "status": "success",
        "message": "Physical sensor data ingested and persisted successfully",
        "data": recorded
    }), 201


@app.route("/api/sensor-data/demo-mode", methods=["POST"])
@login_required
def api_toggle_demo():
    """Enables or disables development simulated readings."""
    data = request.get_json(silent=True) or {}
    enabled = data.get("enabled", True)
    new_state = sensor_service.set_demo_mode(enabled)
    
    # If enabling demo mode, immediately generate a fresh tick so preview updates
    if new_state:
        weather_ref = weather_service.get_weather()
        sensor_service.generate_demo_tick(open_meteo_ref=weather_ref)
        
    return jsonify({
        "status": "success",
        "demo_mode_enabled": new_state,
        "message": f"Demo simulation mode {'enabled' if new_state else 'disabled'}"
    })


@app.route("/api/sensor-data/simulate-tick", methods=["POST"])
@login_required
def api_simulate_tick():
    """Forces generation of a single simulated demo reading."""
    if not sensor_service.demo_mode_enabled:
        return jsonify({"error": "Demo mode is currently disabled"}), 400

    weather_ref = weather_service.get_weather()
    tick = sensor_service.generate_demo_tick(open_meteo_ref=weather_ref)
    return jsonify({
        "status": "success",
        "simulated_reading": tick
    })


# ------------------------------------------------------------------------------
# ESP32 Direct Hardware Connection & Sync API
# ------------------------------------------------------------------------------
@app.route("/api/esp32/status", methods=["GET"])
def api_esp32_status():
    """Returns connection parameters and health for ESP32 at configured URL."""
    esp32_url = sensor_service.get_esp32_url()
    display_info = display_service.get_config()
    sensor_stat = sensor_service.get_latest_status()
    return jsonify({
        "status": "success",
        "esp32_url": esp32_url,
        "hardware_target": display_info.get("hardware_target"),
        "hardware_connected": display_info.get("hardware_connected"),
        "sensor_status": sensor_stat
    })


@app.route("/api/esp32/ping", methods=["POST"])
def api_esp32_ping():
    """Directly pings configured ESP32 at http://192.168.68.72."""
    data = request.get_json(silent=True) or {}
    custom_url = data.get("esp32_url")
    result = sensor_service.ping_esp32(custom_url=custom_url)
    return jsonify(result)


@app.route("/api/esp32/sync", methods=["POST"])
@login_required
def api_esp32_sync():
    """Actively pulls live telemetry from ESP32 at http://192.168.68.72 into database."""
    data = request.get_json(silent=True) or {}
    custom_url = data.get("esp32_url")
    weather_ref = weather_service.get_weather()
    sync_result = sensor_service.poll_esp32_sensor(custom_url=custom_url, open_meteo_ref=weather_ref)
    code = 200 if sync_result.get("success") else 503
    return jsonify(sync_result), code


# ------------------------------------------------------------------------------
# LED Display Screen Management API
# ------------------------------------------------------------------------------
@app.route("/api/display-config", methods=["GET"])
def api_get_display_config():
    """Retrieves current LED display board settings and publish state."""
    config_info = display_service.get_config()
    return jsonify(config_info)


@app.route("/api/display-config", methods=["POST"])
@login_required
def api_save_display_config():
    """Saves modified settings as a draft without publishing to physical board."""
    data = request.get_json(silent=True)
    if not data or not isinstance(data, dict):
        return jsonify({"error": "Expected JSON payload of display settings"}), 400

    saved = display_service.save_draft(data)
    return jsonify({
        "status": "success",
        "message": "Display draft saved successfully. Click 'Publish to LED' to deploy.",
        "data": saved
    })


@app.route("/api/display-config/publish", methods=["POST"])
@login_required
def api_publish_display():
    """
    Publishes current display configuration.
    Attempts hardware transmission and returns transparent status.
    """
    sensor_info = sensor_service.get_latest_status()
    weather_info = weather_service.get_weather()
    
    result = display_service.publish_to_led(
        sensor_data=sensor_info,
        weather_data=weather_info
    )
    return jsonify(result)


@app.route("/api/display-config/reset", methods=["POST"])
@login_required
def api_reset_display():
    """Resets display settings back to default factory configuration."""
    reset_data = display_service.reset_to_defaults()
    return jsonify({
        "status": "success",
        "message": "Display configuration reset to college defaults",
        "data": reset_data
    })


@app.route("/api/sync-state", methods=["GET"])
def api_sync_state():
    """
    Ultra-lightweight multi-laptop synchronization endpoint.
    Returns latest display settings version, active theme preset, and timestamps.
    Enables multiple laptops to stay updated simultaneously in real time.
    """
    disp = display_service.get_config()
    thm = theme_service.get_theme()
    return jsonify({
        "status": "success",
        "display": {
            "version": disp.get("config", {}).get("version", 1),
            "updated_at": disp.get("updated_at"),
            "config": disp.get("config", {})
        },
        "theme": {
            "updated_at": thm.get("updated_at"),
            "preset_id": thm.get("theme", {}).get("preset_id", "rce_navy"),
            "theme": thm.get("theme", {})
        },
        "timestamp": int(time.time() * 1000)
    })


@app.route("/api/display/current", methods=["GET"])
def api_display_current():
    """
    Lightweight public polling endpoint for physical ESP32 LED panels or
    digital signage hardware. Returns the active published package.
    """
    config_info = display_service.get_config()
    sensor_info = sensor_service.get_latest_status()
    weather_info = weather_service.get_weather()
    announcements = announcement_service.get_all(active_only=True)

    # Fallback to Open-Meteo ambient or calibrated values if physical ESP32 is not connected yet
    sensor_payload = sensor_info.get("reading")
    if not sensor_payload:
        sensor_payload = {
            "temperature": weather_info.get("reference_temperature") or 32.0,
            "humidity": weather_info.get("reference_humidity") or 68.0,
            "device_id": "WEATHER-FEED-RCE",
            "source": "weather_feed_fallback",
            "is_physical": False,
            "notice": "Awaiting physical ESP32 connection. Currently showing live Open-Meteo ambient readings."
        }

    ist_tz = timezone(timedelta(hours=5, minutes=30))
    now_ist = datetime.now(ist_tz)
    now_epoch = time.time()

    is_physical = bool(sensor_info.get("is_online", False) and not sensor_info.get("is_simulated", False))
    time_source = "esp32_sensor" if is_physical else "temporary_source"
    time_source_label = "ESP32 Sensor Hardware" if is_physical else "Open-Meteo Source (IST - Temporary)"

    if is_physical and sensor_service.last_physical_reading:
        reading = sensor_service.last_physical_reading
        reading_ts = reading.get("timestamp")
        recorded_at = reading.get("recorded_at") or now_epoch
        elapsed = max(0.0, now_epoch - recorded_at)
        try:
            if reading_ts:
                dt_reading = datetime.strptime(reading_ts, "%Y-%m-%d %H:%M:%S").replace(tzinfo=ist_tz)
                current_time_dt = dt_reading + timedelta(seconds=elapsed)
            else:
                current_time_dt = now_ist
        except Exception:
            current_time_dt = now_ist
        current_epoch = current_time_dt.timestamp()
    else:
        current_time_dt = now_ist
        current_epoch = now_epoch

    return jsonify({
        "timestamp": current_time_dt.strftime("%Y-%m-%d %H:%M:%S"),
        "current_timestamp": current_epoch,
        "time_source": time_source,
        "time_source_label": time_source_label,
        "is_esp32_connected": is_physical,
        "open_meteo_date": current_time_dt.strftime("%d %B %Y").upper(),
        "open_meteo_full_date": current_time_dt.strftime("%A, %d %B %Y").upper(),
        "open_meteo_time": current_time_dt.strftime("%I:%M:%S %p"),
        "open_meteo_time_short": current_time_dt.strftime("%I:%M %p"),
        "open_meteo_timestamp": current_epoch,
        "config": config_info["config"],
        "is_published": config_info["is_published"],
        "physical_sensor_connected": is_physical,
        "sensor": sensor_payload,
        "weather": {
            "open_meteo_date": weather_info.get("open_meteo_date"),
            "open_meteo_full_date": weather_info.get("open_meteo_full_date"),
            "open_meteo_time": weather_info.get("open_meteo_time"),
            "open_meteo_time_short": weather_info.get("open_meteo_time_short"),
            "open_meteo_timestamp": weather_info.get("open_meteo_timestamp"),
            "time_source": weather_info.get("time_source", "Open-Meteo API (Asia/Kolkata)"),
            "rain_probability": weather_info.get("rain_probability", 0),
            "rain_category": weather_info.get("rain_category", "No Rain Expected"),
            "rain_level": weather_info.get("rain_level", "dry"),
            "precipitation_mm": weather_info.get("precipitation", 0.0),
            "rain_mm": weather_info.get("rain", 0.0),
            "surface_pressure": weather_info.get("surface_pressure", 1007.0),
            "cloud_cover": weather_info.get("cloud_cover", 99),
            "forecast_3h": weather_info.get("forecast_3h", {
                "temperature": 24.6,
                "temp_trend": "(-0.5°C trend)",
                "rain_probability": 72,
                "rain_badge": "HIGH (72%)"
            }),
            "weather_code": weather_info.get("weather_code", 0),
            "description": weather_info.get("weather_description", "Partly Cloudy"),
            "icon": weather_info.get("weather_icon", "cloud-sun"),
            "reference_temperature": weather_info.get("reference_temperature"),
            "reference_humidity": weather_info.get("reference_humidity"),
            "last_updated": weather_info.get("last_updated_formatted", "Just now")
        },
        "announcements": announcements
    })


# ------------------------------------------------------------------------------
# Announcements Management API
# ------------------------------------------------------------------------------
@app.route("/api/announcements", methods=["GET"])
def api_get_announcements():
    active_only = request.args.get("active_only", "false").lower() == "true"
    items = announcement_service.get_all(active_only=active_only)
    return jsonify({"count": len(items), "announcements": items})


@app.route("/api/announcements", methods=["POST"])
@login_required
def api_create_announcement():
    data = request.get_json(silent=True) or {}
    try:
        created = announcement_service.create(
            title=data.get("title", ""),
            content=data.get("content", ""),
            priority=data.get("priority", "normal"),
            is_active=data.get("is_active", True)
        )
        return jsonify({"status": "success", "announcement": created}), 201
    except ValueError as e:
        return jsonify({"error": "Bad Request", "message": str(e)}), 400


@app.route("/api/announcements/<int:ann_id>", methods=["PUT"])
@login_required
def api_update_announcement(ann_id):
    data = request.get_json(silent=True) or {}
    try:
        updated = announcement_service.update(
            announcement_id=ann_id,
            title=data.get("title"),
            content=data.get("content"),
            priority=data.get("priority"),
            is_active=data.get("is_active"),
            display_order=data.get("display_order")
        )
        return jsonify({"status": "success", "announcement": updated})
    except ValueError as e:
        return jsonify({"error": "Bad Request", "message": str(e)}), 400


@app.route("/api/announcements/<int:ann_id>", methods=["DELETE"])
@login_required
def api_delete_announcement(ann_id):
    success = announcement_service.delete(ann_id)
    if success:
        return jsonify({"status": "success", "message": f"Announcement {ann_id} deleted"})
    return jsonify({"error": "Not Found", "message": "Announcement does not exist"}), 404


@app.route("/api/announcements/<int:ann_id>/toggle", methods=["POST"])
@login_required
def api_toggle_announcement(ann_id):
    try:
        updated = announcement_service.toggle_active(ann_id)
        return jsonify({"status": "success", "announcement": updated})
    except ValueError as e:
        return jsonify({"error": "Not Found", "message": str(e)}), 404


@app.route("/api/announcements/reorder", methods=["POST"])
@login_required
def api_reorder_announcements():
    data = request.get_json(silent=True) or {}
    order_map = data.get("order", [])
    if not isinstance(order_map, list):
        return jsonify({"error": "Expected 'order' array of integer IDs"}), 400
    
    updated_list = announcement_service.reorder(order_map)
    return jsonify({"status": "success", "announcements": updated_list})


# ------------------------------------------------------------------------------
# Appearance & Themes API
# ------------------------------------------------------------------------------
@app.route("/api/theme", methods=["GET"])
def api_get_theme():
    return jsonify(theme_service.get_theme())


@app.route("/api/theme", methods=["POST"])
@login_required
def api_save_theme():
    data = request.get_json(silent=True) or {}
    saved = theme_service.save_theme(data)
    return jsonify({"status": "success", "theme_info": saved})


@app.route("/api/theme/reset", methods=["POST"])
@login_required
def api_reset_theme():
    data = request.get_json(silent=True) or {}
    preset_id = data.get("preset_id", "rce_navy")
    reset_theme = theme_service.reset_theme(preset_id)
    return jsonify({"status": "success", "theme_info": reset_theme})


# ------------------------------------------------------------------------------
# Reports & Data Export API
# ------------------------------------------------------------------------------
@app.route("/api/export/excel", methods=["GET"])
def api_export_excel():
    """Generates and downloads publication-ready Excel report RCE_Weather_Data.xlsx."""
    start_date = request.args.get("start_date")
    end_date = request.args.get("end_date")
    source_filter = request.args.get("source", "all")

    readings = sensor_service.get_history(
        limit=2000,
        start_date=start_date,
        end_date=end_date,
        source_filter=source_filter
    )

    excel_buffer = excel_service.generate_excel_report(readings)

    return send_file(
        excel_buffer,
        mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        as_attachment=True,
        download_name="RCE_Weather_Data.xlsx"
    )


@app.route("/api/export/csv", methods=["GET"])
def api_export_csv():
    """Generates and downloads RFC-4180 CSV export."""
    start_date = request.args.get("start_date")
    end_date = request.args.get("end_date")
    source_filter = request.args.get("source", "all")

    readings = sensor_service.get_history(
        limit=2000,
        start_date=start_date,
        end_date=end_date,
        source_filter=source_filter
    )

    csv_stream = excel_service.generate_csv_report(readings)
    csv_bytes = csv_stream.getvalue().encode("utf-8-sig")

    return Response(
        csv_bytes,
        mimetype="text/csv",
        headers={"Content-Disposition": "attachment; filename=RCE_Weather_Data.csv"}
    )


# ------------------------------------------------------------------------------
# Application Entry Point
# ------------------------------------------------------------------------------
if __name__ == "__main__":
    port = int(os.getenv("PORT", "5000"))
    debug = os.getenv("FLASK_DEBUG", "True").lower() in ("true", "1", "yes")
    print("\n" + "=" * 70)
    print(" RCE SMART OUTDOOR LED INFORMATION DISPLAY BOARD")
    print(" Ramachandra College of Engineering, Vatluru, Eluru, Andhra Pradesh")
    print("=" * 70)
    print(f" * Server running on: http://127.0.0.1:{port}")
    print(f" * Admin login at:   http://127.0.0.1:{port}/login")
    print(f" * Demo Mode:        {'ACTIVE (Simulated Data)' if sensor_service.demo_mode_enabled else 'OFF'}")
    print("=" * 70 + "\n")
    app.run(host="127.0.0.1", port=port, debug=debug)

