"""
End-to-End & Integration API Tests for RCE Smart Display Application
Ramachandra College of Engineering, Vatluru, Eluru
"""

import unittest
import json
import os
from app import app, SENSOR_API_KEY, ADMIN_USERNAME, ADMIN_PASSWORD


class TestAPI(unittest.TestCase):
    def setUp(self):
        app.config["TESTING"] = True
        app.config["WTF_CSRF_ENABLED"] = False
        self.client = app.test_client()

    def test_unauthenticated_dashboard_redirects_to_login(self):
        response = self.client.get("/")
        self.assertEqual(response.status_code, 302)
        self.assertIn("/login", response.headers["Location"])

    def test_login_page_renders(self):
        response = self.client.get("/login")
        self.assertEqual(response.status_code, 200)
        self.assertIn(b"RAMACHANDRA", response.data)
        self.assertIn(b"COLLEGE OF ENGINEERING", response.data)

    def test_screen_page_renders_publicly(self):
        # /screen should be accessible without authentication for kiosk display
        response = self.client.get("/screen")
        self.assertEqual(response.status_code, 200)
        self.assertIn(b"RAMACHANDRA", response.data)
        self.assertIn(b"TEMPERATURE", response.data)
        self.assertIn(b"HUMIDITY", response.data)
        self.assertIn(b"CHANCE OF RAIN", response.data)
        self.assertIn(b"WEATHER CONDITION", response.data)
        self.assertIn(b"CAMPUS ANNOUNCEMENTS", response.data)

    def test_login_failure(self):
        response = self.client.post("/login", data={
            "username": "admin",
            "password": "wrong_password"
        }, follow_redirects=True)
        self.assertEqual(response.status_code, 200)
        self.assertIn(b"Invalid administrator credentials", response.data)

    def test_login_success_and_access_dashboard(self):
        # Successful login
        response = self.client.post("/login", data={
            "username": ADMIN_USERNAME,
            "password": ADMIN_PASSWORD
        }, follow_redirects=True)
        self.assertEqual(response.status_code, 200)
        self.assertIn(b"Dashboard Overview", response.data)
        self.assertIn(b"RAMACHANDRA COLLEGE OF ENGINEERING", response.data)

    def test_login_with_flexible_admin_credentials(self):
        # Flexible login with lowercase 'admin' and default password 'rce@123'
        response = self.client.post("/login", data={
            "username": "admin",
            "password": "rce@123"
        }, follow_redirects=True)
        self.assertEqual(response.status_code, 200)
        self.assertIn(b"Dashboard Overview", response.data)

        # Logout
        logout_resp = self.client.get("/logout", follow_redirects=True)
        self.assertEqual(logout_resp.status_code, 200)
        self.assertIn(b"Username", logout_resp.data)
        self.assertIn(b"Password", logout_resp.data)

        # Flexible login with 'admin' and 'admin'
        admin_resp = self.client.post("/login", data={
            "username": "admin",
            "password": "admin"
        }, follow_redirects=True)
        self.assertEqual(admin_resp.status_code, 200)
        self.assertIn(b"Dashboard Overview", admin_resp.data)

        # Logout
        self.client.get("/logout", follow_redirects=True)

        # Mentor login with 'maneesha' and 'maneesha'
        mentor_resp = self.client.post("/login", data={
            "username": "maneesha",
            "password": "maneesha"
        }, follow_redirects=True)
        self.assertEqual(mentor_resp.status_code, 200)
        self.assertIn(b"Dashboard Overview", mentor_resp.data)

    def test_api_status_endpoint(self):
        response = self.client.get("/api/status")
        self.assertEqual(response.status_code, 200)
        data = response.get_json()
        self.assertEqual(data["status"], "healthy")
        self.assertIn("Ramachandra College of Engineering", data["college"]["name"])
        self.assertIn("esp32_sensor", data)
        self.assertIn("weather_api", data)
        self.assertIn("firebase", data)
        self.assertEqual(data["firebase"]["project_id"], "rce-smart-campus")

    def test_api_weather_endpoint(self):
        response = self.client.get("/api/weather")
        self.assertEqual(response.status_code, 200)
        data = response.get_json()
        self.assertIn("rain_probability", data)
        self.assertIn("weather_description", data)
        self.assertIn("open_meteo_time", data)
        self.assertIn("open_meteo_date", data)
        self.assertIn("open_meteo_full_date", data)
        self.assertIn("open_meteo_timestamp", data)

    def test_api_sensor_latest(self):
        response = self.client.get("/api/sensor-data/latest")
        self.assertEqual(response.status_code, 200)
        data = response.get_json()
        self.assertIn("is_online", data)
        self.assertIn("status_code", data)

    def test_sensor_ingestion_auth_failure(self):
        # Missing API Key
        response = self.client.post("/api/sensor-data", json={
            "temperature": 30.0,
            "humidity": 65.0,
            "device_id": "ESP32-RCE-01"
        })
        self.assertEqual(response.status_code, 403)
        data = response.get_json()
        self.assertIn("Forbidden", data["error"])

    def test_sensor_ingestion_invalid_payload(self):
        # Valid key, invalid data (out of range temperature)
        response = self.client.post(
            "/api/sensor-data",
            headers={"X-API-KEY": SENSOR_API_KEY},
            json={
                "temperature": 190.0,
                "humidity": 60.0,
                "device_id": "ESP32-RCE-01"
            }
        )
        self.assertEqual(response.status_code, 422)

    def test_sensor_ingestion_success(self):
        # Valid payload and authentication
        response = self.client.post(
            "/api/sensor-data",
            headers={"X-API-KEY": SENSOR_API_KEY},
            json={
                "temperature": 32.5,
                "humidity": 61.2,
                "device_id": "ESP32-RCE-01"
            }
        )
        self.assertEqual(response.status_code, 201)
        data = response.get_json()
        self.assertEqual(data["status"], "success")
        self.assertEqual(data["data"]["temperature"], 32.5)
        self.assertEqual(data["data"]["source"], "physical_sensor")

    def test_display_config_endpoints(self):
        # Public GET
        response = self.client.get("/api/display-config")
        self.assertEqual(response.status_code, 200)
        data = response.get_json()
        self.assertIn("config", data)
        self.assertIn("hardware_connected", data)

        # Login for POST operations
        with self.client.session_transaction() as sess:
            sess["logged_in"] = True
            sess["username"] = "admin"

        # Save draft
        post_res = self.client.post("/api/display-config", json={
            "main_title": "ADMISSIONS OPEN 2026",
            "show_datetime": True
        })
        self.assertEqual(post_res.status_code, 200)

        # Publish
        pub_res = self.client.post("/api/display-config/publish")
        self.assertEqual(pub_res.status_code, 200)
        pub_data = pub_res.get_json()
        self.assertTrue(pub_data["is_published"])

    def test_announcements_endpoints(self):
        # Login
        with self.client.session_transaction() as sess:
            sess["logged_in"] = True
            sess["username"] = "admin"

        # Create
        create_res = self.client.post("/api/announcements", json={
            "title": "Semester Exams Schedule",
            "content": "JNTUK end semester examinations commence next week",
            "priority": "high",
            "is_active": True
        })
        self.assertEqual(create_res.status_code, 201)
        ann_id = create_res.get_json()["announcement"]["id"]

        # GET
        get_res = self.client.get("/api/announcements")
        self.assertEqual(get_res.status_code, 200)
        self.assertGreater(get_res.get_json()["count"], 0)

        # Toggle
        toggle_res = self.client.post(f"/api/announcements/{ann_id}/toggle")
        self.assertEqual(toggle_res.status_code, 200)

        # Delete
        del_res = self.client.delete(f"/api/announcements/{ann_id}")
        self.assertEqual(del_res.status_code, 200)

    def test_export_endpoints(self):
        # Excel export
        excel_res = self.client.get("/api/export/excel")
        self.assertEqual(excel_res.status_code, 200)
        self.assertIn("spreadsheetml.sheet", excel_res.content_type)
        self.assertIn("RCE_Weather_Data.xlsx", excel_res.headers.get("Content-Disposition", ""))

        # CSV export
        csv_res = self.client.get("/api/export/csv")
        self.assertEqual(csv_res.status_code, 200)
        self.assertIn("text/csv", csv_res.content_type)
        self.assertIn("Timestamp_IST", csv_res.data.decode("utf-8-sig"))

    def test_logout(self):
        with self.client.session_transaction() as sess:
            sess["logged_in"] = True
        res = self.client.get("/logout", follow_redirects=True)
        self.assertEqual(res.status_code, 200)
        self.assertIn(b"Sign In to Dashboard", res.data)

    def test_esp32_api_endpoints(self):
        # 1. GET /api/esp32/status
        status_res = self.client.get("/api/esp32/status")
        self.assertEqual(status_res.status_code, 200)
        status_data = status_res.get_json()
        self.assertEqual(status_data["status"], "success")
        self.assertIn("192.168.68.72", status_data["esp32_url"])

        # 2. POST /api/esp32/ping (unreachable handled cleanly)
        ping_res = self.client.post("/api/esp32/ping", json={})
        self.assertEqual(ping_res.status_code, 200)
        ping_data = ping_res.get_json()
        self.assertIn("192.168.68.72", ping_data["url"])
        self.assertIn("connected", ping_data)

        # 3. POST /api/esp32/sync (requires login)
        with self.client.session_transaction() as sess:
            sess["logged_in"] = True
        sync_res = self.client.post("/api/esp32/sync", json={})
        self.assertIn(sync_res.status_code, [200, 503])

    def test_realtime_clock_api(self):
        """Verifies high-precision real-time IST clock synchronization endpoint."""
        res = self.client.get("/api/time")
        self.assertEqual(res.status_code, 200)
        data = res.get_json()
        self.assertIn("timestamp", data)
        self.assertIn("time", data)
        self.assertIn("date", data)
        self.assertIn("Asia/Kolkata", data["timezone"])
        self.assertIn("Vatluru, Eluru", data["location"])
        self.assertIn("time_source", data)
        self.assertIn("time_source_label", data)

    def test_clock_source_switching_with_esp32_hardware(self):
        """Verifies dynamic switching of time source between temporary fallback and ESP32 hardware."""
        # 1. Ingest physical sensor reading to simulate ESP32 connection
        ingest_res = self.client.post(
            "/api/sensor-data",
            headers={"X-API-KEY": SENSOR_API_KEY},
            json={
                "temperature": 28.5,
                "humidity": 62.0,
                "device_id": "ESP32-HARDWARE-TEST"
            }
        )
        self.assertEqual(ingest_res.status_code, 201)

        # 2. Check /api/time reflects ESP32 hardware source
        time_res = self.client.get("/api/time")
        self.assertEqual(time_res.status_code, 200)
        time_data = time_res.get_json()
        self.assertEqual(time_data["time_source"], "esp32_sensor")
        self.assertEqual(time_data["is_esp32_connected"], True)
        self.assertIn("ESP32 Sensor", time_data["time_source_label"])

        # 3. Check /api/display/current reflects ESP32 connection & time source
        disp_res = self.client.get("/api/display/current")
        self.assertEqual(disp_res.status_code, 200)
        disp_data = disp_res.get_json()
        self.assertEqual(disp_data["time_source"], "esp32_sensor")
        self.assertEqual(disp_data["physical_sensor_connected"], True)

    def test_sync_state_endpoint_multi_laptop(self):
        """Verifies /api/sync-state returns synchronized display and theme states across multiple clients."""
        # 1. Fetch initial sync state
        res = self.client.get("/api/sync-state")
        self.assertEqual(res.status_code, 200)
        data = res.get_json()
        self.assertEqual(data["status"], "success")
        self.assertIn("display", data)
        self.assertIn("theme", data)
        self.assertIn("timestamp", data)
        init_version = data["display"]["version"]

        # 2. Login and update display config on Device A
        self.client.post("/login", data={"username": "admin", "password": "rce@123"})
        save_res = self.client.post("/api/display-config", json={
            "main_title": "MULTI-LAPTOP SYNC TEST",
            "announcement_text": "Live across all laptops",
            "bg_color": "#123456"
        })
        self.assertEqual(save_res.status_code, 200)

        # 3. Verify /api/sync-state increments version and reflects new data for Device B
        sync_res = self.client.get("/api/sync-state")
        self.assertEqual(sync_res.status_code, 200)
        sync_data = sync_res.get_json()
        self.assertGreater(sync_data["display"]["version"], init_version)
        self.assertEqual(sync_data["display"]["config"]["main_title"], "MULTI-LAPTOP SYNC TEST")
        self.assertEqual(sync_data["display"]["config"]["bg_color"], "#123456")

        # 4. Update theme on Device A and verify Device B sync
        theme_res = self.client.post("/api/theme/reset", json={"preset_id": "bizlink_modern"})
        self.assertEqual(theme_res.status_code, 200)
        theme_sync = self.client.get("/api/sync-state").get_json()
        self.assertEqual(theme_sync["theme"]["preset_id"], "bizlink_modern")
        self.assertEqual(theme_sync["theme"]["theme"]["dash_bg"], "#F6F7EF")

        # Restore default theme so the database is kept clean
        self.client.post("/api/theme/reset", json={"preset_id": "rce_navy"})

    def test_firebase_config_endpoint(self):
        """Verifies /api/firebase-config provides public RTDB metadata for web clients."""
        res = self.client.get("/api/firebase-config")
        self.assertEqual(res.status_code, 200)
        data = res.get_json()
        self.assertIn("config", data)
        self.assertIn("paths", data)
        self.assertEqual(data["region"], "asia-southeast1")
        self.assertEqual(data["config"]["projectId"], "rce-smart-campus")
        self.assertIn("asia-southeast1.firebasedatabase.app", data["config"]["databaseURL"])
        self.assertEqual(data["paths"]["sensors"], "sensors/current")
        self.assertEqual(data["paths"]["display"], "display")

    def test_firebase_proxy_endpoints(self):
        """Verifies backend proxy routes for Firebase sensor/latest and readings."""
        from unittest.mock import patch, MagicMock

        # 1. Success case for /api/firebase/sensor/latest
        mock_resp_latest = MagicMock()
        mock_resp_latest.ok = True
        mock_resp_latest.status_code = 200
        mock_resp_latest.content = b'{"temp": 34.6, "humidity": 61.5, "rssi": -77, "ts": 1794557832}'

        with patch("requests.get", return_value=mock_resp_latest):
            res = self.client.get("/api/firebase/sensor/latest")
            self.assertEqual(res.status_code, 200)
            data = res.get_json()
            self.assertEqual(data["temp"], 34.6)
            self.assertEqual(data["humidity"], 61.5)
            self.assertEqual(data["ts"], 1794557832)

        # 2. Success case for /api/firebase/readings
        mock_resp_readings = MagicMock()
        mock_resp_readings.ok = True
        mock_resp_readings.status_code = 200
        mock_resp_readings.content = b'{"-P6Ir": {"temp": 32.2, "humidity": 49.4, "rssi": -71, "ts": 1794555889}}'

        with patch("requests.get", return_value=mock_resp_readings):
            res = self.client.get("/api/firebase/readings?limitToLast=10")
            self.assertEqual(res.status_code, 200)
            data = res.get_json()
            self.assertIn("-P6Ir", data)

        # 3. Upstream connection failure returns 502
        with patch("requests.get", side_effect=Exception("Connection timed out")):
            res = self.client.get("/api/firebase/sensor/latest")
            self.assertEqual(res.status_code, 502)
            data = res.get_json()
            self.assertIn("error", data)


if __name__ == "__main__":
    unittest.main()

