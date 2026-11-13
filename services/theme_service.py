"""
Theme and Appearance Service for RCE Smart Outdoor LED Information Display Board
Manages dashboard color styling presets, custom color palettes, and persistence.
"""

import os
import json
import logging
import sqlite3
from datetime import datetime
from contextlib import contextmanager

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

THEME_PRESETS = {
    "rce_navy": {
        "name": "RCE Navy & Gold",
        "preset_id": "rce_navy",
        "dash_bg": "#0A192F",
        "dash_card": "#112240",
        "dash_sidebar": "#07101E",
        "dash_text": "#F8FAFC",
        "dash_accent": "#F59E0B",
        "led_bg": "#050B14",
        "led_text": "#00FF66",
        "led_accent": "#F59E0B",
        "announcement_color": "#FBBF24",
        "font_size": "medium",
        "alignment": "center"
    },
    "light_pro": {
        "name": "Light Professional",
        "preset_id": "light_pro",
        "dash_bg": "#F8FAFC",
        "dash_card": "#FFFFFF",
        "dash_sidebar": "#0F172A",
        "dash_text": "#0F172A",
        "dash_accent": "#2563EB",
        "led_bg": "#0A1128",
        "led_text": "#FFFFFF",
        "led_accent": "#38BDF8",
        "announcement_color": "#2563EB",
        "font_size": "medium",
        "alignment": "center"
    },
    "high_contrast": {
        "name": "High Contrast",
        "preset_id": "high_contrast",
        "dash_bg": "#000000",
        "dash_card": "#121212",
        "dash_sidebar": "#080808",
        "dash_text": "#FFFFFF",
        "dash_accent": "#00FF66",
        "led_bg": "#000000",
        "led_text": "#00FF66",
        "led_accent": "#FFFF00",
        "announcement_color": "#FFFF00",
        "font_size": "large",
        "alignment": "center"
    },
    "terracotta_campus": {
        "name": "RCE Terracotta Heritage",
        "preset_id": "terracotta_campus",
        "dash_bg": "#F5F6F8",
        "dash_card": "#FFFFFF",
        "dash_sidebar": "#1E242B",
        "dash_text": "#1E242B",
        "dash_accent": "#DF5E06",
        "led_bg": "#F5F6F8",
        "led_text": "#1E242B",
        "led_accent": "#DF5E06",
        "announcement_color": "#DF5E06",
        "font_size": "medium",
        "alignment": "center"
    },
    "cyber_matrix": {
        "name": "Cyber Emerald Matrix",
        "preset_id": "cyber_matrix",
        "dash_bg": "#040D1A",
        "dash_card": "#0B1E36",
        "dash_sidebar": "#020710",
        "dash_text": "#E0F2FE",
        "dash_accent": "#00E5FF",
        "led_bg": "#020914",
        "led_text": "#00FF88",
        "led_accent": "#00E5FF",
        "announcement_color": "#38BDF8",
        "font_size": "medium",
        "alignment": "center"
    },
    "nordic_light": {
        "name": "Nordic Ice & Arctic Sky",
        "preset_id": "nordic_light",
        "dash_bg": "#F0F4F8",
        "dash_card": "#FFFFFF",
        "dash_sidebar": "#1E293B",
        "dash_text": "#0F172A",
        "dash_accent": "#0284C7",
        "led_bg": "#0A1128",
        "led_text": "#FFFFFF",
        "led_accent": "#38BDF8",
        "announcement_color": "#0284C7",
        "font_size": "medium",
        "alignment": "center"
    },
    "warm_sand": {
        "name": "Warm Sand & Amber",
        "preset_id": "warm_sand",
        "dash_bg": "#FBF9F5",
        "dash_card": "#FFFFFF",
        "dash_sidebar": "#292524",
        "dash_text": "#292524",
        "dash_accent": "#D97706",
        "led_bg": "#1C1917",
        "led_text": "#FEF3C7",
        "led_accent": "#F59E0B",
        "announcement_color": "#D97706",
        "font_size": "medium",
        "alignment": "center"
    },
    "mint_clean": {
        "name": "Mint Botanical Clean",
        "preset_id": "mint_clean",
        "dash_bg": "#F0FDF4",
        "dash_card": "#FFFFFF",
        "dash_sidebar": "#064E3B",
        "dash_text": "#064E3B",
        "dash_accent": "#059669",
        "led_bg": "#022C22",
        "led_text": "#ECFDF5",
        "led_accent": "#34D399",
        "announcement_color": "#059669",
        "font_size": "medium",
        "alignment": "center"
    },
    "donezo_emerald": {
        "name": "Donezo Forest Emerald",
        "preset_id": "donezo_emerald",
        "dash_bg": "#F4F5F7",
        "dash_card": "#FFFFFF",
        "dash_sidebar": "#FFFFFF",
        "dash_text": "#111827",
        "dash_accent": "#0D5C3A",
        "led_bg": "#0D5C3A",
        "led_text": "#FFFFFF",
        "led_accent": "#10B981",
        "announcement_color": "#0D5C3A",
        "font_size": "medium",
        "alignment": "center"
    },
    "bizlink_modern": {
        "name": "BizLink Modern Minimal",
        "preset_id": "bizlink_modern",
        "dash_bg": "#F6F7EF",
        "dash_card": "#FFFFFF",
        "dash_sidebar": "#FFFFFF",
        "dash_text": "#111111",
        "dash_accent": "#111111",
        "led_bg": "#111111",
        "led_text": "#FFFFFF",
        "led_accent": "#F6F7EF",
        "announcement_color": "#111111",
        "font_size": "medium",
        "alignment": "center"
    }
}


class ThemeService:
    def __init__(self, db_path=None):
        self.db_path = db_path or DB_PATH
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
        with self._get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS theme_config (
                    id INTEGER PRIMARY KEY CHECK (id = 1),
                    settings_json TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
            """)
            cursor.execute("SELECT settings_json FROM theme_config WHERE id = 1")
            row = cursor.fetchone()
            if not row:
                now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
                cursor.execute("""
                    INSERT INTO theme_config (id, settings_json, updated_at)
                    VALUES (1, ?, ?)
                """, (json.dumps(THEME_PRESETS["rce_navy"]), now_str))
                conn.commit()

    def get_theme(self):
        with self._get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT settings_json, updated_at FROM theme_config WHERE id = 1")
            row = cursor.fetchone()
            if row:
                try:
                    theme = json.loads(row["settings_json"])
                except Exception:
                    theme = dict(THEME_PRESETS["rce_navy"])
                return {
                    "theme": theme,
                    "updated_at": row["updated_at"],
                    "presets": list(THEME_PRESETS.values())
                }
            return {
                "theme": dict(THEME_PRESETS["rce_navy"]),
                "updated_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
                "presets": list(THEME_PRESETS.values())
            }

    def save_theme(self, updated_theme: dict):
        current = self.get_theme()["theme"]
        for key in THEME_PRESETS["rce_navy"].keys():
            if key in updated_theme:
                current[key] = updated_theme[key]
        current["preset_id"] = updated_theme.get("preset_id", "custom")
        now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

        with self._get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute("""
                UPDATE theme_config
                SET settings_json = ?, updated_at = ?
                WHERE id = 1
            """, (json.dumps(current), now_str))
            conn.commit()

        return self.get_theme()

    def reset_theme(self, preset_id="rce_navy"):
        preset = THEME_PRESETS.get(preset_id, THEME_PRESETS["rce_navy"])
        now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        with self._get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute("""
                UPDATE theme_config
                SET settings_json = ?, updated_at = ?
                WHERE id = 1
            """, (json.dumps(preset), now_str))
            conn.commit()
        return self.get_theme()


# Global singleton instance
theme_service = ThemeService()
