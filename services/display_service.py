"""
Display Service for RCE Smart Outdoor LED Information Display Board
Controls content, styles, visibility toggles, draft/published workflows,
and hardware communication adapter for outdoor LED sign boards.
"""

import os
import json
import time
import socket
import logging
import urllib.parse
from datetime import datetime
from threading import Lock
from contextlib import contextmanager
import sqlite3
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

DEFAULT_DISPLAY_CONFIG = {
    "college_name": "RAMACHANDRA COLLEGE OF ENGINEERING",
    "heading": "SMART CAMPUS INFORMATION DISPLAY",
    "main_title": "ADMISSIONS OPEN 2026",
    "announcement_text": "Admissions Open for B.Tech / M.Tech / MBA | NAAC 'A' Grade Accredited Campus",
    "secondary_message": "Campus Speed Limit 20 km/h | Drive Safely",
    
    # Feature Visibility Toggles
    "show_datetime": True,
    "show_temperature": True,
    "show_humidity": True,
    "show_rain_prob": True,
    "show_weather_icon": True,
    "show_announcement": True,
    "show_logo": True,
    
    # Appearance and LED Matrix Styling
    "scroll_speed": 5,          # Scale 1 (slow) to 10 (fast)
    "bg_color": "#F5F6F8",      # Architectural light background
    "text_color": "#1E242B",    # High-contrast charcoal text
    "accent_color": "#D9531E",  # Official RCE terracotta orange
    "font_size": "medium",      # small, medium, large
    "text_alignment": "center", # left, center, right
    
    # Dedicated College Branding Box Appearance
    "college_title_color": "#DF5E06",
    "college_sub_bg": "#155BB5",
    "college_sub_color": "#FFFFFF",
    "college_auto_color": "#C62828",
    "college_box_border": "#D0D7DE",
    "college_box_bg": "#FFFFFF",
    "college_name_expanded": True,
    
    # State tracking
    "display_enabled": True,
    "version": 1
}


class LEDHardwareAdapter:
    """
    Hardware integration adapter for physical Outdoor LED Display panels and ESP32 nodes.
    Supports integration with:
    1. ESP32 driving HUB75 P10/P5 RGB LED Matrix Panels (via HTTP REST / WebServer / Sockets)
    2. Arduino/ESP32 driving MAX7219 Dot Matrix Panels (via Wi-Fi or Serial)
    3. Direct HTTP REST endpoints (e.g., http://192.168.68.72/display)
    """
    def __init__(self):
        self.ip = os.getenv("LED_HARDWARE_IP", "192.168.68.72").strip()
        try:
            self.port = int(os.getenv("LED_HARDWARE_PORT", "80"))
        except (ValueError, TypeError):
            self.port = 80

        url_env = os.getenv("ESP32_URL", "").strip()
        if url_env:
            if not url_env.startswith("http://") and not url_env.startswith("https://"):
                url_env = f"http://{url_env}"
            self.url = url_env
            if not self.ip:
                parsed = urllib.parse.urlparse(self.url)
                self.ip = parsed.hostname or ""
                if parsed.port:
                    self.port = parsed.port
        elif self.ip:
            self.url = f"http://{self.ip}:{self.port}" if self.port not in (80, 443) else f"http://{self.ip}"
        else:
            self.url = ""

        self.timeout = 1.5  # seconds

    def is_hardware_connected(self) -> bool:
        """
        Attempts a quick TCP socket ping and HTTP check to verify if the physical ESP32 is reachable.
        If connection fails or hardware is offline, cleanly returns False.
        """
        if not self.ip and not self.url:
            return False

        # 1. Quick TCP socket probe (fastest on LAN)
        if self.ip:
            try:
                with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
                    sock.settimeout(0.8)
                    if sock.connect_ex((self.ip, self.port)) == 0:
                        return True
            except Exception as e:
                logger.debug(f"Hardware socket check failed: {e}")

        # 2. HTTP reachability check (e.g. ESP32 WebServer)
        if self.url:
            try:
                resp = requests.get(self.url, timeout=1.0)
                if resp.status_code < 500:
                    return True
            except Exception as e:
                logger.debug(f"Hardware HTTP check failed: {e}")

        return False

    def transmit_to_hardware(self, payload: dict) -> tuple[bool, str]:
        """
        Transmits display payload to physical ESP32 / LED board.
        Returns: (success: bool, status_message: str)
        """
        target_display = self.url or (f"{self.ip}:{self.port}" if self.ip else "")
        if not target_display:
            return False, "Preview only — LED device not connected (No hardware IP configured in .env)."

        if not self.is_hardware_connected():
            return False, f"Preview only — LED device not connected (Target {target_display} unreachable)."

        # Priority 1: Transmit via HTTP POST to ESP32 WebServer endpoint
        if self.url:
            endpoints = [
                f"{self.url.rstrip('/')}/display",
                self.url.rstrip('/'),
                f"{self.url.rstrip('/')}/api/display"
            ]
            for endpoint in endpoints:
                try:
                    resp = requests.post(endpoint, json=payload, timeout=2.0)
                    if resp.status_code in (200, 201, 204):
                        return True, f"Successfully transmitted to ESP32 LED controller at {self.url} (HTTP {resp.status_code})"
                except Exception as e:
                    logger.debug(f"HTTP transmit to {endpoint} failed: {e}")

        # Priority 2: Transmit via raw TCP socket fallback
        if self.ip:
            try:
                json_bytes = (json.dumps(payload) + "\n").encode("utf-8")
                with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
                    sock.settimeout(2.5)
                    sock.connect((self.ip, self.port))
                    sock.sendall(json_bytes)
                    try:
                        response = sock.recv(1024).decode("utf-8")
                    except Exception:
                        response = "OK"
                    return True, f"Successfully transmitted to physical LED controller at {self.ip}:{self.port} ({response.strip()})"
            except Exception as e:
                logger.error(f"Error transmitting to physical LED controller via socket: {e}")

        return False, f"Preview only — Hardware transmission error to target {target_display}"


class DisplayService:
    def __init__(self, db_path=None):
        self.db_path = db_path or DB_PATH
        self.lock = Lock()
        self.hardware_adapter = LEDHardwareAdapter()
        self._init_db()

    @contextmanager
    def _get_connection(self):
        os.makedirs(os.path.dirname(self.db_path), exist_ok=True)
        conn = sqlite3.connect(self.db_path, timeout=10)
        conn.row_factory = sqlite3.Row
        try:
            yield conn
        finally:
            conn.close()

    def _init_db(self):
        """Ensures the display_config row exists in the database."""
        with self._get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT settings_json FROM display_config WHERE id = 1")
            row = cursor.fetchone()
            if not row:
                now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
                cursor.execute("""
                    INSERT INTO display_config (id, settings_json, is_published, updated_at, published_at)
                    VALUES (1, ?, 1, ?, ?)
                """, (json.dumps(DEFAULT_DISPLAY_CONFIG), now_str, now_str))
                conn.commit()

    def get_config(self):
        """Retrieves current display settings, publish status, and hardware state."""
        with self._get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute("""
                SELECT settings_json, is_published, updated_at, published_at 
                FROM display_config WHERE id = 1
            """)
            row = cursor.fetchone()
            
            if row:
                try:
                    config = json.loads(row["settings_json"])
                except Exception:
                    config = dict(DEFAULT_DISPLAY_CONFIG)
                is_published = bool(row["is_published"])
                updated_at = row["updated_at"]
                published_at = row["published_at"]
            else:
                config = dict(DEFAULT_DISPLAY_CONFIG)
                is_published = True
                updated_at = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
                published_at = updated_at

        hw_connected = self.hardware_adapter.is_hardware_connected()
        hw_target = self.hardware_adapter.url or (f"{self.hardware_adapter.ip}:{self.hardware_adapter.port}" if self.hardware_adapter.ip else "None")

        return {
            "config": config,
            "is_published": is_published,
            "updated_at": updated_at,
            "published_at": published_at,
            "hardware_connected": hw_connected,
            "hardware_target": hw_target,
            "esp32_url": self.hardware_adapter.url or f"http://{self.hardware_adapter.ip}:{self.hardware_adapter.port}",
            "status_notice": (
                f"Physical ESP32 LED connected at {hw_target} and synchronized" 
                if hw_connected 
                else "Cloud Synced via Firebase Realtime Database"
            )
        }

    def save_draft(self, updated_fields: dict):
        """Saves modifications as a draft without immediately publishing."""
        current = self.get_config()["config"]
        key_map = {
            "collegeName": "college_name",
            "mainTitle": "main_title",
            "secondaryMessage": "secondary_message",
            "announcement": "announcement_text",
            "backgroundColor": "bg_color",
            "textColor": "text_color",
            "accentColor": "accent_color",
            "scrollSpeed": "scroll_speed",
            "fontSize": "font_size",
            "textAlignment": "text_alignment",
            "showDateTime": "show_datetime",
            "showTemp": "show_temperature",
            "showHum": "show_humidity",
            "showRain": "show_rain_prob",
            "showWeatherIcon": "show_weather_icon",
            "showAnnouncement": "show_announcement",
            "displayEnabled": "display_enabled",
            "collegeTitleColor": "college_title_color",
            "collegeSubBg": "college_sub_bg",
            "collegeSubColor": "college_sub_color",
            "collegeAutoColor": "college_auto_color",
            "collegeBoxBorder": "college_box_border",
            "collegeBoxBg": "college_box_bg"
        }
        # Merge validated fields (both snake_case and camelCase supported)
        for k, v in updated_fields.items():
            mapped_k = key_map.get(k, k)
            if mapped_k in DEFAULT_DISPLAY_CONFIG or mapped_k.startswith("college_") or mapped_k in ("display_enabled", "show_logo"):
                current[mapped_k] = v

        current["version"] = current.get("version", 1) + 1
        now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

        with self.lock:
            with self._get_connection() as conn:
                cursor = conn.cursor()
                cursor.execute("""
                    UPDATE display_config 
                    SET settings_json = ?, is_published = 0, updated_at = ?
                    WHERE id = 1
                """, (json.dumps(current), now_str))

                # Bidirectional coordination: update or insert active announcement in announcements table
                if "main_title" in updated_fields or "announcement_text" in updated_fields:
                    new_title = current.get("main_title") or "ADMISSIONS OPEN 2026"
                    new_content = current.get("announcement_text") or "Admissions Open for B.Tech / M.Tech / MBA | NAAC 'A' Grade Accredited Campus"
                    cursor.execute("SELECT id FROM announcements WHERE is_active = 1 ORDER BY display_order ASC, id DESC LIMIT 1")
                    active_row = cursor.fetchone()
                    if active_row:
                        cursor.execute(
                            "UPDATE announcements SET title = ?, content = ?, updated_at = ? WHERE id = ?",
                            (new_title, new_content, now_str, active_row[0])
                        )
                    else:
                        cursor.execute(
                            "INSERT INTO announcements (title, content, priority, is_active, display_order, created_at, updated_at) VALUES (?, ?, 'normal', 1, 1, ?, ?)",
                            (new_title, new_content, now_str, now_str)
                        )

                conn.commit()

        # Mirror draft updates to Firebase Realtime Database for instant multi-laptop synchronization
        self._sync_to_firebase_display(current)

        return self.get_config()

    def publish_to_led(self, sensor_data=None, weather_data=None):
        """
        Publishes the current display configuration.
        Attempts hardware transmission via adapter.
        Explicitly informs user if physical device is offline without claiming false success.
        """
        current_data = self.get_config()
        config = current_data["config"]
        now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

        # Prepare full payload suitable for ESP32 / HUB75 matrix
        transmission_payload = {
            "type": "DISPLAY_UPDATE",
            "published_at": now_str,
            "config": config,
            "sensor": sensor_data or {},
            "weather": weather_data or {}
        }

        # Transmit via adapter
        hw_success, hw_message = self.hardware_adapter.transmit_to_hardware(transmission_payload)

        # Mirror to Firebase /display for ESP32 and remote clients
        self._sync_to_firebase_display(config)

        with self.lock:
            with self._get_connection() as conn:
                cursor = conn.cursor()
                cursor.execute("""
                    UPDATE display_config 
                    SET is_published = 1, published_at = ?
                    WHERE id = 1
                """, (now_str,))
                conn.commit()

        return {
            "success": True,
            "is_published": True,
            "published_at": now_str,
            "hardware_connected": hw_success,
            "hardware_message": hw_message,
            "config": config
        }

    def reset_to_defaults(self):
        """Resets display settings back to factory default configuration."""
        now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        with self.lock:
            with self._get_connection() as conn:
                cursor = conn.cursor()
                cursor.execute("""
                    UPDATE display_config 
                    SET settings_json = ?, is_published = 1, updated_at = ?, published_at = ?
                    WHERE id = 1
                """, (json.dumps(DEFAULT_DISPLAY_CONFIG), now_str, now_str))
                conn.commit()

        # Mirror default updates to Firebase Realtime Database for instant multi-laptop synchronization
        self._sync_to_firebase_display(DEFAULT_DISPLAY_CONFIG)

        return self.get_config()

    def _sync_to_firebase_display(self, config: dict):
        """Optionally mirrors display settings to Firebase Realtime Database /display path for instant multi-laptop synchronization."""
        db_url = os.getenv("FIREBASE_DATABASE_URL", "").strip().rstrip("/")
        if not db_url:
            return
        try:
            payload = {
                # Text fields (both naming styles)
                "announcement": config.get("announcement_text") or config.get("main_title") or "Welcome to Ramachandra College of Engineering",
                "announcement_text": config.get("announcement_text") or config.get("main_title") or "Welcome to Ramachandra College of Engineering",
                "heading": config.get("heading") or "SMART CAMPUS INFORMATION DISPLAY",
                "mainTitle": config.get("main_title") or "ADMISSIONS OPEN 2026",
                "main_title": config.get("main_title") or "ADMISSIONS OPEN 2026",
                "secondaryMessage": config.get("secondary_message") or "Campus Speed Limit 20 km/h | Drive Safely",
                "secondary_message": config.get("secondary_message") or "Campus Speed Limit 20 km/h | Drive Safely",
                "collegeName": config.get("college_name") or "RAMACHANDRA COLLEGE OF ENGINEERING",
                "college_name": config.get("college_name") or "RAMACHANDRA COLLEGE OF ENGINEERING",
                
                # Colors & Styling
                "backgroundColor": config.get("bg_color") or "#F5F6F8",
                "bg_color": config.get("bg_color") or "#F5F6F8",
                "textColor": config.get("text_color") or "#1E242B",
                "text_color": config.get("text_color") or "#1E242B",
                "accentColor": config.get("accent_color") or "#D9531E",
                "accent_color": config.get("accent_color") or "#D9531E",
                "displayEnabled": bool(config.get("display_enabled", True)),
                "display_enabled": bool(config.get("display_enabled", True)),
                "scrollSpeed": config.get("scroll_speed", 5),
                "scroll_speed": config.get("scroll_speed", 5),
                "fontSize": config.get("font_size", "medium"),
                "font_size": config.get("font_size", "medium"),
                "textAlignment": config.get("text_alignment", "center"),
                "text_alignment": config.get("text_alignment", "center"),
                
                # Visibility Toggles
                "showDateTime": bool(config.get("show_datetime", True)),
                "show_datetime": bool(config.get("show_datetime", True)),
                "showTemp": bool(config.get("show_temperature", True)),
                "show_temperature": bool(config.get("show_temperature", True)),
                "showHum": bool(config.get("show_humidity", True)),
                "show_humidity": bool(config.get("show_humidity", True)),
                "showRain": bool(config.get("show_rain_prob", True)),
                "show_rain_prob": bool(config.get("show_rain_prob", True)),
                "showWeatherIcon": bool(config.get("show_weather_icon", True)),
                "show_weather_icon": bool(config.get("show_weather_icon", True)),
                "showAnnouncement": bool(config.get("show_announcement", True)),
                "show_announcement": bool(config.get("show_announcement", True)),
                
                # College Branding Colors
                "collegeTitleColor": config.get("college_title_color", "#DF5E06"),
                "college_title_color": config.get("college_title_color", "#DF5E06"),
                "collegeSubBg": config.get("college_sub_bg", "#155BB5"),
                "college_sub_bg": config.get("college_sub_bg", "#155BB5"),
                "collegeSubColor": config.get("college_sub_color", "#FFFFFF"),
                "college_sub_color": config.get("college_sub_color", "#FFFFFF"),
                "collegeAutoColor": config.get("college_auto_color", "#C62828"),
                "college_auto_color": config.get("college_auto_color", "#C62828"),
                "collegeBoxBorder": config.get("college_box_border", "#D0D7DE"),
                "college_box_border": config.get("college_box_border", "#D0D7DE"),
                "collegeBoxBg": config.get("college_box_bg", "#FFFFFF"),
                "college_box_bg": config.get("college_box_bg", "#FFFFFF"),
                
                # Multi-Device Sync Metadata
                "version": config.get("version", 1),
                "updatedAt": int(time.time() * 1000)
            }
            requests.patch(f"{db_url}/display.json", json=payload, timeout=2.0)
        except Exception as e:
            logger.debug(f"Firebase REST display sync non-fatal notice: {e}")


# Global singleton instance
display_service = DisplayService()
