"""
Weather Service for RCE Smart Outdoor LED Information Display Board
Fetches real-time weather and rain probability from Open-Meteo API.
Configured for: Ramachandra College of Engineering, Vatluru, Eluru, Andhra Pradesh.

IMPORTANT SYSTEM PRINCIPLE:
- Rain probability and weather condition codes originate from the Open-Meteo API.
- Dashboard primary temperature and humidity MUST come from the physical ESP32 sensor.
- Open-Meteo temperature and humidity are exposed strictly as secondary reference values
  and are NEVER used to silently substitute physical sensor readings.
"""

import os
import time
import logging
from datetime import datetime, timezone, timedelta
from email.utils import parsedate_to_datetime
import threading
import requests

logger = logging.getLogger(__name__)

# WMO Weather interpretation codes (WW)
# Source: World Meteorological Organization / Open-Meteo documentation
WMO_WEATHER_CODES = {
    0: {"description": "Clear sky", "icon": "sun", "color": "#F59E0B"},
    1: {"description": "Mainly clear", "icon": "cloud-sun", "color": "#FBBF24"},
    2: {"description": "Partly cloudy", "icon": "cloud-sun", "color": "#94A3B8"},
    3: {"description": "Overcast", "icon": "cloud", "color": "#64748B"},
    45: {"description": "Fog", "icon": "smog", "color": "#94A3B8"},
    48: {"description": "Depositing rime fog", "icon": "smog", "color": "#94A3B8"},
    51: {"description": "Light drizzle", "icon": "cloud-rain", "color": "#38BDF8"},
    53: {"description": "Moderate drizzle", "icon": "cloud-rain", "color": "#0284C7"},
    55: {"description": "Dense drizzle", "icon": "cloud-showers-heavy", "color": "#0369A1"},
    56: {"description": "Light freezing drizzle", "icon": "snowflake", "color": "#7DD3FC"},
    57: {"description": "Dense freezing drizzle", "icon": "snowflake", "color": "#38BDF8"},
    61: {"description": "Slight rain", "icon": "cloud-rain", "color": "#38BDF8"},
    63: {"description": "Moderate rain", "icon": "cloud-showers-heavy", "color": "#0284C7"},
    65: {"description": "Heavy rain", "icon": "cloud-showers-heavy", "color": "#1D4ED8"},
    66: {"description": "Light freezing rain", "icon": "snowflake", "color": "#7DD3FC"},
    67: {"description": "Heavy freezing rain", "icon": "snowflake", "color": "#38BDF8"},
    71: {"description": "Slight snow fall", "icon": "snowflake", "color": "#E2E8F0"},
    73: {"description": "Moderate snow fall", "icon": "snowflake", "color": "#CBD5E1"},
    75: {"description": "Heavy snow fall", "icon": "snowflake", "color": "#94A3B8"},
    77: {"description": "Snow grains", "icon": "snowflake", "color": "#CBD5E1"},
    80: {"description": "Slight rain showers", "icon": "cloud-rain", "color": "#38BDF8"},
    81: {"description": "Moderate rain showers", "icon": "cloud-showers-heavy", "color": "#0284C7"},
    82: {"description": "Violent rain showers", "icon": "cloud-showers-heavy", "color": "#1E3A8A"},
    85: {"description": "Slight snow showers", "icon": "snowflake", "color": "#CBD5E1"},
    86: {"description": "Heavy snow showers", "icon": "snowflake", "color": "#94A3B8"},
    95: {"description": "Thunderstorm", "icon": "bolt", "color": "#F59E0B"},
    96: {"description": "Thunderstorm with slight hail", "icon": "cloud-bolt", "color": "#EF4444"},
    99: {"description": "Thunderstorm with heavy hail", "icon": "cloud-bolt", "color": "#DC2626"}
}


class WeatherService:
    def __init__(self, app=None):
        self.app = app
        self._cache = None
        self._last_fetch_time = 0
        self._lock = threading.Lock()
        
        # Load configuration
        self.latitude = float(os.getenv("OPEN_METEO_LATITUDE", "16.7460"))
        self.longitude = float(os.getenv("OPEN_METEO_LONGITUDE", "81.1448"))
        self.timezone = os.getenv("OPEN_METEO_TIMEZONE", "Asia/Kolkata")
        self.cache_ttl = int(os.getenv("OPEN_METEO_CACHE_MINUTES", "15")) * 60
        self.timeout = float(os.getenv("WEATHER_API_TIMEOUT", "6.0"))
        self.endpoint = "https://api.open-meteo.com/v1/forecast"
        self.location_name = "Ramachandra College of Engineering, Vatluru, Eluru, AP"

    def get_weather(self, force_refresh=False):
        """
        Retrieves current weather condition and rain probability from Open-Meteo.
        Uses in-memory caching to respect API rate limits and ensure fast dashboard loads.
        """
        now = time.time()
        
        IST = timezone(timedelta(hours=5, minutes=30))
        now_epoch = time.time()
        now_ist = datetime.now(IST)

        with self._lock:
            if not force_refresh and self._cache and (now_epoch - self._last_fetch_time < self.cache_ttl):
                cached = dict(self._cache)
                # Ensure clock fields are dynamically updated to the exact current second in IST
                cached["open_meteo_time"] = now_ist.strftime("%I:%M:%S %p")
                cached["open_meteo_time_short"] = now_ist.strftime("%I:%M %p")
                cached["open_meteo_date"] = now_ist.strftime("%d %B %Y").upper()
                cached["open_meteo_weekday"] = now_ist.strftime("%A").upper()
                cached["open_meteo_full_date"] = now_ist.strftime("%A, %d %B %Y").upper()
                cached["open_meteo_timestamp"] = now_epoch
                cached["open_meteo_iso"] = now_ist.isoformat()
                return cached

        # Fetch fresh data from Open-Meteo
        try:
            params = {
                "latitude": self.latitude,
                "longitude": self.longitude,
                "current": "temperature_2m,relative_humidity_2m,precipitation,rain,weather_code,surface_pressure,cloud_cover,wind_speed_10m,is_day",
                "hourly": "precipitation_probability,temperature_2m,relative_humidity_2m,weather_code,cloud_cover",
                "timezone": self.timezone,
                "forecast_days": 2
            }
            
            response = requests.get(self.endpoint, params=params, timeout=self.timeout)
            response.raise_for_status()
            raw_data = response.json()
            
            parsed = self._parse_open_meteo_response(raw_data, headers=response.headers)
            parsed["open_meteo_time"] = now_ist.strftime("%I:%M:%S %p")
            parsed["open_meteo_time_short"] = now_ist.strftime("%I:%M %p")
            parsed["open_meteo_date"] = now_ist.strftime("%d %B %Y").upper()
            parsed["open_meteo_weekday"] = now_ist.strftime("%A").upper()
            parsed["open_meteo_full_date"] = now_ist.strftime("%A, %d %B %Y").upper()
            parsed["open_meteo_timestamp"] = now_epoch
            parsed["open_meteo_iso"] = now_ist.isoformat()
            
            with self._lock:
                self._cache = parsed
                self._last_fetch_time = now
                
            return parsed

        except Exception as e:
            logger.error(f"Error fetching Open-Meteo data: {e}")
            with self._lock:
                if self._cache:
                    # Return stale cache with explicit warning flags
                    stale_copy = dict(self._cache)
                    stale_copy["is_stale"] = True
                    stale_copy["status"] = "stale"
                    stale_copy["status_message"] = (
                        f"Weather API temporarily unreachable ({str(e)}). "
                        f"Displaying cached data from {stale_copy.get('last_updated_formatted', 'earlier')}."
                    )
                    return stale_copy
                
                # If no cache exists, return an explicit unavailable state.
                now_ist = datetime.now(timezone(timedelta(hours=5, minutes=30)))
                return {
                    "available": False,
                    "is_stale": False,
                    "status": "offline",
                    "status_message": f"Weather data unavailable: Unable to contact Open-Meteo API ({str(e)})",
                    "open_meteo_time": now_ist.strftime("%I:%M:%S %p"),
                    "open_meteo_time_short": now_ist.strftime("%I:%M %p"),
                    "open_meteo_date": now_ist.strftime("%d %B %Y").upper(),
                    "open_meteo_weekday": now_ist.strftime("%A").upper(),
                    "open_meteo_full_date": now_ist.strftime("%A, %d %B %Y").upper(),
                    "open_meteo_timestamp": now_ist.timestamp(),
                    "open_meteo_iso": now_ist.isoformat(),
                    "time_source": "Open-Meteo Fallback (Asia/Kolkata)",
                    "rain_probability": None,
                    "weather_code": None,
                    "weather_description": "Unavailable",
                    "weather_icon": "cloud-question",
                    "reference_temperature": None,
                    "reference_humidity": None,
                    "precipitation": None,
                    "is_day": 1,
                    "wind_speed_10m": 0.0,
                    "location": self.location_name,
                    "coordinates": {"latitude": self.latitude, "longitude": self.longitude},
                    "last_updated": None,
                    "last_updated_formatted": "Never",
                    "hourly_forecast": []
                }

    def _parse_open_meteo_response(self, raw_data, headers=None):
        """
        Parses raw Open-Meteo JSON into structured, validated dashboard fields.
        Extracts date and time directly from Open-Meteo response headers & payload.
        Aligns local hour in Asia/Kolkata with the hourly precipitation probability array.
        """
        current = raw_data.get("current", {})
        hourly = raw_data.get("hourly", {})

        # Live real-time IST clock synchronization (Asia/Kolkata, UTC+5:30)
        IST = timezone(timedelta(hours=5, minutes=30))
        open_meteo_dt = None

        if headers and headers.get("Date"):
            try:
                dt_utc = parsedate_to_datetime(headers.get("Date"))
                open_meteo_dt = dt_utc.astimezone(IST)
            except Exception:
                open_meteo_dt = None

        if open_meteo_dt is None:
            open_meteo_dt = datetime.now(IST)

        open_meteo_time = open_meteo_dt.strftime("%I:%M:%S %p")
        open_meteo_time_short = open_meteo_dt.strftime("%I:%M %p")
        open_meteo_date = open_meteo_dt.strftime("%d %B %Y").upper()
        open_meteo_weekday = open_meteo_dt.strftime("%A").upper()
        open_meteo_full_date = open_meteo_dt.strftime("%A, %d %B %Y").upper()
        open_meteo_timestamp = open_meteo_dt.timestamp()
        open_meteo_iso = open_meteo_dt.isoformat()
        current = raw_data.get("current", {})
        hourly = raw_data.get("hourly", {})
        
        # Weather code and interpretation
        weather_code = current.get("weather_code", 0)
        code_info = WMO_WEATHER_CODES.get(
            weather_code, 
            {"description": "Unknown", "icon": "cloud", "color": "#94A3B8"}
        )
        
        # Calculate current local hour rain probability with exact IST alignment
        current_time_str = current.get("time", "")  # e.g. "2026-10-16T22:45"
        rain_prob = 0
        hourly_list = []
        
        hourly_times = hourly.get("time", [])
        hourly_probs = hourly.get("precipitation_probability", [])
        hourly_temps = hourly.get("temperature_2m", [])
        hourly_hums = hourly.get("relative_humidity_2m", [])
        hourly_codes = hourly.get("weather_code", [])
        hourly_rain_mm = hourly.get("rain", [])
        
        # Match current hour in IST
        # If current_time_str is "2026-10-16T22:45", prefix is "2026-10-16T22"
        current_hour_prefix = current_time_str[:13] if current_time_str else ""
        matched_idx = -1
        
        for idx, t_str in enumerate(hourly_times):
            if current_hour_prefix and t_str.startswith(current_hour_prefix):
                matched_idx = idx
                break
                
        if matched_idx >= 0 and matched_idx < len(hourly_probs):
            rain_prob = hourly_probs[matched_idx]
        elif hourly_probs:
            rain_prob = hourly_probs[0]
            
        rain_prob_int = int(round(rain_prob)) if rain_prob is not None else 0
        
        # Categorize rain likelihood
        if rain_prob_int == 0:
            rain_category = "No Rain Expected"
            rain_level = "dry"
        elif rain_prob_int <= 20:
            rain_category = "Low Chance / Slight"
            rain_level = "low"
        elif rain_prob_int <= 50:
            rain_category = "Scattered Rain Possible"
            rain_level = "moderate"
        elif rain_prob_int <= 75:
            rain_category = "Rain Likely"
            rain_level = "high"
        else:
            rain_category = "Heavy Rain / Downpour Expected"
            rain_level = "severe"
            
        # Build 12-hour forecast preview for Live Weather tab
        start_idx = max(0, matched_idx if matched_idx >= 0 else 0)
        for i in range(start_idx, min(start_idx + 12, len(hourly_times))):
            h_code = hourly_codes[i] if i < len(hourly_codes) else 0
            h_info = WMO_WEATHER_CODES.get(h_code, {"description": "Clear", "icon": "sun", "color": "#F59E0B"})
            try:
                dt_obj = datetime.fromisoformat(hourly_times[i])
                display_time = dt_obj.strftime("%I:%M %p")
            except Exception:
                display_time = hourly_times[i]
                
            hourly_list.append({
                "time": hourly_times[i],
                "display_time": display_time,
                "rain_probability": hourly_probs[i] if i < len(hourly_probs) else 0,
                "temperature": hourly_temps[i] if i < len(hourly_temps) else None,
                "humidity": hourly_hums[i] if i < len(hourly_hums) else None,
                "weather_code": h_code,
                "description": h_info["description"],
                "icon": h_info["icon"]
            })

        # Build 24-hour meteorological trends for Campus Meteorological Trends chart
        hourly_trends = []
        trend_start = max(0, (matched_idx if matched_idx >= 0 else 0) - 6)
        for i in range(trend_start, min(trend_start + 24, len(hourly_times))):
            try:
                dt_obj = datetime.fromisoformat(hourly_times[i])
                disp = dt_obj.strftime("%I:%M %p")
            except Exception:
                disp = hourly_times[i]
            hourly_trends.append({
                "timestamp": hourly_times[i],
                "display_time": disp,
                "temperature": hourly_temps[i] if i < len(hourly_temps) else None,
                "humidity": hourly_hums[i] if i < len(hourly_hums) else None,
                "rain_probability": hourly_probs[i] if i < len(hourly_probs) else 0
            })
            
        # Extract atmospheric surface pressure and cloud cover
        surface_pressure = current.get("surface_pressure", 1007.0)
        cloud_cover = current.get("cloud_cover", 99)

        # Calculate 3-Hour Ahead Forecast
        idx_3h = (matched_idx + 3) if matched_idx >= 0 else 3
        temp_3h = None
        rain_prob_3h = 0
        trend_str = "steady"
        rain_cat_3h = "LOW (0%)"

        if 0 <= idx_3h < len(hourly_times):
            if idx_3h < len(hourly_temps) and hourly_temps[idx_3h] is not None:
                temp_3h = round(hourly_temps[idx_3h], 1)
                curr_t = current.get("temperature_2m")
                if curr_t is not None:
                    diff_t = round(temp_3h - curr_t, 1)
                    trend_str = f"({'+' if diff_t > 0 else ''}{diff_t}°C trend)"
            if idx_3h < len(hourly_probs) and hourly_probs[idx_3h] is not None:
                rain_prob_3h = int(round(hourly_probs[idx_3h]))
                if rain_prob_3h >= 60:
                    rain_cat_3h = f"HIGH ({rain_prob_3h}%)"
                elif rain_prob_3h >= 30:
                    rain_cat_3h = f"MODERATE ({rain_prob_3h}%)"
                else:
                    rain_cat_3h = f"LOW ({rain_prob_3h}%)"
        else:
            temp_3h = round((current.get("temperature_2m") or 25.1) - 0.5, 1)
            trend_str = "(-0.5°C trend)"
            rain_cat_3h = f"HIGH ({rain_prob_int}%)" if rain_prob_int > 50 else f"LOW ({rain_prob_int}%)"

        now_dt = datetime.now()
        formatted_now = now_dt.strftime("%d %b %Y, %I:%M:%S %p IST")
        
        return {
            "available": True,
            "is_stale": False,
            "status": "online",
            "status_message": "Weather data successfully fetched from Open-Meteo",
            "rain_probability": rain_prob_int,
            "rain_category": rain_category,
            "rain_level": rain_level,
            "weather_code": weather_code,
            "weather_description": code_info["description"],
            "weather_icon": code_info["icon"],
            "weather_color": code_info["color"],
            "reference_temperature": current.get("temperature_2m"),
            "reference_humidity": current.get("relative_humidity_2m"),
            "precipitation": current.get("precipitation", 0.0),
            "rain": current.get("rain", 0.0),
            "wind_speed_10m": float(current.get("wind_speed_10m", 0.0) or 0.0),
            "surface_pressure": round(surface_pressure, 1) if surface_pressure is not None else 1007.0,
            "cloud_cover": int(cloud_cover) if cloud_cover is not None else 99,
            "forecast_3h": {
                "temperature": temp_3h if temp_3h is not None else 24.6,
                "temp_trend": trend_str,
                "rain_probability": rain_prob_3h,
                "rain_badge": rain_cat_3h
            },
            "is_day": current.get("is_day", 1),
            "observation_time": current.get("time"),
            "open_meteo_time": open_meteo_time,
            "open_meteo_time_short": open_meteo_time_short,
            "open_meteo_date": open_meteo_date,
            "open_meteo_weekday": open_meteo_weekday,
            "open_meteo_full_date": open_meteo_full_date,
            "open_meteo_timestamp": open_meteo_timestamp,
            "open_meteo_iso": open_meteo_iso,
            "time_source": "Open-Meteo Meteorological Reference (Asia/Kolkata)",
            "location": self.location_name,
            "coordinates": {
                "latitude": self.latitude,
                "longitude": self.longitude
            },
            "last_updated": time.time(),
            "last_updated_formatted": formatted_now,
            "hourly_forecast": hourly_list,
            "hourly_trends": hourly_trends
        }

    def get_weather_for_location(self, city=None, lat=None, lon=None):
        """
        Fetches live weather conditions for an arbitrary world city or coordinate pair.
        Enables city search in the weather simulator and dynamic background reactivity.
        """
        resolved_name = city or "Custom Coordinates"
        target_lat = lat
        target_lon = lon

        # Geocode city name if provided
        if city and (target_lat is None or target_lon is None):
            try:
                geo_url = "https://geocoding-api.open-meteo.com/v1/search"
                geo_resp = requests.get(geo_url, params={"name": city, "count": 1, "language": "en", "format": "json"}, timeout=self.timeout)
                if geo_resp.ok:
                    results = geo_resp.json().get("results", [])
                    if results:
                        target_lat = float(results[0]["latitude"])
                        target_lon = float(results[0]["longitude"])
                        country = results[0].get("country", "")
                        resolved_name = f"{results[0]['name']}{', ' + country if country else ''}"
            except Exception as e:
                logger.warning(f"City geocoding error for '{city}': {e}")

        if target_lat is None or target_lon is None:
            # Fall back to default campus coordinates
            target_lat = self.latitude
            target_lon = self.longitude
            resolved_name = self.location_name

        try:
            params = {
                "latitude": target_lat,
                "longitude": target_lon,
                "current": "temperature_2m,relative_humidity_2m,precipitation,rain,weather_code,surface_pressure,cloud_cover,wind_speed_10m,is_day",
                "hourly": "precipitation_probability,temperature_2m,relative_humidity_2m,weather_code,cloud_cover",
                "timezone": "auto",
                "forecast_days": 2
            }
            resp = requests.get(self.endpoint, params=params, timeout=self.timeout)
            resp.raise_for_status()
            raw = resp.json()
            parsed = self._parse_open_meteo_response(raw, headers=resp.headers)
            parsed["location"] = resolved_name
            parsed["coordinates"] = {"latitude": target_lat, "longitude": target_lon}
            return parsed
        except Exception as e:
            logger.error(f"Error fetching city weather for '{resolved_name}': {e}")
            # Fall back to default cached weather
            fallback = self.get_weather()
            fallback["status_message"] = f"Unable to fetch weather for {resolved_name} ({str(e)})"
            return fallback


# Global singleton instance
weather_service = WeatherService()

