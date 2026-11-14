/**
 * ==============================================================================
 * Firebase Realtime Database Client Service
 * RCE Smart Outdoor LED Information Display Board
 * Ramachandra College of Engineering, Vatluru, Eluru, Andhra Pradesh, India
 * ==============================================================================
 * 
 * Hardware Architecture:
 *   ESP32 (DHT22 + DS3231)  ──>  Firebase (/sensors/current)  ──>  Dashboard (Live Listeners)
 *   Dashboard (Admin Panel) ──>  Firebase (/display)          ──>  ESP32 (LED Signage Board)
 * 
 * Database Schema:
 *   /sensors/current: { temperature, humidity, date, time, updatedAt }
 *   /display:         { announcement, backgroundColor, textColor, displayEnabled }
 */

(function (window) {
  'use strict';

  // Constants & Thresholds
  const SENSOR_OUTDATED_THRESHOLD_MS = 5 * 60 * 1000; // 5 minutes (300 seconds)
  const SENSOR_PATH = 'sensors/current';
  const DISPLAY_PATH = 'display';

  class RCEFirebaseService {
    constructor() {
      this.app = null;
      this.db = null;
      this.auth = null;
      this.isInitialized = false;
      this.isConnected = false;
      this.connectionState = 'unconfigured'; // 'unconfigured' | 'connecting' | 'connected' | 'disconnected' | 'error'
      this.lastSensorData = null;
      this.lastDisplayData = null;
      this.config = null;
      this.errorMessage = null;

      // Event listener callbacks
      this._sensorCallbacks = new Set();
      this._connectionCallbacks = new Set();
      this._displayCallbacks = new Set();
      this._themeCallbacks = new Set();
      this._errorCallbacks = new Set();
      this.lastThemeData = null;

      // Freshness evaluation interval
      this._freshnessInterval = null;
    }

    /**
     * Initializes the Firebase client using configuration from /api/firebase-config
     * or fallback environment defaults.
     */
    async init() {
      try {
        this._setConnectionState('connecting');

        // 1. Fetch public configuration from backend
        let firebaseConfig = null;
        try {
          const res = await fetch('/api/firebase-config');
          if (res.ok) {
            const data = await res.json();
            if (data && data.config) {
              firebaseConfig = data.config;
            }
          }
        } catch (fetchErr) {
          console.debug('[Firebase] Could not fetch /api/firebase-config, checking window defaults', fetchErr);
        }

        // Check window fallback if backend config not provided
        if (!firebaseConfig || !firebaseConfig.databaseURL) {
          firebaseConfig = window.__FIREBASE_CONFIG__ || {
            databaseURL: 'https://rce-smart-campus-default-rtdb.asia-southeast1.firebasedatabase.app',
            projectId: 'rce-smart-campus'
          };
        }

        this.config = firebaseConfig;

        // Verify Firebase SDK presence
        if (typeof window.firebase === 'undefined') {
          throw new Error('Firebase JavaScript SDK is not loaded. Please ensure CDN scripts are included.');
        }

        // Initialize Firebase App if not already initialized
        if (!window.firebase.apps || window.firebase.apps.length === 0) {
          this.app = window.firebase.initializeApp(this.config);
        } else {
          this.app = window.firebase.app();
        }

        // Initialize Realtime Database
        this.db = window.firebase.database();
        if (window.firebase.auth) {
          this.auth = window.firebase.auth();
        }

        this.isInitialized = true;
        this.errorMessage = null;
        console.info('[Firebase] RCE Realtime Database successfully initialized for:', this.config.databaseURL);

        // 2. Attach listeners
        this._attachConnectionListener();
        this._attachSensorListener();
        this._attachDisplayListener();
        this._attachThemeListener();
        this._startFreshnessMonitor();

        return true;
      } catch (err) {
        this.errorMessage = err.message || 'Firebase initialization failed';
        this._setConnectionState('error', this.errorMessage);
        console.warn('[Firebase] Initialization notice:', this.errorMessage);
        this._notifyError(this.errorMessage);
        return false;
      }
    }

    /**
     * Listens to Firebase Realtime Database internal connection health (.info/connected)
     */
    _attachConnectionListener() {
      if (!this.db) return;
      try {
        const connectedRef = this.db.ref('.info/connected');
        connectedRef.on('value', (snap) => {
          const connected = snap.val() === true;
          this.isConnected = connected;
          this._setConnectionState(connected ? 'connected' : 'disconnected');
        });
      } catch (e) {
        console.warn('[Firebase] Connection listener failed:', e);
      }
    }

    /**
     * Listens continuously to live sensor readings uploaded by ESP32 at /sensors/current
     */
    _attachSensorListener() {
      if (!this.db) return;
      try {
        const sensorRef = this.db.ref(SENSOR_PATH);
        sensorRef.on('value', (snapshot) => {
          const val = snapshot.val();
          this._processSensorReading(val);
        }, (err) => {
          console.warn('[Firebase] Sensor read error / permission denied:', err);
          this._notifyError(err.message || 'Permission denied reading /sensors/current');
        });
      } catch (e) {
        console.warn('[Firebase] Failed to attach sensor listener:', e);
      }
    }

    /**
     * Listens continuously to /display settings
     */
    _attachDisplayListener() {
      if (!this.db) return;
      try {
        const displayRef = this.db.ref(DISPLAY_PATH);
        displayRef.on('value', (snapshot) => {
          const val = snapshot.val();
          if (val) {
            this.lastDisplayData = val;
            this._notifyDisplay(val);
          }
        }, (err) => {
          console.debug('[Firebase] Display listener notice:', err);
        });
      } catch (e) {
        console.warn('[Firebase] Failed to attach display listener:', e);
      }
    }

    /**
     * Listens continuously to /theme for cross-device theme synchronization
     */
    _attachThemeListener() {
      if (!this.db) return;
      try {
        const themeRef = this.db.ref('theme');
        themeRef.on('value', (snapshot) => {
          const val = snapshot.val();
          if (val) {
            this.lastThemeData = val;
            this._notifyTheme(val);
          }
        }, (err) => {
          console.debug('[Firebase] Theme listener notice:', err);
        });
      } catch (e) {
        console.warn('[Firebase] Failed to attach theme listener:', e);
      }
    }

    _notifyTheme(val) {
      this._themeCallbacks.forEach(cb => {
        try {
          cb(val);
        } catch (e) {
          console.error('[Firebase] Error in theme callback:', e);
        }
      });
    }

    /**
     * Parses and normalizes incoming sensor data, validating DHT22 and DS3231 fields.
     */
    _processSensorReading(raw) {
      if (!raw || typeof raw !== 'object') {
        this.lastSensorData = null;
        this._notifySensor(null);
        return;
      }

      const now = Date.now();
      let updatedAt = Number(raw.updatedAt);
      if (!updatedAt || isNaN(updatedAt)) {
        updatedAt = now;
      }

      const ageMs = Math.max(0, now - updatedAt);
      const isOutdated = (ageMs > SENSOR_OUTDATED_THRESHOLD_MS);

      // Validate numeric ranges from DHT22 (-40°C to 85°C, 0% to 100% RH)
      let temp = parseFloat(raw.temperature);
      let hum = parseFloat(raw.humidity);

      const isValidTemp = !isNaN(temp) && temp >= -40.0 && temp <= 85.0;
      const isValidHum = !isNaN(hum) && hum >= 0.0 && hum <= 100.0;

      const normalized = {
        temperature: isValidTemp ? Number(temp.toFixed(1)) : null,
        humidity: isValidHum ? Number(hum.toFixed(1)) : null,
        date: raw.date ? String(raw.date).trim() : null,
        time: raw.time ? String(raw.time).trim() : null,
        updatedAt: updatedAt,
        ageMs: ageMs,
        ageSeconds: Math.round(ageMs / 1000),
        isOutdated: isOutdated,
        raw: raw,
        source: 'firebase_esp32_sensor'
      };

      this.lastSensorData = normalized;
      this._notifySensor(normalized);
    }

    /**
     * Periodically monitors data age so the outdated warning triggers
     * even if no new packet arrives.
     */
    _startFreshnessMonitor() {
      if (this._freshnessInterval) clearInterval(this._freshnessInterval);
      this._freshnessInterval = setInterval(() => {
        if (this.lastSensorData) {
          const ageMs = Date.now() - this.lastSensorData.updatedAt;
          const wasOutdated = this.lastSensorData.isOutdated;
          const isNowOutdated = (ageMs > SENSOR_OUTDATED_THRESHOLD_MS);

          this.lastSensorData.ageMs = ageMs;
          this.lastSensorData.ageSeconds = Math.round(ageMs / 1000);
          this.lastSensorData.isOutdated = isNowOutdated;

          if (wasOutdated !== isNowOutdated) {
            this._notifySensor(this.lastSensorData);
          }
        }
      }, 10000); // Check every 10 seconds
    }

    /**
     * Updates display configuration in Firebase under /display path.
     * ESP32 polls or listens to this path to update physical LED board.
     * @param {Object} displayConfig
     */
    async saveDisplaySettings(displayConfig) {
      if (!this.db) {
        throw new Error('Firebase Database is not initialized');
      }

      const payload = {
        // Text & Messages (Both camelCase and snake_case for universal compatibility)
        announcement: String(displayConfig.announcement || displayConfig.announcement_text || displayConfig.main_title || '').trim(),
        announcement_text: String(displayConfig.announcement || displayConfig.announcement_text || displayConfig.main_title || '').trim(),
        heading: String(displayConfig.heading || '').trim(),
        mainTitle: String(displayConfig.mainTitle || displayConfig.main_title || '').trim(),
        main_title: String(displayConfig.mainTitle || displayConfig.main_title || '').trim(),
        secondaryMessage: String(displayConfig.secondaryMessage || displayConfig.secondary_message || '').trim(),
        secondary_message: String(displayConfig.secondaryMessage || displayConfig.secondary_message || '').trim(),
        collegeName: String(displayConfig.collegeName || displayConfig.college_name || '').trim(),
        college_name: String(displayConfig.collegeName || displayConfig.college_name || '').trim(),
        
        // Colors & Appearance
        backgroundColor: String(displayConfig.backgroundColor || displayConfig.bg_color || '#F5F6F8').trim(),
        bg_color: String(displayConfig.backgroundColor || displayConfig.bg_color || '#F5F6F8').trim(),
        textColor: String(displayConfig.textColor || displayConfig.text_color || '#1E242B').trim(),
        text_color: String(displayConfig.textColor || displayConfig.text_color || '#1E242B').trim(),
        accentColor: String(displayConfig.accentColor || displayConfig.accent_color || '#D9531E').trim(),
        accent_color: String(displayConfig.accentColor || displayConfig.accent_color || '#D9531E').trim(),
        displayEnabled: displayConfig.displayEnabled !== undefined ? Boolean(displayConfig.displayEnabled) : (displayConfig.display_enabled !== undefined ? Boolean(displayConfig.display_enabled) : true),
        display_enabled: displayConfig.displayEnabled !== undefined ? Boolean(displayConfig.displayEnabled) : (displayConfig.display_enabled !== undefined ? Boolean(displayConfig.display_enabled) : true),
        scrollSpeed: parseInt(displayConfig.scrollSpeed || displayConfig.scroll_speed, 10) || 5,
        scroll_speed: parseInt(displayConfig.scrollSpeed || displayConfig.scroll_speed, 10) || 5,
        fontSize: String(displayConfig.fontSize || displayConfig.font_size || 'medium'),
        font_size: String(displayConfig.fontSize || displayConfig.font_size || 'medium'),
        textAlignment: String(displayConfig.textAlignment || displayConfig.text_alignment || 'center'),
        text_alignment: String(displayConfig.textAlignment || displayConfig.text_alignment || 'center'),
        
        // Toggles
        showDateTime: displayConfig.showDateTime !== undefined ? Boolean(displayConfig.showDateTime) : (displayConfig.show_datetime !== undefined ? Boolean(displayConfig.show_datetime) : true),
        show_datetime: displayConfig.showDateTime !== undefined ? Boolean(displayConfig.showDateTime) : (displayConfig.show_datetime !== undefined ? Boolean(displayConfig.show_datetime) : true),
        showTemp: displayConfig.showTemp !== undefined ? Boolean(displayConfig.showTemp) : (displayConfig.show_temperature !== undefined ? Boolean(displayConfig.show_temperature) : true),
        show_temperature: displayConfig.showTemp !== undefined ? Boolean(displayConfig.showTemp) : (displayConfig.show_temperature !== undefined ? Boolean(displayConfig.show_temperature) : true),
        showHum: displayConfig.showHum !== undefined ? Boolean(displayConfig.showHum) : (displayConfig.show_humidity !== undefined ? Boolean(displayConfig.show_humidity) : true),
        show_humidity: displayConfig.showHum !== undefined ? Boolean(displayConfig.showHum) : (displayConfig.show_humidity !== undefined ? Boolean(displayConfig.show_humidity) : true),
        showRain: displayConfig.showRain !== undefined ? Boolean(displayConfig.showRain) : (displayConfig.show_rain_prob !== undefined ? Boolean(displayConfig.show_rain_prob) : true),
        show_rain_prob: displayConfig.showRain !== undefined ? Boolean(displayConfig.showRain) : (displayConfig.show_rain_prob !== undefined ? Boolean(displayConfig.show_rain_prob) : true),
        showWeatherIcon: displayConfig.showWeatherIcon !== undefined ? Boolean(displayConfig.showWeatherIcon) : (displayConfig.show_weather_icon !== undefined ? Boolean(displayConfig.show_weather_icon) : true),
        show_weather_icon: displayConfig.showWeatherIcon !== undefined ? Boolean(displayConfig.showWeatherIcon) : (displayConfig.show_weather_icon !== undefined ? Boolean(displayConfig.show_weather_icon) : true),
        showAnnouncement: displayConfig.showAnnouncement !== undefined ? Boolean(displayConfig.showAnnouncement) : (displayConfig.show_announcement !== undefined ? Boolean(displayConfig.show_announcement) : true),
        show_announcement: displayConfig.showAnnouncement !== undefined ? Boolean(displayConfig.showAnnouncement) : (displayConfig.show_announcement !== undefined ? Boolean(displayConfig.show_announcement) : true),
        
        // College Title & Branding Box Colors
        collegeTitleColor: displayConfig.collegeTitleColor || displayConfig.college_title_color || '#DF5E06',
        college_title_color: displayConfig.collegeTitleColor || displayConfig.college_title_color || '#DF5E06',
        collegeSubBg: displayConfig.collegeSubBg || displayConfig.college_sub_bg || '#155BB5',
        college_sub_bg: displayConfig.collegeSubBg || displayConfig.college_sub_bg || '#155BB5',
        collegeSubColor: displayConfig.collegeSubColor || displayConfig.college_sub_color || '#FFFFFF',
        college_sub_color: displayConfig.collegeSubColor || displayConfig.college_sub_color || '#FFFFFF',
        collegeAutoColor: displayConfig.collegeAutoColor || displayConfig.college_auto_color || '#C62828',
        college_auto_color: displayConfig.collegeAutoColor || displayConfig.college_auto_color || '#C62828',
        collegeBoxBorder: displayConfig.collegeBoxBorder || displayConfig.college_box_border || '#D0D7DE',
        college_box_border: displayConfig.collegeBoxBorder || displayConfig.college_box_border || '#D0D7DE',
        collegeBoxBg: displayConfig.collegeBoxBg || displayConfig.college_box_bg || '#FFFFFF',
        college_box_bg: displayConfig.collegeBoxBg || displayConfig.college_box_bg || '#FFFFFF',
        
        // Sync Meta
        senderId: displayConfig.senderId || window.__RCE_CLIENT_ID__,
        version: Date.now(),
        updatedAt: Date.now()
      };

      await this.db.ref(DISPLAY_PATH).update(payload);
      this.lastDisplayData = payload;
      console.info('[Firebase] Display configuration synchronized to /display:', payload);
      return payload;
    }

    /**
     * Synchronizes dashboard active theme preset across devices
     */
    async saveThemeSettings(themeConfig) {
      if (!this.db) return;
      try {
        const payload = {
          presetId: themeConfig.preset_id || themeConfig.presetId || 'rce_navy',
          senderId: themeConfig.senderId || window.__RCE_CLIENT_ID__,
          updatedAt: Date.now()
        };
        await this.db.ref('theme').set(payload);
        this.lastThemeData = payload;
        console.info('[Firebase] Theme synchronized across devices to /theme:', payload);
      } catch (e) {
        console.debug('[Firebase] Theme sync notice:', e);
      }
    }

    /**
     * Event subscriptions
     */
    onSensorData(cb) {
      if (typeof cb === 'function') {
        this._sensorCallbacks.add(cb);
        if (this.lastSensorData !== null) {
          cb(this.lastSensorData);
        }
      }
    }

    onConnectionStateChange(cb) {
      if (typeof cb === 'function') {
        this._connectionCallbacks.add(cb);
        cb({
          connected: this.isConnected,
          state: this.connectionState,
          databaseUrl: this.config?.databaseURL || '',
          error: this.errorMessage
        });
      }
    }

    onDisplayData(cb) {
      if (typeof cb === 'function') {
        this._displayCallbacks.add(cb);
        if (this.lastDisplayData !== null) {
          cb(this.lastDisplayData);
        }
      }
    }

    onThemeData(cb) {
      if (typeof cb === 'function') {
        this._themeCallbacks.add(cb);
        if (this.lastThemeData !== null) {
          cb(this.lastThemeData);
        }
      }
    }

    onError(cb) {
      if (typeof cb === 'function') {
        this._errorCallbacks.add(cb);
      }
    }

    _setConnectionState(state, errMsg = null) {
      this.connectionState = state;
      if (errMsg) this.errorMessage = errMsg;
      const info = {
        connected: this.isConnected,
        state: state,
        databaseUrl: this.config?.databaseURL || '',
        error: this.errorMessage
      };
      this._connectionCallbacks.forEach((cb) => {
        try { cb(info); } catch (e) { console.error(e); }
      });
    }

    _notifySensor(data) {
      this._sensorCallbacks.forEach((cb) => {
        try { cb(data); } catch (e) { console.error(e); }
      });
    }

    _notifyDisplay(data) {
      this._displayCallbacks.forEach((cb) => {
        try { cb(data); } catch (e) { console.error(e); }
      });
    }

    _notifyError(msg) {
      this._errorCallbacks.forEach((cb) => {
        try { cb(msg); } catch (e) { console.error(e); }
      });
    }
  }

  // Export singleton instance on window object
  window.RCEFirebaseService = new RCEFirebaseService();

})(window);

