"""
Unit & Integration Tests for RCE Smart Display Services
Ramachandra College of Engineering, Vatluru, Eluru
"""

import unittest
import os
import tempfile
import json
import sqlite3
import openpyxl
from unittest.mock import patch, MagicMock

from services.weather_service import WeatherService, WMO_WEATHER_CODES
from services.sensor_service import SensorService
from services.display_service import DisplayService, DEFAULT_DISPLAY_CONFIG
from services.announcement_service import AnnouncementService, sanitize_text
from services.excel_service import ExcelService
from services.theme_service import ThemeService, THEME_PRESETS


class TestServices(unittest.TestCase):
    def setUp(self):
        # Create a temporary test database
        self.temp_db_fd, self.temp_db_path = tempfile.mkstemp(suffix=".db")
        os.close(self.temp_db_fd) # Close immediately so SQLite and Windows have full access
        self.sensor_service = SensorService(db_path=self.temp_db_path)
        self.display_service = DisplayService(db_path=self.temp_db_path)
        self.announcement_service = AnnouncementService(db_path=self.temp_db_path)
        self.theme_service = ThemeService(db_path=self.temp_db_path)
        self.excel_service = ExcelService()

    def tearDown(self):
        try:
            if os.path.exists(self.temp_db_path):
                os.remove(self.temp_db_path)
        except Exception:
            pass

    # --------------------------------------------------------------------------
    # Weather Service Tests
    # --------------------------------------------------------------------------
    def test_weather_service_wmo_decoding(self):
        ws = WeatherService()
        # Verify clear sky
        self.assertIn(0, WMO_WEATHER_CODES)
        self.assertEqual(WMO_WEATHER_CODES[0]["description"], "Clear sky")
        # Verify thunderstorm
        self.assertIn(95, WMO_WEATHER_CODES)
        self.assertEqual(WMO_WEATHER_CODES[95]["description"], "Thunderstorm")

    def test_weather_service_parse_and_fallback(self):
        ws = WeatherService()
        # Test simulated offline failure
        ws.endpoint = "https://invalid-non-existent-domain.open-meteo-test.com"
        result = ws.get_weather(force_refresh=True)
        self.assertFalse(result["available"])
        self.assertIsNone(result["rain_probability"])
        self.assertIn("unavailable", result["status_message"].lower())
        self.assertIn("open_meteo_time", result)
        self.assertIn("open_meteo_date", result)

    def test_weather_service_open_meteo_date_and_time_parsing(self):
        ws = WeatherService()
        mock_payload = {
            "current": {
                "time": "2026-10-27T14:30",
                "temperature_2m": 31.2,
                "relative_humidity_2m": 62.0,
                "precipitation": 0.0,
                "rain": 0.0,
                "weather_code": 1,
                "surface_pressure": 1008.5,
                "cloud_cover": 20
            },
            "hourly": {
                "time": ["2026-10-27T14:00", "2026-10-27T15:00"],
                "precipitation_probability": [10, 15],
                "temperature_2m": [31.0, 31.5],
                "relative_humidity_2m": [62.0, 60.0],
                "weather_code": [1, 1],
                "cloud_cover": [20, 25]
            }
        }
        mock_headers = {"Date": "Tue, 27 Oct 2026 09:00:00 GMT"}
        parsed = ws._parse_open_meteo_response(mock_payload, headers=mock_headers)
        self.assertTrue(parsed["available"])
        self.assertIn("27 OCTOBER 2026", parsed["open_meteo_date"])
        self.assertEqual(parsed["open_meteo_weekday"], "TUESDAY")
        self.assertIn("TUESDAY, 27 OCTOBER 2026", parsed["open_meteo_full_date"])
        self.assertEqual(parsed["open_meteo_time_short"], "02:30 PM")
        self.assertIsNotNone(parsed["open_meteo_timestamp"])

    # --------------------------------------------------------------------------
    # Sensor Service Tests
    # --------------------------------------------------------------------------
    def test_sensor_payload_validation(self):
        # Valid payload
        valid, data = self.sensor_service.validate_reading({
            "temperature": 29.5,
            "humidity": 65.0,
            "device_id": "ESP32-RCE-01"
        })
        self.assertTrue(valid)
        self.assertEqual(data["temperature"], 29.5)
        self.assertEqual(data["humidity"], 65.0)

        # Invalid temperature out of physical range (> 85°C)
        valid, msg = self.sensor_service.validate_reading({
            "temperature": 150.0,
            "humidity": 65.0,
            "device_id": "ESP32-RCE-01"
        })
        self.assertFalse(valid)
        self.assertIn("out of valid physical range", msg)

        # Invalid humidity (< 0%)
        valid, msg = self.sensor_service.validate_reading({
            "temperature": 25.0,
            "humidity": -10.0,
            "device_id": "ESP32-RCE-01"
        })
        self.assertFalse(valid)
        self.assertIn("out of valid physical range", msg)

        # Missing device ID
        valid, msg = self.sensor_service.validate_reading({
            "temperature": 25.0,
            "humidity": 50.0,
            "device_id": ""
        })
        self.assertFalse(valid)
        self.assertIn("Missing or blank 'device_id'", msg)

    def test_sensor_recording_and_no_duplicate_on_refresh(self):
        initial_history = self.sensor_service.get_history(limit=500)
        initial_count = len(initial_history)

        # Add single reading
        reading = self.sensor_service.record_reading(
            temperature=31.4,
            humidity=62.0,
            device_id="ESP32-RCE-TEST",
            source="physical_sensor"
        )
        self.assertEqual(reading["temperature"], 31.4)

        # Verify DB count increased exactly by 1
        after_count = len(self.sensor_service.get_history(limit=500))
        self.assertEqual(after_count, initial_count + 1)

        # Getting latest status does NOT insert rows
        status1 = self.sensor_service.get_latest_status()
        status2 = self.sensor_service.get_latest_status()
        self.assertEqual(len(self.sensor_service.get_history(limit=500)), after_count)

    # --------------------------------------------------------------------------
    # Display Service Tests
    # --------------------------------------------------------------------------
    def test_display_draft_and_publish(self):
        config_info = self.display_service.get_config()
        self.assertIn("college_name", config_info["config"])
        self.assertTrue(config_info["is_published"])

        # Save draft
        updated = self.display_service.save_draft({"main_title": "EXAMINATION SCHEDULE POSTED"})
        self.assertEqual(updated["config"]["main_title"], "EXAMINATION SCHEDULE POSTED")
        self.assertFalse(updated["is_published"])

        # Publish
        pub_result = self.display_service.publish_to_led()
        self.assertTrue(pub_result["is_published"])
        # Hardware is not connected in test environment, verify transparent notice
        self.assertFalse(pub_result["hardware_connected"])
        self.assertIn("Preview only — LED device not connected", pub_result["hardware_message"])

    # --------------------------------------------------------------------------
    # Announcement Service & Sanitization Tests
    # --------------------------------------------------------------------------
    def test_announcements_crud_and_sanitization(self):
        # Test XSS Sanitization
        raw_xss = "<script>alert('hack')</script>Annual Day Celebrations"
        cleaned = sanitize_text(raw_xss)
        self.assertNotIn("<script>", cleaned)
        self.assertIn("Annual Day Celebrations", cleaned)

        # Create
        created = self.announcement_service.create(
            title="Tech Fest 2026",
            content="Paper presentations and robotics competitions",
            priority="high"
        )
        self.assertEqual(created["title"], "Tech Fest 2026")
        self.assertEqual(created["priority"], "high")
        self.assertTrue(created["is_active"])

        # Update
        updated = self.announcement_service.update(
            created["id"],
            title="Tech Fest 2026 - Updated Dates"
        )
        self.assertEqual(updated["title"], "Tech Fest 2026 - Updated Dates")

        # Toggle Active
        toggled = self.announcement_service.toggle_active(created["id"])
        self.assertFalse(bool(toggled["is_active"]))

        # Delete
        deleted = self.announcement_service.delete(created["id"])
        self.assertTrue(deleted)
        self.assertIsNone(self.announcement_service.get_by_id(created["id"]))

    # --------------------------------------------------------------------------
    # Excel & CSV Export Tests
    # --------------------------------------------------------------------------
    def test_excel_export_creates_valid_workbook(self):
        sample_readings = [
            {
                "id": 1,
                "timestamp": "2026-10-16 10:00:00",
                "temperature": 30.5,
                "humidity": 65.0,
                "device_id": "ESP32-RCE-01",
                "source": "physical_sensor",
                "rain_probability": 10,
                "weather_code": 1,
                "open_meteo_temp": 30.0,
                "open_meteo_humidity": 64.0
            },
            {
                "id": 2,
                "timestamp": "2026-10-16 10:30:00",
                "temperature": 31.0,
                "humidity": 63.0,
                "device_id": "ESP32-RCE-01",
                "source": "physical_sensor",
                "rain_probability": 15,
                "weather_code": 2,
                "open_meteo_temp": 30.8,
                "open_meteo_humidity": 62.0
            }
        ]

        excel_buf = self.excel_service.generate_excel_report(sample_readings)
        self.assertIsNotNone(excel_buf)
        excel_buf.seek(0)

        # Verify openpyxl can load and read back the generated workbook
        wb = openpyxl.load_workbook(excel_buf)
        self.assertIn("RCE Weather Data", wb.sheetnames)
        ws = wb["RCE Weather Data"]

        # Check college name banner
        self.assertIn("RAMACHANDRA COLLEGE OF ENGINEERING", ws["A1"].value)
        # Check column headers on row 8
        self.assertEqual(ws["C8"].value, "Sensor Temp (°C)")
        self.assertEqual(ws["D8"].value, "Sensor Humidity (%)")
        # Check row 9 data
        self.assertEqual(ws["C9"].value, 30.5)

    def test_display_announcement_bidirectional_sync(self):
        # 1. Saving display draft updates announcement table
        self.display_service.save_draft({
            "main_title": "ADMISSIONS OPEN 2026",
            "announcement_text": "B.Tech and M.Tech Admissions Open - Apply Today",
            "bg_color": "#F5F6F8",
            "text_color": "#1E242B",
            "accent_color": "#D9531E"
        })
        announcements = self.announcement_service.get_all()
        self.assertTrue(len(announcements) > 0)
        self.assertEqual(announcements[0]["title"], "ADMISSIONS OPEN 2026")
        self.assertEqual(announcements[0]["content"], "B.Tech and M.Tech Admissions Open - Apply Today")

        # 2. Updating announcement synchronizes back to display config
        first_id = announcements[0]["id"]
        self.announcement_service.update(
            first_id,
            title="KREYA 2K26 NATIONAL FEST",
            content="Annual National Technical Symposium on March 25"
        )
        cfg = self.display_service.get_config()["config"]
        self.assertEqual(cfg["main_title"], "KREYA 2K26 NATIONAL FEST")
        self.assertEqual(cfg["announcement_text"], "Annual National Technical Symposium on March 25")

    def test_theme_service_presets_and_custom(self):
        # Verify presets exist including BizLink modern and Donezo emerald
        self.assertEqual(len(THEME_PRESETS), 10)
        self.assertIn("rce_navy", THEME_PRESETS)
        self.assertIn("light_pro", THEME_PRESETS)
        self.assertIn("high_contrast", THEME_PRESETS)
        self.assertIn("terracotta_campus", THEME_PRESETS)
        self.assertIn("cyber_matrix", THEME_PRESETS)
        self.assertIn("nordic_light", THEME_PRESETS)
        self.assertIn("warm_sand", THEME_PRESETS)
        self.assertIn("mint_clean", THEME_PRESETS)
        self.assertIn("donezo_emerald", THEME_PRESETS)
        self.assertIn("bizlink_modern", THEME_PRESETS)

        # Apply a preset via reset_theme
        preset_res = self.theme_service.reset_theme("terracotta_campus")
        self.assertEqual(preset_res["theme"]["preset_id"], "terracotta_campus")
        self.assertEqual(preset_res["theme"]["dash_accent"], "#DF5E06")

        # Save and retrieve custom palette
        custom_res = self.theme_service.save_theme({
            "dash_bg": "#121820",
            "dash_card": "#1E2632",
            "dash_text": "#F0F4F8",
            "dash_accent": "#00E5FF",
            "preset_id": "custom"
        })
        self.assertEqual(custom_res["theme"]["preset_id"], "custom")
        current = self.theme_service.get_theme()
        self.assertEqual(current["theme"]["preset_id"], "custom")
        self.assertEqual(current["theme"]["dash_accent"], "#00E5FF")

    def test_display_service_college_branding_keys(self):
        # Save custom college branding colors
        draft = self.display_service.save_draft({
            "college_title_color": "#DF5E06",
            "college_sub_bg": "#155BB5",
            "college_sub_color": "#FFFFFF",
            "college_auto_color": "#C62828",
            "college_box_border": "#D0D7DE",
            "college_box_bg": "#FAFAFA"
        })
        cfg = self.display_service.get_config()["config"]
        self.assertEqual(cfg["college_title_color"], "#DF5E06")
        self.assertEqual(cfg["college_sub_bg"], "#155BB5")
        self.assertEqual(cfg["college_box_bg"], "#FAFAFA")

    def test_csv_export_format(self):
        sample = [{
            "id": 1, "timestamp": "2026-10-16 12:00:00", "temperature": 32.1,
            "humidity": 58.0, "device_id": "ESP32-01", "source": "physical_sensor",
            "rain_probability": 0, "weather_code": 0, "open_meteo_temp": 32.0, "open_meteo_humidity": 58.0
        }]
        csv_stream = self.excel_service.generate_csv_report(sample)
        content = csv_stream.getvalue()
        self.assertIn("Timestamp_IST", content)
        self.assertIn("32.1", content)
        self.assertIn("physical_sensor", content)

    def test_display_service_scroll_font_and_separate_sections(self):
        # 1. Save scroll speed, font size, and text alignment
        self.display_service.save_draft({
            "scroll_speed": 8,
            "font_size": "large",
            "text_alignment": "left"
        })
        cfg = self.display_service.get_config()["config"]
        self.assertEqual(cfg["scroll_speed"], 8)
        self.assertEqual(cfg["font_size"], "large")
        self.assertEqual(cfg["text_alignment"], "left")

        # 2. Save separate visibility section without overwriting scroll speed
        self.display_service.save_draft({
            "show_datetime": True,
            "show_temperature": False,
            "show_humidity": True
        })
        cfg2 = self.display_service.get_config()["config"]
        self.assertEqual(cfg2["scroll_speed"], 8)
        self.assertEqual(cfg2["font_size"], "large")
        self.assertFalse(cfg2["show_temperature"])
        self.assertTrue(cfg2["show_humidity"])

        # 3. Save separate headlines section without overwriting visibility or scroll
        self.display_service.save_draft({
            "main_title": "CAMPUS PLACEMENT DRIVE 2026",
            "secondary_message": "Report at Main Auditorium by 9:00 AM"
        })
        cfg3 = self.display_service.get_config()["config"]
        self.assertEqual(cfg3["main_title"], "CAMPUS PLACEMENT DRIVE 2026")
        self.assertEqual(cfg3["secondary_message"], "Report at Main Auditorium by 9:00 AM")
        self.assertEqual(cfg3["scroll_speed"], 8)
        self.assertFalse(cfg3["show_temperature"])

    def test_esp32_connection_and_sync(self):
        """Verifies ESP32 URL resolution, ping handling, and active sensor pull."""
        # Check URL resolution
        esp_url = self.sensor_service.get_esp32_url()
        self.assertIn("192.168.68.72", esp_url)

        # Test simulated ping success
        with patch("requests.get") as mock_get:
            mock_resp = MagicMock()
            mock_resp.status_code = 200
            mock_resp.json.return_value = {
                "temperature": 29.5,
                "humidity": 68.2,
                "device_id": "ESP32-RCE-01"
            }
            mock_get.return_value = mock_resp

            ping_res = self.sensor_service.ping_esp32()
            self.assertTrue(ping_res["connected"])
            self.assertIn("192.168.68.72", ping_res["url"])

            # Test active pull / sync
            sync_res = self.sensor_service.poll_esp32_sensor()
            self.assertTrue(sync_res["success"])
            self.assertEqual(sync_res["reading"]["temperature"], 29.5)
            self.assertEqual(sync_res["reading"]["humidity"], 68.2)
            self.assertEqual(sync_res["reading"]["source"], "physical_sensor")

        # Test unreachable ESP32 handling (graceful, no crash)
        with patch("requests.get", side_effect=Exception("Connection refused")):
            ping_fail = self.sensor_service.ping_esp32()
            self.assertFalse(ping_fail["connected"])
            self.assertIn("192.168.68.72", ping_fail["url"])

            sync_fail = self.sensor_service.poll_esp32_sensor()
            self.assertFalse(sync_fail["success"])


if __name__ == "__main__":
    unittest.main()
