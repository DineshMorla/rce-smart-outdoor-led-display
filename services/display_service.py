"""
Display Service for RCE Smart Outdoor LED Information Display Board
Controls content, styles, visibility toggles, draft/published workflows,
and hardware communication adapter for outdoor LED sign boards.
"""

import os
import json
import socket
import logging
from datetime import datetime
from threading import Lock
from contextlib import contextmanager
import sqlite3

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
    "version": 1
}


class LEDHardwareAdapter:
    """
    Hardware integration adapter for physical Outdoor LED Display panels.
    Supports integration with:
    1. ESP32 driving HUB75 P10/P5 RGB LED Matrix Panels (via HTTP/WebSocket/UDP)
    2. Arduino/ESP32 driving MAX7219 Dot Matrix Panels (via Serial or Wi-Fi)
    3. Commercial RS485 / Modbus / Ethernet LED Signage Controllers
    """
    def __init__(self):
        self.ip = os.getenv("LED_HARDWARE_IP", "").strip()
        self.port = int(os.getenv("LED_HARDWARE_PORT", "8080"))
        self.timeout = 2.0  # seconds

    def is_hardware_connected(self) -> bool:
        """
        Attempts a quick TCP ping to verify if the physical LED controller is reachable.
        If no IP configured or connection fails, cleanly returns False.
        """
        if not self.ip:
            return False
            
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
                sock.settimeout(self.timeout)
                result = sock.connect_ex((self.ip, self.port))
                return result == 0
        except Exception as e:
            logger.debug(f"Hardware ping check failed: {e}")
            return False

    def transmit_to_hardware(self, payload: dict) -> tuple[bool, str]:
        """
        Transmits display payload to physical LED board.
        Returns: (success: bool, status_message: str)
        """
        if not self.ip:
            return False, "Preview only — LED device not connected (No hardware IP configured in .env)."

        if not self.is_hardware_connected():
            return False, f"Preview only — LED device not connected (Target {self.ip}:{self.port} unreachable)."

        try:
            # Send payload to LED device via TCP socket / HTTP
            json_bytes = (json.dumps(payload) + "\n").encode("utf-8")
            with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
                sock.settimeout(4.0)
                sock.connect((self.ip, self.port))
                sock.sendall(json_bytes)
                response = sock.recv(1024).decode("utf-8")
                return True, f"Successfully transmitted to physical LED controller at {self.ip}:{self.port} ({response.strip()})"
        except Exception as e:
            logger.error(f"Error transmitting to physical LED controller: {e}")
            return False, f"Preview only — Hardware transmission error ({str(e)})"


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

        return {
            "config": config,
            "is_published": is_published,
            "updated_at": updated_at,
            "published_at": published_at,
            "hardware_connected": hw_connected,
            "hardware_target": f"{self.hardware_adapter.ip}:{self.hardware_adapter.port}" if self.hardware_adapter.ip else "None",
            "status_notice": (
                "Physical LED connected and synchronized" 
                if hw_connected 
                else "Preview only — LED device not connected"
            )
        }

    def save_draft(self, updated_fields: dict):
        """Saves modifications as a draft without immediately publishing."""
        current = self.get_config()["config"]
        # Merge validated fields
        for k, v in updated_fields.items():
            if k in DEFAULT_DISPLAY_CONFIG or k.startswith("college_"):
                current[k] = v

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
                    new_title = current.get("main_title") or "CAMPUS ANNOUNCEMENT"
                    new_content = current.get("announcement_text") or "Campus Information"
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

        return self.get_config()


# Global singleton instance
display_service = DisplayService()
