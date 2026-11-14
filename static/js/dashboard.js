/**
 * RCE Smart Outdoor LED Information Display Board — Master Dashboard Controller
 * Ramachandra College of Engineering, Vatluru, Eluru, Andhra Pradesh, India
 */

// Unique identifier for this client session to differentiate local vs remote laptop edits
window.__RCE_CLIENT_ID__ = window.__RCE_CLIENT_ID__ || ('client_' + Math.random().toString(36).substring(2, 9) + '_' + Date.now());
window.__PAGE_LOAD_TIMESTAMP__ = Date.now();

// Global Application State
const AppState = {
  currentSection: 'overview',
  pollInterval: null,
  trendChart: null,
  lastWeather: null,
  lastSensor: null,
  displayConfig: null,
  isDisplayFormDirty: false,
  activeAnnouncements: [],
  chartRange: '24h',
  firebaseLiveConnected: false,
  firebasePollInterval: null,
  firebaseChartInterval: null,
  lastFirebaseSensor: null,
  lastFirebaseHistory: null
};

// Firebase Realtime Database Endpoints & Fallback Backend Proxies
const FIREBASE_RTDB_CONFIG = {
  baseURL: 'https://rce-smart-campus-default-rtdb.asia-southeast1.firebasedatabase.app',
  latestURL: 'https://rce-smart-campus-default-rtdb.asia-southeast1.firebasedatabase.app/sensor/latest.json',
  historyURL: 'https://rce-smart-campus-default-rtdb.asia-southeast1.firebasedatabase.app/readings.json?orderBy="$key"&limitToLast=30',
  proxyLatestURL: '/api/firebase/sensor/latest',
  proxyHistoryURL: '/api/firebase/readings?limitToLast=30'
};

// Document Ready Initialization
document.addEventListener('DOMContentLoaded', () => {
  initLiveClock();
  initNavigation();
  initMobileDrawer();
  initTelemetryPolling();
  initTrendChartControls();
  initDisplayManagement();
  initAnnouncements();
  initSensorHistory();
  initReports();
  initAppearance();
  initDeviceSettings();
  initFirebaseIntegration();
  initMultiLaptopSync();
  initFirebaseLiveTelemetry();
});

/* ==========================================================================
   1. REAL-TIME HIGH-PRECISION IST CLOCK (ASIA/KOLKATA, UTC+5:30)
   ========================================================================== */
let serverTimeSkewMs = 0;
let hasNetworkTimeSync = false;
let liveIstFullDateStr = null;

function getLiveIstDate() {
  return new Date(Date.now() + serverTimeSkewMs);
}

function initLiveClock() {
  function updateTime() {
    const now = getLiveIstDate();

    // High-precision Indian Standard Time formatting (Asia/Kolkata, UTC+5:30)
    const timeStr = now.toLocaleTimeString('en-US', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true
    });

    const weekday = now.toLocaleDateString('en-US', { timeZone: 'Asia/Kolkata', weekday: 'long' }).toUpperCase();
    const day = now.toLocaleDateString('en-US', { timeZone: 'Asia/Kolkata', day: '2-digit' });
    const month = now.toLocaleDateString('en-US', { timeZone: 'Asia/Kolkata', month: 'long' }).toUpperCase();
    const year = now.toLocaleDateString('en-US', { timeZone: 'Asia/Kolkata', year: 'numeric' });
    const fullDateStr = `${weekday}, ${day} ${month} ${year}`;

    // Update Header Clock
    const elTime = document.getElementById('istLiveTime');
    const elDate = document.getElementById('istLiveDate');
    if (elTime) elTime.textContent = timeStr;
    if (elDate) elDate.textContent = fullDateStr;

    // Update Mini LED Screen Clock & Date
    const miniClock = document.getElementById('miniLedClock');
    if (miniClock) miniClock.textContent = timeStr;

    const miniDate = document.getElementById('miniLedDate');
    if (miniDate) miniDate.textContent = fullDateStr;

    // Update Full LED Preview Clock & Date
    const fullClock = document.getElementById('ledPreviewClock');
    if (fullClock) fullClock.textContent = timeStr;

    const fullDate = document.getElementById('ledPreviewDate');
    if (fullDate) fullDate.textContent = fullDateStr;

    // Update Section 2 Station Coordinates Synchronized Clock
    const geoClock = document.getElementById('geoOpenMeteoTime');
    if (geoClock) {
      geoClock.textContent = `${timeStr} (IST / UTC+05:30)`;
    }
  }

  updateTime();
  setInterval(updateTime, 1000);

  syncServerTime();
  setInterval(syncServerTime, 60000);
}

async function syncServerTime() {
  try {
    const t0 = Date.now();
    const res = await fetch('/api/time');
    if (!res.ok) return;
    const t1 = Date.now();
    const data = await res.json();
    const roundTrip = t1 - t0;
    const serverTimestampMs = (data.timestamp * 1000) + (roundTrip / 2);
    serverTimeSkewMs = serverTimestampMs - t1;
    hasNetworkTimeSync = true;

    // Dynamically update Clock Source Badge in Dashboard Header
    const clockBadge = document.getElementById('istClockSourceBadge');
    if (clockBadge) {
      if (data.is_esp32_connected || data.time_source === 'esp32_sensor') {
        clockBadge.textContent = 'ESP32 SENSOR IST';
        clockBadge.title = 'Time & Date Synchronized directly with ESP32 Hardware Sensor';
        clockBadge.style.background = 'rgba(16, 185, 129, 0.2)';
        clockBadge.style.color = '#10B981';
        clockBadge.style.borderColor = '#10B981';
      } else {
        clockBadge.textContent = 'OPEN-METEO IST (TEMP)';
        clockBadge.title = 'Awaiting ESP32 connection. Temporarily using Open-Meteo Meteorological Reference Source (IST)';
        clockBadge.style.background = '';
        clockBadge.style.color = '';
        clockBadge.style.borderColor = '';
      }
    }
  } catch (e) {
    // Falls back seamlessly to browser local IST clock
  }
}

/* ==========================================================================
   2. NAVIGATION & MOBILE DRAWER
   ========================================================================== */
function initNavigation() {
  const navLinks = document.querySelectorAll('.nav-link[data-section]');
  navLinks.forEach(link => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      const section = link.getAttribute('data-section');
      switchSection(section);
      closeMobileDrawer();
    });
  });

  // Handle URL Hash navigation
  if (window.location.hash) {
    const hash = window.location.hash.replace('#', '');
    if (document.getElementById(`section-${hash}`)) {
      switchSection(hash);
    }
  }

  // Global Refresh Button
  const btnRefresh = document.getElementById('btnGlobalRefresh');
  if (btnRefresh) {
    btnRefresh.addEventListener('click', () => {
      const icon = document.getElementById('globalRefreshIcon');
      if (icon) icon.classList.add('fa-spin');
      fetchAllData().finally(() => {
        setTimeout(() => { if (icon) icon.classList.remove('fa-spin'); }, 500);
        showToast('Telemetry and weather refreshed', 'success');
      });
    });
  }

  // Dismiss System Alert
  const btnDismissAlert = document.getElementById('btnDismissAlert');
  if (btnDismissAlert) {
    btnDismissAlert.addEventListener('click', () => {
      const banner = document.getElementById('systemAlertBanner');
      if (banner) banner.style.display = 'none';
    });
  }
}

function switchSection(sectionId) {
  AppState.currentSection = sectionId;
  window.location.hash = sectionId;

  // Update active links
  document.querySelectorAll('.nav-link').forEach(link => {
    link.classList.toggle('active', link.getAttribute('data-section') === sectionId);
  });

  // Update active sections
  document.querySelectorAll('.content-section').forEach(sec => {
    sec.classList.remove('active');
  });

  const target = document.getElementById(`section-${sectionId}`);
  if (target) {
    target.classList.add('active');
    // Lazy render charts or tables when switched
    if (sectionId === 'overview') {
      loadTrendChart();
    } else if (sectionId === 'history') {
      loadHistoryTable();
    } else if (sectionId === 'announcements') {
      loadAnnouncementsTable();
    }
  }
}

function initMobileDrawer() {
  const toggleBtn = document.getElementById('mobileToggleBtn');
  const closeBtn = document.getElementById('sidebarCloseBtn');
  const overlay = document.getElementById('sidebarOverlay');
  const sidebar = document.getElementById('appSidebar');

  if (toggleBtn && sidebar && overlay) {
    toggleBtn.addEventListener('click', () => {
      sidebar.classList.add('mobile-open');
      overlay.classList.add('active');
    });
  }

  if (closeBtn && sidebar && overlay) {
    closeBtn.addEventListener('click', closeMobileDrawer);
  }

  if (overlay) {
    overlay.addEventListener('click', closeMobileDrawer);
  }
}

function closeMobileDrawer() {
  const sidebar = document.getElementById('appSidebar');
  const overlay = document.getElementById('sidebarOverlay');
  if (sidebar) sidebar.classList.remove('mobile-open');
  if (overlay) overlay.classList.remove('active');
}

/* ==========================================================================
   3. TELEMETRY POLLING & LIVE UPDATES
   ========================================================================== */
function initTelemetryPolling() {
  fetchAllData();
  // Poll every 10 seconds for real-time updates
  AppState.pollInterval = setInterval(fetchAllData, 10000);
}

async function fetchAllData() {
  try {
    await Promise.all([
      fetchStatus(),
      fetchSensorData(),
      fetchWeather()
    ]);
  } catch (err) {
    console.warn('Error polling system telemetry:', err);
  }
}

async function fetchStatus() {
  const res = await fetch('/api/status');
  if (!res.ok) return;
  const data = await res.json();

  // ESP32 Hardware Status indicator
  const sidebarDot = document.getElementById('sidebarHwDot');
  const sidebarState = document.getElementById('sidebarHwState');
  const badgeEsp32 = document.getElementById('statusBadgeEsp32');
  const statusOperatingMode = document.getElementById('statusOperatingMode');
  const statusDeviceId = document.getElementById('statusDeviceId');
  const statusLedCtrl = document.getElementById('statusBadgeLedController');

  if (sidebarDot && sidebarState) {
    sidebarDot.className = 'hw-status-indicator ' + (data.esp32_sensor.is_online ? 'online' : 'offline');
    sidebarState.textContent = data.esp32_sensor.status_label;
  }

  if (badgeEsp32) {
    badgeEsp32.className = 'item-badge ' + (data.esp32_sensor.is_online ? (data.esp32_sensor.is_simulated ? 'simulated' : 'online') : 'offline');
    badgeEsp32.textContent = data.esp32_sensor.status_label;
  }

  if (statusOperatingMode) {
    statusOperatingMode.className = 'item-badge ' + (data.esp32_sensor.is_simulated ? 'simulated' : 'online');
    statusOperatingMode.textContent = data.esp32_sensor.is_simulated ? 'Simulated Demo' : 'Physical Sensor';
  }

  if (statusDeviceId) statusDeviceId.textContent = data.esp32_sensor.device_id || 'None';

  if (statusLedCtrl) {
    statusLedCtrl.className = 'item-badge ' + (data.led_display.hardware_connected ? 'online' : 'offline');
    statusLedCtrl.textContent = data.led_display.hardware_connected ? 'Synchronized' : 'Not Connected';
  }

  // Update ESP32 Target URL and Connection Badge
  const espUrl = data.esp32_sensor?.esp32_url || data.led_display?.esp32_url || 'http://192.168.68.72';
  const statusEsp32Url = document.getElementById('statusEsp32Url');
  if (statusEsp32Url) statusEsp32Url.textContent = espUrl;
  const displayEsp32Url = document.getElementById('displayEsp32Url');
  if (displayEsp32Url) displayEsp32Url.textContent = espUrl;

  const badgeConn = document.getElementById('badgeEsp32Connection');
  if (badgeConn) {
    const isConn = data.led_display.hardware_connected || (data.esp32_sensor.is_online && !data.esp32_sensor.is_simulated);
    badgeConn.className = 'item-badge ' + (isConn ? 'online' : 'offline');
    badgeConn.textContent = isConn ? 'ONLINE & CONNECTED' : 'OFFLINE (STANDBY)';
  }

  // Update Mini Preview Hardware Notice
  const miniNotice = document.getElementById('miniLedHwNotice');
  if (miniNotice) {
    miniNotice.innerHTML = `<i class="fa-solid fa-cloud-check text-success"></i> ${data.led_display?.status_notice || 'Synchronized via Firebase Realtime Database'}`;
  }

  // System Alert Banner: Do not show demo mode or offline ESP32 warning since data is streamed from Firebase RTDB
  const banner = document.getElementById('systemAlertBanner');
  if (banner && !banner.classList.contains('firebase-unreachable-banner')) {
    banner.style.display = 'none';
  }
}

async function fetchSensorData() {
  if (AppState.firebaseLiveConnected) {
    // Live Firebase Realtime Database is actively streaming hardware sensor telemetry;
    // prevent local SQLite polling from overwriting live DHT22 readings.
    return;
  }
  const res = await fetch('/api/sensor-data/latest');
  if (!res.ok) return;
  const data = await res.json();
  AppState.lastSensor = data;

  const reading = data.reading || {};
  const isOnline = data.is_online;
  const isSim = data.is_simulated;

  // Temperature Elements
  const elValTemp = document.getElementById('valTemperature');
  const tagTempSource = document.getElementById('tempSourceTag');
  const elTempUpdate = document.getElementById('tempUpdateTime');

  if (elValTemp) {
    elValTemp.textContent = (reading.temperature !== undefined && reading.temperature !== null) ? reading.temperature.toFixed(1) : '--.-';
  }

  if (tagTempSource) {
    tagTempSource.className = 'source-tag ' + (isOnline ? (isSim ? 'simulated' : '') : 'offline');
    tagTempSource.textContent = isOnline ? (isSim ? 'SIMULATED DEMO' : 'PHYSICAL SENSOR') : 'SENSOR OFFLINE';
  }

  if (elTempUpdate && reading.timestamp) {
    elTempUpdate.textContent = reading.timestamp.split(' ')[1] || reading.timestamp;
  }

  // Humidity Elements
  const elValHum = document.getElementById('valHumidity');
  const tagHumSource = document.getElementById('humSourceTag');
  if (elValHum) {
    elValHum.textContent = (reading.humidity !== undefined && reading.humidity !== null) ? reading.humidity.toFixed(1) : '--.-';
  }
  if (tagHumSource) {
    tagHumSource.className = 'source-tag ' + (isOnline ? (isSim ? 'simulated' : '') : 'offline');
    tagHumSource.textContent = isOnline ? (isSim ? 'SIMULATED DEMO' : 'PHYSICAL SENSOR') : 'SENSOR OFFLINE';
  }

  // Mini LED Preview gauges
  const miniTemp = document.getElementById('miniLedTemp');
  const miniHum = document.getElementById('miniLedHum');
  if (miniTemp) miniTemp.textContent = `${(reading.temperature || 0).toFixed(1)}°C`;
  if (miniHum) miniHum.textContent = `${(reading.humidity || 0).toFixed(1)}%`;

  // Full LED Preview gauges
  const fullTemp = document.getElementById('ledValTemp');
  const fullHum = document.getElementById('ledValHum');
  if (fullTemp) fullTemp.textContent = `${(reading.temperature || 0).toFixed(1)}°C`;
  if (fullHum) fullHum.textContent = `${(reading.humidity || 0).toFixed(1)}%`;

  // Comparison Table values
  const compPhysTemp = document.getElementById('compPhysTemp');
  const compPhysHum = document.getElementById('compPhysHum');
  if (compPhysTemp) compPhysTemp.textContent = `${(reading.temperature || 0).toFixed(1)} °C`;
  if (compPhysHum) compPhysHum.textContent = `${(reading.humidity || 0).toFixed(1)} %`;

  // Update DATA & HARDWARE -> ESP32 Hardware Status Card
  const espBadge = document.getElementById('esp32HistoryConnBadge');
  const espState = document.getElementById('esp32HistoryConnState');
  const espDevId = document.getElementById('esp32HistoryDevId');
  const espLiveTemp = document.getElementById('esp32HistoryLiveTemp');
  const espLiveHum = document.getElementById('esp32HistoryLiveHum');
  const espLastHeard = document.getElementById('esp32HistoryLastHeard');
  const espTimeSource = document.getElementById('esp32HistoryTimeSource');
  const espTimeNote = document.getElementById('esp32HistoryTimeNote');

  const isPhysicalOnline = (isOnline && !isSim);
  if (espBadge) {
    if (isPhysicalOnline) {
      espBadge.style.background = 'rgba(16, 185, 129, 0.15)';
      espBadge.style.color = '#10B981';
      espBadge.style.borderColor = '#10B981';
      espBadge.innerHTML = '<i class="fa-solid fa-circle-check"></i> Physical Online';
    } else if (isSim) {
      espBadge.style.background = 'rgba(245, 158, 11, 0.15)';
      espBadge.style.color = '#F59E0B';
      espBadge.style.borderColor = '#F59E0B';
      espBadge.innerHTML = '<i class="fa-solid fa-microchip"></i> Simulated (Demo)';
    } else {
      espBadge.style.background = 'rgba(239, 68, 68, 0.15)';
      espBadge.style.color = '#EF4444';
      espBadge.style.borderColor = '#EF4444';
      espBadge.innerHTML = '<i class="fa-solid fa-circle-xmark"></i> Sensor Offline';
    }
  }

  if (espState) {
    if (isPhysicalOnline) {
      espState.style.color = '#10B981';
      espState.innerHTML = '<i class="fa-solid fa-circle-check"></i> Connected (Physical)';
    } else if (isSim) {
      espState.style.color = '#F59E0B';
      espState.innerHTML = '<i class="fa-solid fa-microchip"></i> Simulated Demo Mode';
    } else {
      espState.style.color = '#EF4444';
      espState.innerHTML = '<i class="fa-solid fa-circle-xmark"></i> Disconnected / Offline';
    }
  }

  if (espDevId) {
    espDevId.textContent = `Device: ${data.device_id || reading.device_id || 'ESP32-RCE-01'}`;
  }

  if (espLiveTemp) {
    espLiveTemp.textContent = (reading.temperature !== undefined && reading.temperature !== null) ? `${reading.temperature.toFixed(1)}°C` : '--.-°C';
  }

  if (espLiveHum) {
    espLiveHum.textContent = (reading.humidity !== undefined && reading.humidity !== null) ? `${reading.humidity.toFixed(1)}%` : '--.-%';
  }

  if (espLastHeard) {
    if (isPhysicalOnline) {
      const secs = data.last_seen_seconds || 0;
      espLastHeard.textContent = secs <= 5 ? 'Last telemetry: Just now' : `Last telemetry: ${secs}s ago`;
    } else if (isSim) {
      espLastHeard.textContent = 'Simulated feed active (testing)';
    } else {
      espLastHeard.textContent = 'Awaiting incoming sensor payload';
    }
  }

  if (espTimeSource) {
    if (isPhysicalOnline) {
      espTimeSource.textContent = 'ESP32 Sensor Hardware';
      espTimeSource.style.color = '#10B981';
    } else {
      espTimeSource.textContent = 'Open-Meteo Source (Temporary)';
      espTimeSource.style.color = '#DF5E06';
    }
  }

  if (espTimeNote) {
    if (isPhysicalOnline) {
      espTimeNote.textContent = 'Hardware RTC / Live Telemetry Ingestion';
    } else {
      espTimeNote.textContent = 'Temporary Fallback (Awaiting ESP32 hardware)';
    }
  }
}

async function fetchWeather() {
  const res = await fetch('/api/weather');
  if (!res.ok) return;
  const data = await res.json();
  AppState.lastWeather = data;

  const geoOpenMeteoDate = document.getElementById('geoOpenMeteoDate');
  if (geoOpenMeteoDate && data.open_meteo_full_date) {
    geoOpenMeteoDate.textContent = data.open_meteo_full_date;
  }

  // Rain Probability & Badge
  const elRainProb = document.getElementById('valRainProb');
  const badgeRain = document.getElementById('rainProbBadge');
  const elRainUpdate = document.getElementById('rainUpdateTime');
  const prob = (data.rain_probability !== null && data.rain_probability !== undefined) ? data.rain_probability : '--';

  if (elRainProb) elRainProb.textContent = prob;
  if (badgeRain) badgeRain.textContent = `${prob}%`;
  if (elRainUpdate) elRainUpdate.textContent = 'Live Radar • Vatluru, Eluru';

  // Weather Condition Elements
  const elDesc = document.getElementById('valWeatherDesc');
  const elCode = document.getElementById('valWeatherCode');
  const iconEl = document.getElementById('weatherIconElement');
  const precipText = document.getElementById('precipAmountText');

  if (elDesc) elDesc.textContent = data.weather_description || 'Clear';
  if (elCode) elCode.textContent = `WMO Code ${data.weather_code !== null ? data.weather_code : '--'}`;
  if (iconEl && data.weather_icon) {
    iconEl.className = `fa-solid fa-${data.weather_icon}`;
  }
  if (precipText) {
    precipText.innerHTML = `<i class="fa-solid fa-cloud-rain"></i> Rain: ${(data.rain || 0.0).toFixed(1)} mm | Precip: ${(data.precipitation || 0.0).toFixed(1)} mm`;
  }

  // Reference Telemetry Subtexts
  const refTemp = document.getElementById('tempRefSubtext');
  const refHum = document.getElementById('humRefSubtext');
  if (refTemp) refTemp.textContent = `Open-Meteo Ref: ${(data.reference_temperature !== null) ? data.reference_temperature + '°C' : '--'}`;
  if (refHum) refHum.textContent = `Open-Meteo Ref: ${(data.reference_humidity !== null) ? data.reference_humidity + '%' : '--'}`;

  // Mini LED Preview
  const miniRain = document.getElementById('miniLedRain');
  const miniWeatherIcon = document.getElementById('miniLedWeatherIcon');
  const miniWeatherDesc = document.getElementById('miniLedWeatherDesc');
  if (miniRain) miniRain.textContent = `${prob}%`;
  if (miniWeatherIcon && data.weather_icon) miniWeatherIcon.className = `fa-solid fa-${data.weather_icon}`;
  if (miniWeatherDesc && data.weather_description) miniWeatherDesc.textContent = data.weather_description.toUpperCase();

  // Full LED Preview
  const fullRain = document.getElementById('ledValRain');
  const fullWeatherIcon = document.getElementById('ledValWeatherIcon');
  const fullWeatherDesc = document.getElementById('ledValWeatherDesc');
  if (fullRain) fullRain.textContent = `${prob}%`;
  if (fullWeatherIcon && data.weather_icon) fullWeatherIcon.className = `fa-solid fa-${data.weather_icon}`;
  if (fullWeatherDesc && data.weather_description) {
    const desc = data.weather_description.toUpperCase();
    const words = desc.split(' ');
    if (words.length >= 2) {
      fullWeatherDesc.innerHTML = `${words[0]}<br>${words.slice(1).join(' ')}`;
    } else {
      fullWeatherDesc.textContent = desc;
    }
  }

  // 3-Hour AI Forecast update for both previews
  if (data.forecast_3h) {
    const f3 = data.forecast_3h;
    const fTempStr = `${(f3.temperature !== undefined && f3.temperature !== null) ? Number(f3.temperature).toFixed(1) : '24.6'}°C`;
    const fRainStr = f3.rain_badge || `HIGH (${f3.rain_probability || 72}%)`;

    const fullFTemp = document.getElementById('ledPreviewForecastTemp');
    const fullFRain = document.getElementById('ledPreviewForecastRain');
    if (fullFTemp) fullFTemp.textContent = fTempStr;
    if (fullFRain) fullFRain.textContent = fRainStr;

    const miniFTemp = document.getElementById('miniLedForecastTemp');
    const miniFRain = document.getElementById('miniLedForecastRain');
    if (miniFTemp) miniFTemp.textContent = fTempStr;
    if (miniFRain) miniFRain.textContent = fRainStr;
  }

  // Telemetry details in full preview
  if (data.cloud_cover !== undefined) {
    const elCloud = document.getElementById('ledPreviewCloud');
    if (elCloud) elCloud.textContent = `${data.cloud_cover}%`;
  }
  if (data.surface_pressure !== undefined) {
    const elBaro = document.getElementById('ledPreviewBarometer');
    if (elBaro) elBaro.textContent = Math.round(data.surface_pressure);
  }
  if (data.precipitation !== undefined || data.rain !== undefined) {
    const rainVol = (data.precipitation || data.rain || 0.0).toFixed(1);
    const elRainVol = document.getElementById('ledPreviewRainVol');
    if (elRainVol) elRainVol.textContent = rainVol;
  }

  // Section 2 Dedicated KPI Metric Cards
  const elBaroDetail = document.getElementById('valBarometerDetail');
  if (elBaroDetail) elBaroDetail.textContent = Math.round(data.surface_pressure || 1007);

  const elCloudDetail = document.getElementById('valCloudCoverDetail');
  const elCloudStatus = document.getElementById('valCloudCoverStatus');
  const cCover = data.cloud_cover !== undefined ? data.cloud_cover : 99;
  if (elCloudDetail) elCloudDetail.textContent = cCover;
  if (elCloudStatus) {
    elCloudStatus.innerHTML = `<i class="fa-solid fa-cloud"></i> ${cCover > 80 ? 'Overcast Sky' : (cCover > 40 ? 'Partly Cloudy' : 'Clear Sky')}`;
  }

  const elPrecipDetail = document.getElementById('valPrecipRateDetail');
  const elPrecipIntensity = document.getElementById('valPrecipIntensity');
  const precipVal = Number(data.precipitation || data.rain || 0.0);
  if (elPrecipDetail) elPrecipDetail.textContent = precipVal.toFixed(1);
  if (elPrecipIntensity) {
    elPrecipIntensity.innerHTML = precipVal > 2.5
      ? '<i class="fa-solid fa-cloud-showers-heavy text-danger"></i> Moderate / Heavy Rain'
      : (precipVal > 0.1
        ? '<i class="fa-solid fa-cloud-rain text-warning"></i> Light Drizzle'
        : '<i class="fa-solid fa-droplet text-success"></i> Normal / Dry Conditions');
  }

  const elAiTemp = document.getElementById('valAiForecastTemp');
  const elAiRainRisk = document.getElementById('valAiForecastRainRisk');
  if (data.forecast_3h) {
    if (elAiTemp) elAiTemp.textContent = Number(data.forecast_3h.temperature || 24.6).toFixed(1);
    if (elAiRainRisk) {
      const rRisk = data.forecast_3h.rain_badge || 'MODERATE';
      const rProb = data.forecast_3h.rain_probability || 72;
      elAiRainRisk.innerHTML = `<i class="fa-solid fa-cloud-showers-water"></i> Rain Risk: <strong>${rRisk}</strong>`;
    }
  }

  // Update Comparison Table & Variance
  updateWeatherComparison(data);

  // Update 12-Hour Hourly Forecast Grid
  renderHourlyForecast(data.hourly_forecast || []);

  // Update Coordinates Station Info
  const geoLastSync = document.getElementById('geoLastSync');
  if (geoLastSync) geoLastSync.textContent = data.last_updated_formatted || 'Recently';
}

function updateWeatherComparison(weather) {
  const compApiTemp = document.getElementById('compApiTemp');
  const compApiHum = document.getElementById('compApiHum');
  const compApiRain = document.getElementById('compApiRain');
  const compApiCond = document.getElementById('compApiCondition');
  const tempVar = document.getElementById('compTempVariance');
  const humVar = document.getElementById('compHumVariance');

  if (compApiTemp) compApiTemp.textContent = `${weather.reference_temperature || '--'} °C`;
  if (compApiHum) compApiHum.textContent = `${weather.reference_humidity || '--'} %`;
  if (compApiRain) compApiRain.textContent = `${weather.rain_probability || 0} %`;
  if (compApiCond) compApiCond.textContent = `${weather.weather_description} (WMO ${weather.weather_code})`;

  if (AppState.lastSensor && AppState.lastSensor.reading) {
    const sTemp = AppState.lastSensor.reading.temperature;
    const sHum = AppState.lastSensor.reading.humidity;
    if (sTemp && weather.reference_temperature !== null) {
      const diffT = (sTemp - weather.reference_temperature).toFixed(1);
      if (tempVar) tempVar.textContent = `Difference: ${diffT > 0 ? '+' : ''}${diffT} °C (Microclimate / rooftop sensor factor)`;
    }
    if (sHum && weather.reference_humidity !== null) {
      const diffH = (sHum - weather.reference_humidity).toFixed(1);
      if (humVar) humVar.textContent = `Difference: ${diffH > 0 ? '+' : ''}${diffH} %`;
    }
  }
}

function renderHourlyForecast(hourly) {
  const container = document.getElementById('forecastHourlyGrid');
  if (!container) return;

  if (!hourly || hourly.length === 0) {
    container.innerHTML = '<div class="text-muted py-3">No forecast entries available.</div>';
    return;
  }

  container.innerHTML = hourly.map(item => {
    const prob = Number(item.rain_probability || 0);
    let rainColor = '#10B981'; // Green for low probability
    if (prob >= 60) {
      rainColor = '#0EA5E9'; // Cyan/blue for high
    } else if (prob >= 30) {
      rainColor = '#F59E0B'; // Amber for moderate
    }

    const tempStr = (item.temperature !== null && !isNaN(item.temperature)) ? Number(item.temperature).toFixed(1) + '°C' : '--';

    return `
      <div class="hourly-card">
        <span class="hourly-time">${escapeHtml(item.display_time || '')}</span>
        <i class="fa-solid fa-${item.icon || 'cloud'} hourly-icon" style="color: ${rainColor};"></i>
        <span class="hourly-temp">${tempStr}</span>
        <span class="hourly-rain-prob" style="color: ${rainColor};"><i class="fa-solid fa-droplet"></i> ${prob}% Rain</span>
        <div class="rain-progress-bar" title="${prob}% Precipitation Probability">
          <div class="rain-progress-fill" style="width: ${Math.min(100, Math.max(0, prob))}%; background: ${rainColor};"></div>
        </div>
      </div>
    `;
  }).join('');
}

/* ==========================================================================
   4. HISTORICAL TREND CHARTS (CHART.JS)
   ========================================================================== */
let currentTrendRange = '24h';

function initTrendChartControls() {
  const buttons = document.querySelectorAll('.chart-controls button[data-range]');
  buttons.forEach(btn => {
    btn.addEventListener('click', () => {
      buttons.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentTrendRange = btn.getAttribute('data-range') || '24h';
      loadTrendChart(currentTrendRange);
    });
  });
}

async function loadTrendChart(range = currentTrendRange) {
  const ctx = document.getElementById('weatherTrendsChart');
  if (!ctx) return;

  try {
    let rawReadings = null;
    let fetchError = null;

    // Requirement 3: Fill chart with history from /readings.json?orderBy="$key"&limitToLast=30
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4500);
      const res = await fetch(FIREBASE_RTDB_CONFIG.historyURL, {
        signal: controller.signal,
        cache: 'no-store'
      });
      clearTimeout(timeoutId);
      if (res.ok) {
        rawReadings = await res.json();
      } else {
        throw new Error(`HTTP ${res.status}`);
      }
    } catch (directErr) {
      try {
        const res = await fetch(FIREBASE_RTDB_CONFIG.proxyHistoryURL, { cache: 'no-store' });
        if (res.ok) {
          rawReadings = await res.json();
        } else {
          throw new Error(`Proxy HTTP ${res.status}`);
        }
      } catch (proxyErr) {
        fetchError = directErr.message || proxyErr.message;
      }
    }

    let records = [];
    if (rawReadings && typeof rawReadings === 'object') {
      if (Array.isArray(rawReadings)) {
        records = rawReadings.filter(Boolean);
      } else {
        records = Object.entries(rawReadings).map(([key, val]) => ({
          key: key,
          ...val
        }));
      }

      // Chronological sort: oldest to newest by ts
      records.sort((a, b) => {
        const tsA = Number(a.ts || a.timestamp || 0);
        const tsB = Number(b.ts || b.timestamp || 0);
        return tsA - tsB;
      });

      // Keep last 30 readings
      records = records.slice(-30);
    }

    let labels = [];
    let temps = [];
    let hums = [];

    if (records.length > 0) {
      labels = records.map(r => {
        const tsSec = Number(r.ts || r.timestamp || 0);
        const d = new Date(tsSec > 1e11 ? tsSec : tsSec * 1000);
        return isNaN(d.getTime()) ? '--:--' : d.toLocaleTimeString('en-US', {
          hour: '2-digit',
          minute: '2-digit',
          hour12: true
        });
      });

      temps = records.map(r => {
        const v = typeof r.temp === 'number' ? r.temp : parseFloat(r.temp || r.temperature || 0);
        return isNaN(v) ? 0 : Number(v.toFixed(1));
      });

      hums = records.map(r => {
        const v = typeof r.humidity === 'number' ? r.humidity : parseFloat(r.humidity || 0);
        return isNaN(v) ? 0 : Number(v.toFixed(1));
      });
    } else {
      // Fallback to local SQLite history or Open-Meteo hourly trends if Firebase history not yet populated
      const res = await fetch(`/api/sensor-data/history?limit=100`);
      let readings = [];
      if (res.ok) {
        const data = await res.json();
        readings = (data.readings || []).slice().reverse(); // Oldest to newest
      }

      const now = Date.now();
      const rangeHours = { '6h': 6, '12h': 12, '24h': 24, 'all': 999999 };
      const maxAgeMs = (rangeHours[range] || 24) * 3600 * 1000;

      const filtered = readings.filter(r => {
        const t = new Date(r.timestamp).getTime();
        return !isNaN(t) && (now - t) <= maxAgeMs;
      });

      if (filtered.length >= 4) {
        labels = filtered.map(r => {
          const d = new Date(r.timestamp);
          return isNaN(d.getTime()) ? r.timestamp : d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
        });
        temps = filtered.map(r => Number(r.temperature || 0).toFixed(1));
        hums = filtered.map(r => Math.round(r.humidity || 0));
      } else {
        let weatherData = AppState.lastWeather;
        if (!weatherData || !weatherData.hourly_trends) {
          const wRes = await fetch('/api/weather');
          if (wRes.ok) weatherData = await wRes.json();
        }

        const hourlyTrends = (weatherData && (weatherData.hourly_trends || weatherData.hourly_forecast)) || [];
        const count = range === '6h' ? 6 : (range === '12h' ? 12 : 24);
        const points = hourlyTrends.slice(0, count);

        if (points.length > 0) {
          labels = points.map(p => p.display_time || p.time || '--');
          temps = points.map(p => (p.temperature !== null && p.temperature !== undefined) ? Number(p.temperature).toFixed(1) : '28.5');
          hums = points.map(p => (p.humidity !== null && p.humidity !== undefined) ? Math.round(p.humidity) : (p.rain_probability || 65));
        } else {
          labels = ['08:00 AM', '10:00 AM', '12:00 PM', '02:00 PM', '04:00 PM', '06:00 PM'];
          temps = [27.2, 29.8, 32.1, 31.4, 29.5, 28.0];
          hums = [78, 68, 62, 65, 71, 76];
        }
      }
    }

    if (AppState.trendChart) {
      AppState.trendChart.data.labels = labels;
      AppState.trendChart.data.datasets[0].data = temps;
      AppState.trendChart.data.datasets[1].data = hums;
      AppState.trendChart.update();
      return;
    }

    AppState.trendChart = new Chart(ctx, {
      type: 'line',
      data: {
        labels: labels,
        datasets: [
          {
            label: 'Temperature (°C)',
            data: temps,
            borderColor: '#F59E0B',
            backgroundColor: 'rgba(245, 158, 11, 0.1)',
            borderWidth: 2.5,
            tension: 0.35,
            fill: true,
            yAxisID: 'y'
          },
          {
            label: 'Relative Humidity (%)',
            data: hums,
            borderColor: '#38BDF8',
            backgroundColor: 'rgba(56, 189, 248, 0.08)',
            borderWidth: 2.5,
            tension: 0.35,
            fill: true,
            yAxisID: 'y1'
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: {
            position: 'top',
            labels: { color: '#CBD5E1', font: { family: 'Inter', size: 12 } }
          },
          tooltip: {
            backgroundColor: '#07101E',
            borderColor: '#1E293B',
            borderWidth: 1,
            titleColor: '#F8FAFC',
            bodyColor: '#CBD5E1',
            callbacks: {
              label: function(context) {
                const label = context.dataset.label || '';
                const val = context.parsed.y;
                return label.includes('Temperature') ? `${label}: ${val} °C` : `${label}: ${val} %`;
              }
            }
          }
        },
        scales: {
          x: {
            grid: { color: 'rgba(255, 255, 255, 0.05)' },
            ticks: { color: '#94A3B8', font: { family: 'JetBrains Mono', size: 11 } }
          },
          y: {
            type: 'linear',
            display: true,
            position: 'left',
            title: { display: true, text: 'Temperature (°C)', color: '#F59E0B' },
            grid: { color: 'rgba(255, 255, 255, 0.05)' },
            ticks: { color: '#F59E0B', font: { family: 'JetBrains Mono' } }
          },
          y1: {
            type: 'linear',
            display: true,
            position: 'right',
            title: { display: true, text: 'Humidity (%)', color: '#38BDF8' },
            grid: { drawOnChartArea: false },
            ticks: { color: '#38BDF8', font: { family: 'JetBrains Mono' } }
          }
        }
      }
    });
  } catch (err) {
    console.warn('Error loading trend chart:', err);
  }
}

/* ==========================================================================
   5. LED SCREEN MANAGEMENT & LIVE PREVIEW (WITH LOCALSTORAGE PERSISTENCE)
   ========================================================================== */
const STORAGE_KEYS = {
  DISPLAY_CONFIG: 'rce_display_config_saved_v2',
  ACTIVE_THEME: 'rce_active_theme_saved_v2'
};

function saveDisplayToStorage(data) {
  try {
    if (!data) return;
    localStorage.setItem(STORAGE_KEYS.DISPLAY_CONFIG, JSON.stringify(data));
  } catch (e) {
    console.debug('Display storage save error:', e);
  }
}

function loadDisplayFromStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.DISPLAY_CONFIG);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function applyRemoteDisplaySync(disp) {
  if (!disp) return;

  const activeEl = document.activeElement;
  const activeId = activeEl ? activeEl.id : null;

  // 1. Text & Color Inputs
  const fieldMap = [
    { id: 'cfgCollegeName', val: disp.collegeName || disp.college_name },
    { id: 'cfgHeading', val: disp.heading },
    { id: 'cfgMainTitle', val: disp.mainTitle || disp.main_title },
    { id: 'cfgSecondaryMessage', val: disp.secondaryMessage || disp.secondary_message },
    { id: 'cfgAnnouncementText', val: disp.announcement || disp.announcement_text },
    { id: 'cfgBgColor', val: disp.backgroundColor || disp.bg_color },
    { id: 'cfgTextColor', val: disp.textColor || disp.text_color },
    { id: 'cfgAccentColor', val: disp.accentColor || disp.accent_color },
    { id: 'cfgScrollSpeed', val: disp.scrollSpeed || disp.scroll_speed },
    { id: 'cfgFontSize', val: disp.fontSize || disp.font_size },
    { id: 'cfgTextAlignment', val: disp.textAlignment || disp.text_alignment },
    { id: 'cfgCollegeTitleColor', val: disp.collegeTitleColor || disp.college_title_color },
    { id: 'cfgCollegeSubBg', val: disp.collegeSubBg || disp.college_sub_bg },
    { id: 'cfgCollegeSubColor', val: disp.collegeSubColor || disp.college_sub_color },
    { id: 'cfgCollegeAutoColor', val: disp.collegeAutoColor || disp.college_auto_color },
    { id: 'cfgCollegeBoxBorder', val: disp.collegeBoxBorder || disp.college_box_border },
    { id: 'cfgCollegeBoxBg', val: disp.collegeBoxBg || disp.college_box_bg }
  ];

  fieldMap.forEach(item => {
    if (item.val !== undefined && item.val !== null && item.id !== activeId) {
      setVal(item.id, item.val);
      const hexSpan = document.getElementById('hex' + item.id.replace('cfg', ''));
      if (hexSpan && String(item.val).startsWith('#')) {
        hexSpan.textContent = String(item.val).toUpperCase();
      }
    }
  });

  // 2. Checkbox toggles
  const checkMap = [
    { id: 'cfgShowDateTime', val: disp.showDateTime ?? disp.show_datetime },
    { id: 'cfgShowTemp', val: disp.showTemp ?? disp.show_temperature },
    { id: 'cfgShowHum', val: disp.showHum ?? disp.show_humidity },
    { id: 'cfgShowRain', val: disp.showRain ?? disp.show_rain_prob },
    { id: 'cfgShowWeatherIcon', val: disp.showWeatherIcon ?? disp.show_weather_icon },
    { id: 'cfgShowAnnouncement', val: disp.showAnnouncement ?? disp.show_announcement },
    { id: 'cfgDisplayEnabled', val: disp.displayEnabled ?? disp.display_enabled ?? true }
  ];

  checkMap.forEach(item => {
    if (item.val !== undefined && item.val !== null && item.id !== activeId) {
      setCheck(item.id, Boolean(item.val));
    }
  });

  // Permanently sync locally to AppState and localStorage so page reloads keep this state
  const syncedState = collectDisplayFormData();
  AppState.displayConfig = syncedState;
  saveDisplayToStorage(syncedState);

  // 3. Immediately refresh Live Outdoor LED Display Preview on this screen
  updateLiveDisplayPreview();

  // 4. Update status indicator pill
  const statePill = document.getElementById('displayStatePill');
  if (statePill) {
    statePill.className = 'status-pill online';
    statePill.innerHTML = '<i class="fa-solid fa-arrows-rotate"></i> SYNCHRONIZED ACROSS DEVICES';
  }
}

function initDisplayManagement() {
  const form = document.getElementById('formDisplayConfig');
  if (!form) return;

  // 1. Immediately hydrate from server seed state or localStorage (0ms latency, persists permanently across reloads)
  const initialCfg = window.__INITIAL_DISPLAY_CONFIG__ || loadDisplayFromStorage();
  if (initialCfg) {
    populateDisplayForm(initialCfg);
    updateLiveDisplayPreview();
  }

  // Pull latest display settings from server so all laptops/devices load identical fresh state
  fetch('/api/display-config').then(r => r.ok ? r.json() : null).then(data => {
    if (data && data.config) {
      applyRemoteDisplaySync(data.config);
    }
  }).catch(() => {});

  // Debounced auto-save timer ensuring all edits persist to server & broadcast in real-time
  let displayAutoSaveTimer = null;
  function triggerDisplayAutoSave() {
    clearTimeout(displayAutoSaveTimer);
    displayAutoSaveTimer = setTimeout(async () => {
      const payload = collectDisplayFormData();
      payload._user_saved = true;
      payload.senderId = window.__RCE_CLIENT_ID__;
      saveDisplayToStorage(payload);

      // Instant broadcast to Firebase Realtime Database (so every open device updates in ~50ms)
      syncDisplayToFirebase(payload);

      try {
        const res = await fetch('/api/display-config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (res.ok) {
          AppState.isDisplayFormDirty = false;
          const statePill = document.getElementById('displayStatePill');
          if (statePill) {
            statePill.className = 'status-pill online';
            statePill.innerHTML = '<i class="fa-solid fa-check"></i> SAVED & SYNCED';
          }
        }
      } catch (e) {
        console.debug('Display auto-save tick error:', e);
      }
    }, 300);
  }

  // Real-time two-way synchronization on input and change without losing user typing
  const inputs = [
    'cfgCollegeName', 'cfgHeading', 'cfgMainTitle', 'cfgSecondaryMessage',
    'cfgAnnouncementText', 'cfgBgColor', 'cfgTextColor', 'cfgAccentColor',
    'cfgScrollSpeed', 'cfgFontSize', 'cfgTextAlignment',
    'cfgCollegeTitleColor', 'cfgCollegeSubBg', 'cfgCollegeSubColor',
    'cfgCollegeAutoColor', 'cfgCollegeBoxBorder', 'cfgCollegeBoxBg'
  ];

  inputs.forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      ['input', 'change'].forEach(evt => {
        el.addEventListener(evt, () => {
          AppState.isDisplayFormDirty = true;
          updateLiveDisplayPreview();
          saveDisplayToStorage(collectDisplayFormData());
          triggerDisplayAutoSave();
          const statePill = document.getElementById('displayStatePill');
          if (statePill) {
            statePill.className = 'status-pill pending';
            statePill.innerHTML = '<i class="fa-solid fa-pen"></i> DRAFT (UNSAVED)';
          }
        });
      });
    }
  });

  // Checkbox toggles
  const toggles = [
    'cfgShowDateTime', 'cfgShowTemp', 'cfgShowHum', 'cfgShowRain',
    'cfgShowWeatherIcon', 'cfgShowAnnouncement', 'cfgDisplayEnabled'
  ];
  toggles.forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      el.addEventListener('change', () => {
        AppState.isDisplayFormDirty = true;
        updateLiveDisplayPreview();
        saveDisplayToStorage(collectDisplayFormData());
        triggerDisplayAutoSave();
        const statePill = document.getElementById('displayStatePill');
        if (statePill) {
          statePill.className = 'status-pill pending';
          statePill.innerHTML = '<i class="fa-solid fa-pen"></i> DRAFT (UNSAVED)';
        }
      });
    }
  });

  // Action Buttons
  document.getElementById('btnPreviewDisplay')?.addEventListener('click', () => {
    updateLiveDisplayPreview();
    showToast('Live LED preview refreshed with unsaved changes', 'info');
  });

  // Dedicated Separate Save Handlers for Every Subsection
  document.getElementById('btnSaveDisplayHeadlines')?.addEventListener('click', async () => {
    const data = collectDisplayFormData();
    await saveSpecificDisplaySection(data, 'Headlines & Messages');
  });

  document.getElementById('btnSaveDisplayToggles')?.addEventListener('click', async () => {
    const data = collectDisplayFormData();
    await saveSpecificDisplaySection(data, 'Visibility Settings');
  });

  document.getElementById('btnSaveCollegeBranding')?.addEventListener('click', async () => {
    const data = collectDisplayFormData();
    await saveSpecificDisplaySection(data, 'College Title & Branding Colors');
  });

  document.getElementById('btnSaveColorsAndAppearance')?.addEventListener('click', async () => {
    const data = collectDisplayFormData();
    await saveSpecificDisplaySection(data, 'Screen Colors');
  });

  document.getElementById('btnSaveDisplayAppearance')?.addEventListener('click', async () => {
    const data = collectDisplayFormData();
    await saveSpecificDisplaySection(data, 'Appearance, Scrolling & Alignment Settings');
  });

  document.getElementById('btnSaveDisplayDraft')?.addEventListener('click', saveDisplayDraft);
  document.getElementById('btnPublishDisplay')?.addEventListener('click', publishDisplayConfig);
  document.getElementById('btnResetDisplay')?.addEventListener('click', resetDisplayDefaults);

  // Listeners for dropdowns and range sliders to ensure instant preview updates
  ['cfgScrollSpeed', 'cfgFontSize', 'cfgTextAlignment'].forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      el.addEventListener('change', () => {
        AppState.isDisplayFormDirty = true;
        updateLiveDisplayPreview();
        saveDisplayToStorage(collectDisplayFormData());
        triggerDisplayAutoSave();
      });
    }
  });

  // Initial load on page ready
  fetchDisplayConfig(true);
}

async function fetchDisplayConfig(force = false) {
  try {
    const res = await fetch('/api/display-config');
    if (!res.ok) return;
    const data = await res.json();
    
    // Server database is the authoritative source of truth
    const serverConfig = data.config || {};
    let finalConfig = { ...serverConfig };
    
    AppState.displayConfig = finalConfig;
    saveDisplayToStorage(finalConfig);

    // Protect user typing: Never overwrite form inputs if user is currently focused or has modified fields
    const activeEl = document.activeElement;
    const isEditing = activeEl && activeEl.closest('#formDisplayConfig');

    if (force || (!AppState.isDisplayFormDirty && !isEditing)) {
      populateDisplayForm(finalConfig);
      updateLiveDisplayPreview();
    }

    // Status Badge (only update if not currently being edited by user)
    const statePill = document.getElementById('displayStatePill');
    const miniBadge = document.getElementById('miniPreviewStatusBadge');
    if (statePill && !AppState.isDisplayFormDirty) {
      statePill.className = 'status-pill ' + (data.is_published ? 'online' : 'pending');
      statePill.textContent = data.is_published ? 'PUBLISHED' : 'DRAFT (PENDING PUBLISH)';
    }
    if (miniBadge) {
      miniBadge.className = 'badge ' + (data.is_published ? 'online' : 'simulated');
      miniBadge.textContent = data.is_published ? 'PUBLISHED' : 'DRAFT';
    }

    // Hardware Status Notice
    const noticeText = document.getElementById('ledPublishNoticeText');
    const noticeBox = document.getElementById('ledPublishNoticeBox');
    const deviceBadge = document.getElementById('previewDeviceStatusBadge');
    if (noticeText && noticeBox) {
      noticeText.textContent = data.status_notice;
      if (deviceBadge) deviceBadge.textContent = data.status_notice;
    }
  } catch (err) {
    console.debug('Display config fetch tick:', err);
  }
}

function populateDisplayForm(cfg) {
  if (!cfg) return;
  setVal('cfgCollegeName', cfg.college_name);
  setVal('cfgHeading', cfg.heading);
  setVal('cfgMainTitle', cfg.main_title);
  setVal('cfgSecondaryMessage', cfg.secondary_message);
  setVal('cfgAnnouncementText', cfg.announcement_text);

  setCheck('cfgShowDateTime', cfg.show_datetime);
  setCheck('cfgShowTemp', cfg.show_temperature);
  setCheck('cfgShowHum', cfg.show_humidity);
  setCheck('cfgShowRain', cfg.show_rain_prob);
  setCheck('cfgShowWeatherIcon', cfg.show_weather_icon);
  setCheck('cfgShowAnnouncement', cfg.show_announcement);
  setCheck('cfgDisplayEnabled', cfg.display_enabled !== false && cfg.displayEnabled !== false);

  setVal('cfgBgColor', cfg.bg_color || '#050b14');
  setVal('cfgTextColor', cfg.text_color || '#00ff66');
  setVal('cfgAccentColor', cfg.accent_color || '#f59e0b');
  setVal('cfgScrollSpeed', cfg.scroll_speed || 5);
  setVal('cfgFontSize', cfg.font_size || 'medium');
  setVal('cfgTextAlignment', cfg.text_alignment || 'center');

  // Dedicated College Branding Controls
  setVal('cfgCollegeTitleColor', cfg.college_title_color || '#DF5E06');
  setVal('cfgCollegeSubBg', cfg.college_sub_bg || '#155BB5');
  setVal('cfgCollegeSubColor', cfg.college_sub_color || '#FFFFFF');
  setVal('cfgCollegeAutoColor', cfg.college_auto_color || '#C62828');
  setVal('cfgCollegeBoxBorder', cfg.college_box_border || '#D0D7DE');
  setVal('cfgCollegeBoxBg', cfg.college_box_bg || '#FFFFFF');

  // Update Hex Spans
  const hexBg = document.getElementById('hexBgColor');
  const hexText = document.getElementById('hexTextColor');
  const hexAccent = document.getElementById('hexAccentColor');
  const valSpeed = document.getElementById('valScrollSpeed');
  if (hexBg) hexBg.textContent = (cfg.bg_color || '#050B14').toUpperCase();
  if (hexText) hexText.textContent = (cfg.text_color || '#00FF66').toUpperCase();
  if (hexAccent) hexAccent.textContent = (cfg.accent_color || '#F59E0B').toUpperCase();
  if (valSpeed) valSpeed.textContent = cfg.scroll_speed || 5;

  const hexColTitle = document.getElementById('hexCollegeTitleColor');
  const hexColSubBg = document.getElementById('hexCollegeSubBg');
  const hexColSubColor = document.getElementById('hexCollegeSubColor');
  const hexColAuto = document.getElementById('hexCollegeAutoColor');
  const hexColBorder = document.getElementById('hexCollegeBoxBorder');
  const hexColBoxBg = document.getElementById('hexCollegeBoxBg');
  if (hexColTitle) hexColTitle.textContent = (cfg.college_title_color || '#DF5E06').toUpperCase();
  if (hexColSubBg) hexColSubBg.textContent = (cfg.college_sub_bg || '#155BB5').toUpperCase();
  if (hexColSubColor) hexColSubColor.textContent = (cfg.college_sub_color || '#FFFFFF').toUpperCase();
  if (hexColAuto) hexColAuto.textContent = (cfg.college_auto_color || '#C62828').toUpperCase();
  if (hexColBorder) hexColBorder.textContent = (cfg.college_box_border || '#D0D7DE').toUpperCase();
  if (hexColBoxBg) hexColBoxBg.textContent = (cfg.college_box_bg || '#FFFFFF').toUpperCase();
}

function updateLiveDisplayPreview() {
  const collegeName = getVal('cfgCollegeName') || 'RAMACHANDRA COLLEGE OF ENGINEERING';
  const heading = getVal('cfgHeading') || 'SMART CAMPUS INFORMATION DISPLAY';
  const mainTitle = getVal('cfgMainTitle') || 'ADMISSIONS OPEN 2026';
  const secondary = getVal('cfgSecondaryMessage') || '';
  const announcement = getVal('cfgAnnouncementText') || '';

  const showTime = getCheck('cfgShowDateTime');
  const showTemp = getCheck('cfgShowTemp');
  const showHum = getCheck('cfgShowHum');
  const showRain = getCheck('cfgShowRain');
  const showIcon = getCheck('cfgShowWeatherIcon');
  const showAnn = getCheck('cfgShowAnnouncement');

  const bgColor = getVal('cfgBgColor') || '#F5F6F8';
  const textColor = getVal('cfgTextColor') || '#1E242B';
  const accentColor = getVal('cfgAccentColor') || '#D9531E';
  const speed = parseInt(getVal('cfgScrollSpeed') || '5', 10);
  const fontSize = getVal('cfgFontSize') || 'medium';
  const align = getVal('cfgTextAlignment') || 'center';

  const colTitleColor = getVal('cfgCollegeTitleColor') || '#DF5E06';
  const colSubBg = getVal('cfgCollegeSubBg') || '#155BB5';
  const colSubColor = getVal('cfgCollegeSubColor') || '#FFFFFF';
  const colAutoColor = getVal('cfgCollegeAutoColor') || '#C62828';
  const colBoxBorder = getVal('cfgCollegeBoxBorder') || '#D0D7DE';
  const colBoxBg = getVal('cfgCollegeBoxBg') || '#FFFFFF';

  // Update Hex Text Spans in Section 3
  const hexBg = document.getElementById('hexBgColor');
  const hexText = document.getElementById('hexTextColor');
  const hexAccent = document.getElementById('hexAccentColor');
  const valSpeed = document.getElementById('valScrollSpeed');
  if (hexBg) hexBg.textContent = bgColor.toUpperCase();
  if (hexText) hexText.textContent = textColor.toUpperCase();
  if (hexAccent) hexAccent.textContent = accentColor.toUpperCase();
  if (valSpeed) valSpeed.textContent = speed;

  const hexColTitle = document.getElementById('hexCollegeTitleColor');
  const hexColSubBg = document.getElementById('hexCollegeSubBg');
  const hexColSubColor = document.getElementById('hexCollegeSubColor');
  const hexColAuto = document.getElementById('hexCollegeAutoColor');
  const hexColBorder = document.getElementById('hexCollegeBoxBorder');
  const hexColBoxBg = document.getElementById('hexCollegeBoxBg');
  if (hexColTitle) hexColTitle.textContent = colTitleColor.toUpperCase();
  if (hexColSubBg) hexColSubBg.textContent = colSubBg.toUpperCase();
  if (hexColSubColor) hexColSubColor.textContent = colSubColor.toUpperCase();
  if (hexColAuto) hexColAuto.textContent = colAutoColor.toUpperCase();
  if (hexColBorder) hexColBorder.textContent = colBoxBorder.toUpperCase();
  if (hexColBoxBg) hexColBoxBg.textContent = colBoxBg.toUpperCase();

  // Apply colors and styling to BOTH screens: #ledMatrixScreen and #miniLedScreen
  const screens = [
    document.getElementById('ledMatrixScreen'),
    document.getElementById('miniLedScreen')
  ];

  const durationSec = Math.max(6, 46 - (speed * 4));
  const fontSizes = {
    small: { full: '0.88rem', mini: '0.70rem' },
    medium: { full: '1.05rem', mini: '0.85rem' },
    large: { full: '1.30rem', mini: '1.05rem' }
  };
  const chosenFont = fontSizes[fontSize] || fontSizes.medium;
  const chosenAlign = align || 'center';

  screens.forEach(s => {
    if (!s) return;
    s.style.setProperty('--replica-bg', bgColor);
    s.style.setProperty('--replica-text', textColor);
    s.style.setProperty('--replica-accent', accentColor);
    s.style.setProperty('--led-scroll-duration', `${durationSec}s`);
    s.style.setProperty('--led-font-size', chosenFont.full);
    s.style.setProperty('--led-font-size-mini', chosenFont.mini);
    s.style.setProperty('--led-align', chosenAlign);
    s.style.backgroundColor = bgColor;
    s.style.color = textColor;
  });

  // Apply branding box styles
  const brandingBoxes = document.querySelectorAll('.replica-branding-box, .replica-header-left');
  brandingBoxes.forEach(box => {
    box.style.setProperty('--college-title-color', colTitleColor);
    box.style.setProperty('--college-sub-bg', colSubBg);
    box.style.setProperty('--college-sub-color', colSubColor);
    box.style.setProperty('--college-auto-color', colAutoColor);
    box.style.setProperty('--college-box-border', colBoxBorder);
    box.style.setProperty('--college-box-bg', colBoxBg);
    box.style.borderColor = colBoxBorder;
    box.style.backgroundColor = colBoxBg;
  });

  const titles = document.querySelectorAll('.replica-college-title');
  titles.forEach(t => t.style.color = colTitleColor);

  const pills = document.querySelectorAll('.replica-college-pill');
  pills.forEach(p => {
    p.style.backgroundColor = colSubBg;
    p.style.color = colSubColor;
  });

  const autos = document.querySelectorAll('.replica-autonomous');
  autos.forEach(a => a.style.color = colAutoColor);

  // College Name & Subtitle on both previews
  const parts = collegeName.split(' ');
  const colMain = parts[0] || 'RAMACHANDRA';
  const colSub = parts.slice(1).join(' ') || 'COLLEGE OF ENGINEERING';

  const elCollege = document.getElementById('ledPreviewCollegeName');
  const elCollegeSub = document.getElementById('ledPreviewCollegeSub');
  if (elCollege) elCollege.textContent = colMain;
  if (elCollegeSub) elCollegeSub.textContent = colSub;

  const miniCollege = document.getElementById('miniLedCollege');
  const miniCollegeSub = document.getElementById('miniLedCollegeSub');
  if (miniCollege) miniCollege.textContent = colMain;
  if (miniCollegeSub) miniCollegeSub.textContent = colSub;

  // Primary Title Notice on both previews
  const elMainNotice = document.getElementById('ledPreviewMainTitleNotice');
  const miniMainNotice = document.getElementById('miniLedMainTitleNotice');
  if (elMainNotice) elMainNotice.textContent = mainTitle;
  if (miniMainNotice) miniMainNotice.textContent = mainTitle;

  // Secondary Notice & Pill on both previews
  const hasSecondary = Boolean(secondary && secondary.trim().length > 0);
  const elSec = document.getElementById('ledPreviewSecondaryText');
  const miniSec = document.getElementById('miniLedSecondaryText');
  if (elSec) elSec.textContent = secondary;
  if (miniSec) miniSec.textContent = secondary;

  const elSecBox = document.getElementById('ledPreviewSecondaryNotice');
  const miniSecBox = document.getElementById('miniLedSecondaryNotice');
  if (elSecBox) elSecBox.style.display = hasSecondary ? 'inline-flex' : 'none';
  if (miniSecBox) miniSecBox.style.display = hasSecondary ? 'inline-flex' : 'none';

  // Announcement Content on both previews
  const elAnn = document.getElementById('ledPreviewAnnouncement');
  const miniAnn = document.getElementById('miniLedTicker');
  if (elAnn) {
    elAnn.textContent = announcement;
    elAnn.style.animationDuration = `${durationSec}s`;
    elAnn.style.fontSize = chosenFont.full;
    elAnn.style.textAlign = chosenAlign;
  }
  if (miniAnn) {
    miniAnn.textContent = announcement;
    miniAnn.style.animationDuration = `${durationSec}s`;
    miniAnn.style.fontSize = chosenFont.mini;
    miniAnn.style.textAlign = chosenAlign;
  }
  document.querySelectorAll('.replica-announcement-track').forEach(track => {
    track.style.textAlign = chosenAlign;
  });

  // Visibility Toggles for both previews
  setDisplay('ledPreviewClock', showTime);
  setDisplay('miniLedClock', showTime);

  setDisplay('ledCellTemp', showTemp);
  setDisplay('miniLedTempCell', showTemp);

  setDisplay('ledCellHum', showHum);
  setDisplay('miniLedHumCell', showHum);

  setDisplay('ledCellRain', showRain);
  setDisplay('miniLedRainCell', showRain);

  setDisplay('ledCellWeather', showIcon);
  setDisplay('miniLedWeatherCell', showIcon);

  setDisplay('ledPreviewTickerRow', showAnn);
  setDisplay('miniLedTickerRow', showAnn);
}

function collectDisplayFormData() {
  return {
    college_name: getVal('cfgCollegeName'),
    heading: getVal('cfgHeading'),
    main_title: getVal('cfgMainTitle'),
    secondary_message: getVal('cfgSecondaryMessage'),
    announcement_text: getVal('cfgAnnouncementText'),
    show_datetime: getCheck('cfgShowDateTime'),
    show_temperature: getCheck('cfgShowTemp'),
    show_humidity: getCheck('cfgShowHum'),
    show_rain_prob: getCheck('cfgShowRain'),
    show_weather_icon: getCheck('cfgShowWeatherIcon'),
    show_announcement: getCheck('cfgShowAnnouncement'),
    display_enabled: getCheck('cfgDisplayEnabled'),
    bg_color: getVal('cfgBgColor'),
    text_color: getVal('cfgTextColor'),
    accent_color: getVal('cfgAccentColor'),
    scroll_speed: parseInt(getVal('cfgScrollSpeed'), 10),
    font_size: getVal('cfgFontSize'),
    text_alignment: getVal('cfgTextAlignment'),
    college_title_color: getVal('cfgCollegeTitleColor') || '#DF5E06',
    college_sub_bg: getVal('cfgCollegeSubBg') || '#155BB5',
    college_sub_color: getVal('cfgCollegeSubColor') || '#FFFFFF',
    college_auto_color: getVal('cfgCollegeAutoColor') || '#C62828',
    college_box_border: getVal('cfgCollegeBoxBorder') || '#D0D7DE',
    college_box_bg: getVal('cfgCollegeBoxBg') || '#FFFFFF'
  };
}

async function saveDisplayDraft() {
  const payload = collectDisplayFormData();
  payload._user_saved = true;
  saveDisplayToStorage(payload);
  try {
    const res = await fetch('/api/display-config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const result = await res.json();
    if (res.ok) {
      AppState.isDisplayFormDirty = false;
      showToast('Display draft saved successfully', 'success');
      syncDisplayToFirebase();
      const statePill = document.getElementById('displayStatePill');
      if (statePill) {
        statePill.className = 'status-pill pending';
        statePill.textContent = 'DRAFT (SAVED)';
      }
      fetchDisplayConfig(false);
      // Synchronize with Announcements table
      loadAnnouncementsTable();
    } else {
      showToast(result.message || 'Error saving display draft', 'danger');
    }
  } catch (err) {
    showToast('Failed to save draft: ' + err.message, 'danger');
  }
}

async function saveSpecificDisplaySection(payload, sectionName) {
  // Always persist to localStorage and broadcast to Firebase RTDB immediately so it never resets on refresh and syncs to all devices
  payload._user_saved = true;
  payload.senderId = window.__RCE_CLIENT_ID__;
  saveDisplayToStorage(payload);
  syncDisplayToFirebase(payload);

  try {
    const res = await fetch('/api/display-config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const result = await res.json();
    if (res.ok) {
      AppState.isDisplayFormDirty = false;
      AppState.displayConfig = result.data?.config || payload;
      saveDisplayToStorage(AppState.displayConfig);
      syncDisplayToFirebase(AppState.displayConfig);
      updateLiveDisplayPreview();
      const statePill = document.getElementById('displayStatePill');
      if (statePill) {
        statePill.className = 'status-pill online';
        statePill.innerHTML = '<i class="fa-solid fa-check"></i> SAVED';
      }
      showToast(`${sectionName} saved permanently!`, 'success');
      
      // Update button visual feedback
      const btnMap = {
        'College Title & Branding Colors': 'btnSaveCollegeBranding',
        'Screen Colors': 'btnSaveColorsAndAppearance',
        'Appearance, Scrolling & Alignment Settings': 'btnSaveDisplayAppearance',
        'Headlines & Messages': 'btnSaveDisplayHeadlines',
        'Visibility Settings': 'btnSaveDisplayToggles'
      };
      const targetBtnId = btnMap[sectionName];
      if (targetBtnId) {
        const btn = document.getElementById(targetBtnId);
        if (btn) {
          const orig = btn.innerHTML;
          btn.innerHTML = '<i class="fa-solid fa-check"></i> Colors Saved!';
          setTimeout(() => { btn.innerHTML = orig; }, 3000);
        }
      }

      fetchDisplayConfig(false);
      loadAnnouncementsTable();
    } else {
      showToast(result.error || result.message || `Error saving ${sectionName}`, 'danger');
    }
  } catch (err) {
    showToast(`${sectionName} saved in browser storage: ` + err.message, 'warning');
  }
}

async function publishDisplayConfig() {
  // First save any unsaved form edits
  await saveDisplayDraft();

  try {
    const res = await fetch('/api/display-config/publish', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    });
    const result = await res.json();

    AppState.isDisplayFormDirty = false;
    if (result.hardware_connected) {
      showToast('Successfully published and synchronized with physical LED hardware!', 'success');
    } else {
      showToast(`Published to service: ${result.hardware_message}`, 'warning');
    }
    const statePill = document.getElementById('displayStatePill');
    if (statePill) {
      statePill.className = 'status-pill online';
      statePill.textContent = 'PUBLISHED';
    }
    fetchDisplayConfig(true);
    // Synchronize with Announcements table
    loadAnnouncementsTable();
    // Synchronize to Firebase Realtime Database (/display)
    syncDisplayToFirebase();
  } catch (err) {
    showToast('Publish error: ' + err.message, 'danger');
  }
}

async function resetDisplayDefaults() {
  if (!confirm('Are you sure you want to reset all display settings back to college factory defaults?')) return;
  try {
    localStorage.removeItem(STORAGE_KEYS.DISPLAY_CONFIG);
    const res = await fetch('/api/display-config/reset', { method: 'POST' });
    if (res.ok) {
      AppState.isDisplayFormDirty = false;
      showToast('Display settings reset to college defaults', 'success');
      fetchDisplayConfig(true);
    }
  } catch (err) {
    showToast('Reset failed: ' + err.message, 'danger');
  }
}

/* ==========================================================================
   6. ANNOUNCEMENTS CRUD & MARQUEE
   ========================================================================== */
function initAnnouncements() {
  loadAnnouncementsTable();

  // Character counter
  const contentArea = document.getElementById('modalAnnContent');
  const counter = document.getElementById('charCount');
  if (contentArea && counter) {
    contentArea.addEventListener('input', () => {
      counter.textContent = contentArea.value.length;
    });
  }

  // Open Add Modal
  document.getElementById('btnOpenAddAnnouncementModal')?.addEventListener('click', () => {
    openAnnouncementModal();
  });

  // Close Modal
  document.getElementById('btnCloseAnnouncementModal')?.addEventListener('click', closeAnnouncementModal);
  document.getElementById('btnCancelAnnouncementModal')?.addEventListener('click', closeAnnouncementModal);

  // Form Submit
  document.getElementById('formAnnouncementModal')?.addEventListener('submit', handleSaveAnnouncement);
}

async function loadAnnouncementsTable() {
  const tbody = document.getElementById('announcementsTableBody');
  const countBadge = document.getElementById('announcementCountBadge');
  const marquee = document.getElementById('activeAnnouncementsMarquee');

  try {
    const res = await fetch('/api/announcements');
    if (!res.ok) return;
    const data = await res.json();
    const items = data.announcements || [];
    AppState.activeAnnouncements = items.filter(a => a.is_active);

    if (countBadge) countBadge.textContent = AppState.activeAnnouncements.length;

    // Update Live Marquee Ticker
    if (marquee) {
      if (AppState.activeAnnouncements.length > 0) {
        marquee.textContent = AppState.activeAnnouncements.map(a => `★ ${a.title.toUpperCase()}: ${a.content}`).join('   |   ');
      } else {
        marquee.textContent = 'Ramachandra College of Engineering — Smart Outdoor LED Information Display Board';
      }
    }

    if (!tbody) return;

    if (items.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" class="text-center py-4 text-muted">No campus announcements configured. Click "Add New Announcement" to create one.</td></tr>';
      return;
    }

    tbody.innerHTML = items.map((item, idx) => `
      <tr>
        <td class="font-mono text-center">${item.display_order}</td>
        <td><strong>${escapeHtml(item.title)}</strong></td>
        <td><div style="max-width: 380px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${escapeHtml(item.content)}</div></td>
        <td>
          <span class="badge priority-${item.priority}">${item.priority.toUpperCase()}</span>
        </td>
        <td>
          <button class="btn btn-xs ${item.is_active ? 'btn-publish' : 'btn-outline'}" onclick="toggleAnnouncementStatus(${item.id})">
            ${item.is_active ? '<i class="fa-solid fa-check"></i> Active' : 'Inactive'}
          </button>
        </td>
        <td class="text-muted" style="font-size: 0.75rem;">${item.updated_at}</td>
        <td style="text-align: center;">
          <button class="btn btn-xs btn-secondary" onclick="editAnnouncement(${item.id})" title="Edit">
            <i class="fa-solid fa-pen-to-square"></i>
          </button>
          <button class="btn btn-xs btn-outline-danger" onclick="deleteAnnouncement(${item.id})" title="Delete">
            <i class="fa-solid fa-trash"></i>
          </button>
        </td>
      </tr>
    `).join('');
  } catch (err) {
    console.warn('Error loading announcements:', err);
  }
}

function openAnnouncementModal(item = null) {
  const modal = document.getElementById('announcementModal');
  const title = document.getElementById('announcementModalTitle');
  const idInput = document.getElementById('modalAnnId');
  const titleInput = document.getElementById('modalAnnTitle');
  const contentInput = document.getElementById('modalAnnContent');
  const priorityInput = document.getElementById('modalAnnPriority');
  const activeInput = document.getElementById('modalAnnActive');
  const charCount = document.getElementById('charCount');

  if (item) {
    title.innerHTML = '<i class="fa-solid fa-pen-to-square"></i> Edit Campus Announcement';
    idInput.value = item.id;
    titleInput.value = item.title;
    contentInput.value = item.content;
    priorityInput.value = item.priority;
    activeInput.value = item.is_active ? '1' : '0';
    if (charCount) charCount.textContent = item.content.length;
  } else {
    title.innerHTML = '<i class="fa-solid fa-bullhorn"></i> Add Campus Announcement';
    idInput.value = '';
    titleInput.value = '';
    contentInput.value = '';
    priorityInput.value = 'normal';
    activeInput.value = '1';
    if (charCount) charCount.textContent = '0';
  }

  if (modal) modal.classList.add('active');
}

function closeAnnouncementModal() {
  const modal = document.getElementById('announcementModal');
  if (modal) modal.classList.remove('active');
}

async function handleSaveAnnouncement(e) {
  e.preventDefault();
  const id = document.getElementById('modalAnnId').value;
  const payload = {
    title: document.getElementById('modalAnnTitle').value.trim(),
    content: document.getElementById('modalAnnContent').value.trim(),
    priority: document.getElementById('modalAnnPriority').value,
    is_active: document.getElementById('modalAnnActive').value === '1'
  };

  try {
    let res;
    if (id) {
      res = await fetch(`/api/announcements/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
    } else {
      res = await fetch('/api/announcements', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
    }

    if (res.ok) {
      showToast('Announcement saved successfully', 'success');
      closeAnnouncementModal();
      loadAnnouncementsTable();
      // Synchronize with LED screen management and live previews
      fetchDisplayConfig(true);
    } else {
      const err = await res.json();
      showToast(err.message || 'Error saving announcement', 'danger');
    }
  } catch (err) {
    showToast('Failed to save announcement: ' + err.message, 'danger');
  }
}

async function toggleAnnouncementStatus(id) {
  try {
    const res = await fetch(`/api/announcements/${id}/toggle`, { method: 'POST' });
    if (res.ok) {
      showToast('Announcement status updated', 'success');
      loadAnnouncementsTable();
      // Synchronize with LED screen management and live previews
      fetchDisplayConfig(true);
    }
  } catch (err) {
    showToast('Status update failed: ' + err.message, 'danger');
  }
}

async function editAnnouncement(id) {
  try {
    const res = await fetch('/api/announcements');
    const data = await res.json();
    const item = (data.announcements || []).find(a => a.id === id);
    if (item) openAnnouncementModal(item);
  } catch (err) {
    showToast('Error opening announcement: ' + err.message, 'danger');
  }
}

async function deleteAnnouncement(id) {
  if (!confirm('Are you sure you want to permanently delete this announcement?')) return;
  try {
    const res = await fetch(`/api/announcements/${id}`, { method: 'DELETE' });
    if (res.ok) {
      showToast('Announcement deleted', 'success');
      loadAnnouncementsTable();
      // Synchronize with LED screen management and live previews
      fetchDisplayConfig(true);
    }
  } catch (err) {
    showToast('Delete failed: ' + err.message, 'danger');
  }
}

// Expose announcement handlers to window for inline onclick buttons
window.toggleAnnouncementStatus = toggleAnnouncementStatus;
window.editAnnouncement = editAnnouncement;
window.deleteAnnouncement = deleteAnnouncement;
window.openAnnouncementModal = openAnnouncementModal;
window.closeAnnouncementModal = closeAnnouncementModal;

/* ==========================================================================
   7. SENSOR HISTORY AUDIT TABLE
   ========================================================================== */
function initSensorHistory() {
  document.getElementById('btnRefreshHistory')?.addEventListener('click', loadHistoryTable);
  document.getElementById('btnApplyHistoryFilter')?.addEventListener('click', loadHistoryTable);
  document.getElementById('btnResetHistoryFilter')?.addEventListener('click', () => {
    setVal('histStartDate', '');
    setVal('histEndDate', '');
    setVal('histSourceFilter', 'all');
    setVal('histLimit', '50');
    loadHistoryTable();
    showToast('Sensor history filters reset', 'info');
  });

  ['histStartDate', 'histEndDate', 'histSourceFilter', 'histLimit'].forEach(id => {
    document.getElementById(id)?.addEventListener('change', loadHistoryTable);
  });

  document.getElementById('btnPingEsp32FromHistory')?.addEventListener('click', pingEsp32);
}

async function loadHistoryTable() {
  const tbody = document.getElementById('historyTableBody');
  const countBadge = document.getElementById('historyRecordCount');
  if (!tbody) return;

  const startDate = getVal('histStartDate');
  const endDate = getVal('histEndDate');
  const source = getVal('histSourceFilter') || 'all';
  const limit = getVal('histLimit') || 50;

  let url = `/api/sensor-data/history?limit=${limit}&source=${source}`;
  if (startDate) url += `&start_date=${startDate}`;
  if (endDate) url += `&end_date=${endDate}`;

  try {
    const res = await fetch(url);
    if (!res.ok) return;
    const data = await res.json();
    const records = data.readings || [];

    if (countBadge) countBadge.textContent = `${records.length} Records`;

    if (records.length === 0) {
      tbody.innerHTML = '<tr><td colspan="12" class="text-center py-4 text-muted">No historical sensor records match the selected filter criteria.</td></tr>';
      return;
    }

    tbody.innerHTML = records.map(r => {
      const isPhysical = (r.source === 'physical_sensor');
      const isSim = (r.source === 'demo_simulator');
      const tempDisplay = (r.temperature !== null && r.temperature !== undefined && !isNaN(r.temperature)) ? Number(r.temperature).toFixed(1) + ' °C' : '--';
      const humDisplay = (r.humidity !== null && r.humidity !== undefined && !isNaN(r.humidity)) ? Number(r.humidity).toFixed(1) + ' %' : '--';
      const rainDisplay = (r.rain_probability !== null && r.rain_probability !== undefined && !isNaN(r.rain_probability)) ? r.rain_probability + '%' : '-';
      const refTemp = (r.open_meteo_temp !== null && r.open_meteo_temp !== undefined && !isNaN(r.open_meteo_temp)) ? Number(r.open_meteo_temp).toFixed(1) + '°C' : '-';
      const refHum = (r.open_meteo_humidity !== null && r.open_meteo_humidity !== undefined && !isNaN(r.open_meteo_humidity)) ? Number(r.open_meteo_humidity).toFixed(1) + '%' : '-';

      const espConnBadge = isPhysical
        ? '<span class="badge" style="background: rgba(16, 185, 129, 0.15); color: #10B981; border: 1px solid #10B981; white-space: nowrap;"><i class="fa-solid fa-circle-check"></i> Connected (Physical)</span>'
        : (isSim
          ? '<span class="badge" style="background: rgba(245, 158, 11, 0.15); color: #F59E0B; border: 1px solid #F59E0B; white-space: nowrap;"><i class="fa-solid fa-microchip"></i> Simulated (Demo)</span>'
          : '<span class="badge" style="background: rgba(239, 68, 68, 0.15); color: #EF4444; border: 1px solid #EF4444; white-space: nowrap;"><i class="fa-solid fa-circle-xmark"></i> Disconnected</span>');

      const espDataCell = `
        <div style="font-family: monospace; font-size: 0.85rem; white-space: nowrap;">
          <span style="color: #F59E0B; font-weight: 700;">${tempDisplay}</span> &bull; 
          <span style="color: #38BDF8; font-weight: 700;">${humDisplay}</span>
          <span class="text-muted" style="font-size: 0.75rem;">(${escapeHtml(r.device_id || 'ESP32')})</span>
        </div>
      `;

      return `
        <tr>
          <td class="font-mono text-center">${r.id}</td>
          <td class="font-mono">${escapeHtml(r.timestamp || '')}</td>
          <td>${espConnBadge}</td>
          <td>${espDataCell}</td>
          <td class="font-mono font-bold" style="color: #F59E0B;">${tempDisplay}</td>
          <td class="font-mono" style="color: #38BDF8;">${humDisplay}</td>
          <td class="font-mono">${escapeHtml(r.device_id || 'ESP32')}</td>
          <td>
            <span class="source-tag ${isSim ? 'simulated' : ''}">
              ${isSim ? 'SIMULATOR' : 'PHYSICAL'}
            </span>
          </td>
          <td class="font-mono">${rainDisplay}</td>
          <td class="font-mono">${r.weather_code !== null ? r.weather_code : '-'}</td>
          <td class="font-mono text-muted">${refTemp}</td>
          <td class="font-mono text-muted">${refHum}</td>
        </tr>
      `;
    }).join('');
  } catch (err) {
    console.warn('Error loading history table:', err);
  }
}

/* ==========================================================================
   8. REPORTS & EXCEL EXPORTS
   ========================================================================== */
function initReports() {
  document.getElementById('btnUpdateExportLinks')?.addEventListener('click', () => updateExportUrls(true));

  ['exportStartDate', 'exportEndDate', 'exportSource'].forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      el.addEventListener('change', () => updateExportUrls(false));
      el.addEventListener('input', () => updateExportUrls(false));
    }
  });

  document.getElementById('btnDownloadExcel')?.addEventListener('click', () => updateExportUrls(false));
  document.getElementById('btnDownloadCsv')?.addEventListener('click', () => updateExportUrls(false));

  updateExportUrls(false);
}

function updateExportUrls(notify = false) {
  const start = getVal('exportStartDate');
  const end = getVal('exportEndDate');
  const source = getVal('exportSource');

  let params = new URLSearchParams();
  if (start) params.append('start_date', start);
  if (end) params.append('end_date', end);
  if (source && source !== 'all') params.append('source', source);

  const query = params.toString() ? `?${params.toString()}` : '';
  const excelBtn = document.getElementById('btnDownloadExcel');
  const csvBtn = document.getElementById('btnDownloadCsv');

  if (excelBtn) excelBtn.href = `/api/export/excel${query}`;
  if (csvBtn) csvBtn.href = `/api/export/csv${query}`;

  if (notify) {
    showToast('Export download URLs synchronized with filter dates', 'info');
  }
}

/* ==========================================================================
   9. APPEARANCE & THEME CONTROLS
   ========================================================================== */
const THEME_PRESETS_META = {
  rce_navy: { dash_bg: '#0A192F', dash_card: '#112240', dash_text: '#F8FAFC', dash_accent: '#F59E0B' },
  light_pro: { dash_bg: '#F8FAFC', dash_card: '#FFFFFF', dash_text: '#0F172A', dash_accent: '#2563EB' },
  high_contrast: { dash_bg: '#000000', dash_card: '#121212', dash_text: '#FFFFFF', dash_accent: '#00FF66' },
  terracotta_campus: { dash_bg: '#F5F6F8', dash_card: '#FFFFFF', dash_text: '#1E242B', dash_accent: '#DF5E06' },
  cyber_matrix: { dash_bg: '#040D1A', dash_card: '#0B1E36', dash_text: '#E0F2FE', dash_accent: '#00E5FF' },
  nordic_light: { dash_bg: '#F0F4F8', dash_card: '#FFFFFF', dash_text: '#0F172A', dash_accent: '#0284C7' },
  warm_sand: { dash_bg: '#FBF9F5', dash_card: '#FFFFFF', dash_text: '#292524', dash_accent: '#D97706' },
  mint_clean: { dash_bg: '#F0FDF4', dash_card: '#FFFFFF', dash_text: '#064E3B', dash_accent: '#059669' },
  donezo_emerald: { dash_bg: '#F4F5F7', dash_card: '#FFFFFF', dash_text: '#111827', dash_accent: '#0D5C3A' },
  bizlink_modern: { dash_bg: '#F6F7EF', dash_card: '#FFFFFF', dash_text: '#111111', dash_accent: '#111111' }
};

function initAppearance() {
  // Store default button text for presets
  document.querySelectorAll('.btn-apply-preset').forEach(btn => {
    btn.setAttribute('data-default-text', btn.textContent.trim());
  });

  // Real-time custom palette color picker listeners with live dashboard preview
  const colorMap = [
    { input: 'themeDashBg', hex: 'hexThemeDashBg', cfgTarget: 'cfgBgColor' },
    { input: 'themeDashCard', hex: 'hexThemeDashCard', cfgTarget: null },
    { input: 'themeDashText', hex: 'hexThemeDashText', cfgTarget: 'cfgTextColor' },
    { input: 'themeDashAccent', hex: 'hexThemeDashAccent', cfgTarget: 'cfgAccentColor' }
  ];

  colorMap.forEach(item => {
    const el = document.getElementById(item.input);
    const hex = document.getElementById(item.hex);
    if (!el) return;

    el.addEventListener('input', () => {
      if (hex) hex.textContent = el.value.toUpperCase();

      // Real-time live dashboard preview of custom palette
      const bg = getVal('themeDashBg');
      const card = getVal('themeDashCard');
      const text = getVal('themeDashText');
      const accent = getVal('themeDashAccent');

      [document.documentElement, document.body].forEach(node => {
        node.style.setProperty('--bg-primary', bg);
        node.style.setProperty('--bg-sidebar', bg);
        node.style.setProperty('--bg-input', bg);
        node.style.setProperty('--bg-card', card);
        node.style.setProperty('--bg-header', card);
        node.style.setProperty('--text-primary', text);
        node.style.setProperty('--color-accent', accent);
      });
      document.body.setAttribute('data-theme', 'custom');
      document.documentElement.setAttribute('data-theme', 'custom');
      document.querySelectorAll('.theme-preset-card').forEach(c => c.classList.remove('active'));

// Appearance & Theme palettes strictly style dashboard UI; outdoor LED screen is independent
    });
  });

  // Single-click selection for all 5 preset cards (clicking anywhere on card or button)
  document.querySelectorAll('.theme-preset-card').forEach(card => {
    card.addEventListener('click', (e) => {
      const preset = card.getAttribute('data-preset');
      if (preset) {
        applyThemePreset(preset);
      }
    });
  });

  document.querySelectorAll('.btn-apply-preset').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const preset = btn.getAttribute('data-preset');
      if (preset) applyThemePreset(preset);
    });
  });

  document.getElementById('btnSaveCustomTheme')?.addEventListener('click', saveCustomTheme);
  document.getElementById('btnResetThemeDefault')?.addEventListener('click', () => applyThemePreset('rce_navy'));

  // Immediately restore saved theme from localStorage on ready
  try {
    const rawSaved = localStorage.getItem(STORAGE_KEYS.ACTIVE_THEME);
    if (rawSaved) {
      const savedTheme = JSON.parse(rawSaved);
      if (savedTheme.preset_id === 'custom') {
        document.body.setAttribute('data-theme', 'custom');
        document.documentElement.setAttribute('data-theme', 'custom');
        [document.documentElement, document.body].forEach(el => {
          if (savedTheme.dash_bg) el.style.setProperty('--bg-primary', savedTheme.dash_bg);
          if (savedTheme.dash_card) el.style.setProperty('--bg-card', savedTheme.dash_card);
          if (savedTheme.dash_text) el.style.setProperty('--text-primary', savedTheme.dash_text);
          if (savedTheme.dash_accent) el.style.setProperty('--color-accent', savedTheme.dash_accent);
        });
      } else if (savedTheme.preset_id) {
        document.body.setAttribute('data-theme', savedTheme.preset_id);
        document.documentElement.setAttribute('data-theme', savedTheme.preset_id);
      }
    }
  } catch (e) {}

  // Load saved theme on startup
  loadTheme();
}

async function loadTheme() {
  try {
    const res = await fetch('/api/theme');
    if (!res.ok) {
      try {
        const rawLocal = localStorage.getItem(STORAGE_KEYS.ACTIVE_THEME);
        if (rawLocal) applyThemeObject(JSON.parse(rawLocal));
      } catch (e) {}
      return;
    }
    const data = await res.json();
    const theme = data.theme || {};

    // Keep localStorage backup updated with authoritative server theme
    try {
      localStorage.setItem(STORAGE_KEYS.ACTIVE_THEME, JSON.stringify(theme));
    } catch (e) {}

    applyThemeObject(theme);
  } catch (err) {
    console.debug('Theme initialization tick:', err);
  }
}

function applyThemeObject(theme) {
  if (!theme) return;

  if (theme.dash_bg) {
    setVal('themeDashBg', theme.dash_bg);
    const hex = document.getElementById('hexThemeDashBg');
    if (hex) hex.textContent = theme.dash_bg.toUpperCase();
  }
  if (theme.dash_card) {
    setVal('themeDashCard', theme.dash_card);
    const hex = document.getElementById('hexThemeDashCard');
    if (hex) hex.textContent = theme.dash_card.toUpperCase();
  }
  if (theme.dash_text) {
    setVal('themeDashText', theme.dash_text);
    const hex = document.getElementById('hexThemeDashText');
    if (hex) hex.textContent = theme.dash_text.toUpperCase();
  }
  if (theme.dash_accent) {
    setVal('themeDashAccent', theme.dash_accent);
    const hex = document.getElementById('hexThemeDashAccent');
    if (hex) hex.textContent = theme.dash_accent.toUpperCase();
  }

  if (theme.preset_id === 'custom') {
    document.body.setAttribute('data-theme', 'custom');
    document.documentElement.setAttribute('data-theme', 'custom');
    [document.documentElement, document.body].forEach(el => {
      if (theme.dash_bg) el.style.setProperty('--bg-primary', theme.dash_bg);
      if (theme.dash_card) el.style.setProperty('--bg-card', theme.dash_card);
      if (theme.dash_text) el.style.setProperty('--text-primary', theme.dash_text);
      if (theme.dash_accent) el.style.setProperty('--color-accent', theme.dash_accent);
      if (theme.dash_bg) el.style.setProperty('--bg-sidebar', theme.dash_bg);
      if (theme.dash_card) el.style.setProperty('--bg-header', theme.dash_card);
      if (theme.dash_bg) el.style.setProperty('--bg-input', theme.dash_bg);
    });
    document.querySelectorAll('.theme-preset-card').forEach(card => card.classList.remove('active'));
  } else if (theme.preset_id) {
    const customProps = [
      '--bg-primary', '--bg-card', '--bg-card-hover', '--text-primary',
      '--text-secondary', '--text-muted', '--color-accent', '--bg-sidebar',
      '--bg-header', '--bg-input', '--border-color', '--border-subtle'
    ];
    [document.documentElement, document.body].forEach(el => {
      customProps.forEach(prop => el.style.removeProperty(prop));
    });
    document.body.setAttribute('data-theme', theme.preset_id);
    document.documentElement.setAttribute('data-theme', theme.preset_id);
    document.querySelectorAll('.theme-preset-card').forEach(card => {
      const isMatch = card.getAttribute('data-preset') === theme.preset_id;
      card.classList.toggle('active', isMatch);
      const btn = card.querySelector('.btn-apply-preset');
      if (btn) {
        btn.textContent = isMatch ? '✓ Active Theme' : (btn.getAttribute('data-default-text') || 'Apply Preset');
        btn.className = isMatch ? 'btn btn-sm btn-primary btn-block btn-apply-preset' : 'btn btn-sm btn-outline btn-block btn-apply-preset';
      }
    });
  }
}

async function applyThemePreset(presetId, shouldBroadcast = true) {
  if (!presetId || presetId === 'custom') return;

  const meta = THEME_PRESETS_META[presetId];
  document.body.setAttribute('data-theme', presetId);
  document.documentElement.setAttribute('data-theme', presetId);

  // Clear all inline overrides
  const customProps = [
    '--bg-primary', '--bg-card', '--bg-card-hover', '--text-primary',
    '--text-secondary', '--text-muted', '--color-accent', '--bg-sidebar',
    '--bg-header', '--bg-input', '--border-color', '--border-subtle'
  ];
  [document.documentElement, document.body].forEach(el => {
    customProps.forEach(prop => el.style.removeProperty(prop));
  });

  // Update card active classes and buttons
  document.querySelectorAll('.theme-preset-card').forEach(card => {
    const isMatch = card.getAttribute('data-preset') === presetId;
    card.classList.toggle('active', isMatch);
    const btn = card.querySelector('.btn-apply-preset');
    if (btn) {
      btn.textContent = isMatch ? '✓ Active Theme' : (btn.getAttribute('data-default-text') || 'Apply Preset');
      btn.className = isMatch ? 'btn btn-sm btn-primary btn-block btn-apply-preset' : 'btn btn-sm btn-outline btn-block btn-apply-preset';
    }
  });

  // Update Custom Palette input controls & hex badges to match preset
  if (meta) {
    setVal('themeDashBg', meta.dash_bg);
    setVal('themeDashCard', meta.dash_card);
    setVal('themeDashText', meta.dash_text);
    setVal('themeDashAccent', meta.dash_accent);
    const hexBg = document.getElementById('hexThemeDashBg');
    const hexCard = document.getElementById('hexThemeDashCard');
    const hexText = document.getElementById('hexThemeDashText');
    const hexAccent = document.getElementById('hexThemeDashAccent');
    if (hexBg) hexBg.textContent = meta.dash_bg.toUpperCase();
    if (hexCard) hexCard.textContent = meta.dash_card.toUpperCase();
    if (hexText) hexText.textContent = meta.dash_text.toUpperCase();
    if (hexAccent) hexAccent.textContent = meta.dash_accent.toUpperCase();
  }

  // Persist to localStorage immediately
  try {
    localStorage.setItem(STORAGE_KEYS.ACTIVE_THEME, JSON.stringify({ preset_id: presetId, ...(meta || {}) }));
  } catch (e) {}

  if (shouldBroadcast) {
    showToast(`Applied "${presetId.replace('_', ' ').toUpperCase()}" theme preset`, 'success');

    // Broadcast across laptops via Firebase Realtime Database
    if (window.RCEFirebaseService && window.RCEFirebaseService.isInitialized) {
      window.RCEFirebaseService.saveThemeSettings({
        preset_id: presetId,
        senderId: window.__RCE_CLIENT_ID__
      }).catch(() => {});
    }

    // Persist to server in background
    try {
      await fetch('/api/theme/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preset_id: presetId })
      });
    } catch (err) {
      console.warn('Theme persistence tick:', err);
    }
  }
}

async function saveCustomTheme() {
  const theme = {
    dash_bg: getVal('themeDashBg'),
    dash_card: getVal('themeDashCard'),
    dash_text: getVal('themeDashText'),
    dash_accent: getVal('themeDashAccent'),
    preset_id: 'custom'
  };

  try {
    localStorage.setItem(STORAGE_KEYS.ACTIVE_THEME, JSON.stringify(theme));
  } catch (e) {}

  try {
    const res = await fetch('/api/theme', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(theme)
    });
    if (res.ok) {
      document.body.setAttribute('data-theme', 'custom');
      document.documentElement.setAttribute('data-theme', 'custom');
      [document.documentElement, document.body].forEach(el => {
        el.style.setProperty('--bg-primary', theme.dash_bg);
        el.style.setProperty('--bg-card', theme.dash_card);
        el.style.setProperty('--text-primary', theme.dash_text);
        el.style.setProperty('--color-accent', theme.dash_accent);
        el.style.setProperty('--bg-sidebar', theme.dash_bg);
        el.style.setProperty('--bg-header', theme.dash_card);
        el.style.setProperty('--bg-input', theme.dash_bg);
      });
      document.querySelectorAll('.theme-preset-card').forEach(card => card.classList.remove('active'));

      // Broadcast across laptops via Firebase Realtime Database
      if (window.RCEFirebaseService && window.RCEFirebaseService.isInitialized) {
        window.RCEFirebaseService.saveThemeSettings({
          preset_id: 'custom',
          senderId: window.__RCE_CLIENT_ID__
        }).catch(() => {});
      }

      showToast('Custom color palette saved permanently!', 'success');
      const btn = document.getElementById('btnSaveCustomTheme');
      if (btn) {
        const orig = btn.innerHTML;
        btn.innerHTML = '<i class="fa-solid fa-check"></i> Palette Saved';
        setTimeout(() => { btn.innerHTML = orig; }, 3000);
      }
    }
  } catch (err) {
    showToast('Error saving theme: ' + err.message, 'danger');
  }
}

/* ==========================================================================
   10. DEVICE SETTINGS & SIMULATOR
   ========================================================================== */
function initDeviceSettings() {
  // Quick switch on Overview
  const switchQuick = document.getElementById('switchDemoModeQuick');
  const switchMain = document.getElementById('switchDemoModeMain');

  if (switchQuick) {
    switchQuick.addEventListener('change', (e) => toggleDemoMode(e.target.checked));
  }
  if (switchMain) {
    switchMain.addEventListener('change', (e) => toggleDemoMode(e.target.checked));
  }

  // Generate Simulated Tick buttons
  document.getElementById('btnSimulateTickQuick')?.addEventListener('click', triggerSimulatedTick);
  document.getElementById('btnGenerateSimTick')?.addEventListener('click', triggerSimulatedTick);

  // Force Weather Refresh
  document.getElementById('btnForceWeatherRefresh')?.addEventListener('click', async () => {
    try {
      const res = await fetch('/api/weather?refresh=true');
      if (res.ok) {
        showToast('Open-Meteo weather cache bypassed and refreshed', 'success');
        fetchWeather();
      }
    } catch (err) {
      showToast('Weather fetch error: ' + err.message, 'danger');
    }
  });

  // ESP32 Direct Ping & Sync Handlers
  document.getElementById('btnPingHardware')?.addEventListener('click', pingEsp32);
  document.getElementById('btnPingEsp32Settings')?.addEventListener('click', pingEsp32);
  document.getElementById('btnSyncHardware')?.addEventListener('click', syncEsp32Data);
  document.getElementById('btnSyncEsp32Settings')?.addEventListener('click', syncEsp32Data);

  // Weather Ambient Sound FX Toggle
  const weatherSoundBtn = document.getElementById('weatherSoundToggle');
  const weatherSoundIcon = document.getElementById('weatherSoundIcon');
  const weatherSoundLabel = document.getElementById('weatherSoundLabel');

  if (weatherSoundBtn) {
    weatherSoundBtn.addEventListener('click', () => {
      if (window.WeatherEffects && typeof window.WeatherEffects.toggleAudio === 'function') {
        const isEnabled = window.WeatherEffects.toggleAudio();
        if (isEnabled) {
          weatherSoundBtn.classList.add('sound-active');
          if (weatherSoundIcon) weatherSoundIcon.className = 'fa-solid fa-volume-high';
          if (weatherSoundLabel) weatherSoundLabel.textContent = 'Audio (Live)';
          showToast('Ambient rain/thunder sound FX enabled', 'success');
        } else {
          weatherSoundBtn.classList.remove('sound-active');
          if (weatherSoundIcon) weatherSoundIcon.className = 'fa-solid fa-volume-xmark';
          if (weatherSoundLabel) weatherSoundLabel.textContent = 'Sound FX';
          showToast('Ambient weather sound FX muted', 'info');
        }
      }
    });
  }
}

async function pingEsp32() {
  const feedback = document.getElementById('esp32SettingsFeedback');
  if (feedback) feedback.textContent = 'Pinging ESP32 at http://192.168.68.72...';
  showToast('Connecting to ESP32 at http://192.168.68.72...', 'info');

  try {
    const res = await fetch('/api/esp32/ping', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
    const result = await res.json();
    if (result.connected) {
      showToast(result.message, 'success');
      if (feedback) feedback.innerHTML = `<span class="text-success"><i class="fa-solid fa-circle-check"></i> Connected (${result.latency_ms}ms)</span>`;
    } else {
      showToast(result.message, 'warning');
      if (feedback) feedback.innerHTML = `<span class="text-warning"><i class="fa-solid fa-circle-exclamation"></i> Offline: Target ${result.url} unreachable</span>`;
    }
    await fetchStatus();
  } catch (err) {
    showToast('Ping error: ' + err.message, 'danger');
    if (feedback) feedback.textContent = 'Ping request failed';
  }
}

async function syncEsp32Data() {
  const feedback = document.getElementById('esp32SettingsFeedback');
  if (feedback) feedback.textContent = 'Pulling live sensor data from http://192.168.68.72...';
  showToast('Querying ESP32 for live DHT22 telemetry...', 'info');

  try {
    const res = await fetch('/api/esp32/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
    const result = await res.json();
    if (res.ok && result.success) {
      showToast(result.message, 'success');
      if (feedback) feedback.innerHTML = `<span class="text-success"><i class="fa-solid fa-circle-check"></i> Synchronized: ${result.reading.temperature}°C, ${result.reading.humidity}%</span>`;
      await fetchAllData();
    } else {
      showToast(result.message || 'ESP32 currently unreachable on network', 'warning');
      if (feedback) feedback.innerHTML = `<span class="text-warning"><i class="fa-solid fa-triangle-exclamation"></i> ${result.message}</span>`;
    }
  } catch (err) {
    showToast('Sync request error: ' + err.message, 'danger');
    if (feedback) feedback.textContent = 'Sync request failed';
  }
}

async function toggleDemoMode(enabled) {
  try {
    const res = await fetch('/api/sensor-data/demo-mode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: enabled })
    });
    const result = await res.json();
    if (res.ok) {
      showToast(result.message, 'success');
      const sw1 = document.getElementById('switchDemoModeQuick');
      const sw2 = document.getElementById('switchDemoModeMain');
      if (sw1) sw1.checked = enabled;
      if (sw2) sw2.checked = enabled;
      fetchAllData();
    }
  } catch (err) {
    showToast('Failed to toggle demo mode: ' + err.message, 'danger');
  }
}

async function triggerSimulatedTick() {
  try {
    const res = await fetch('/api/sensor-data/simulate-tick', { method: 'POST' });
    const data = await res.json();
    if (res.ok) {
      const notice = document.getElementById('simLastTickNotice');
      if (notice) notice.textContent = `Generated reading at ${new Date().toLocaleTimeString()}`;
      showToast('Simulated sensor tick generated successfully', 'success');
      fetchSensorData();
      loadTrendChart();
    } else {
      showToast(data.error || 'Could not generate tick', 'warning');
    }
  } catch (err) {
    showToast('Tick error: ' + err.message, 'danger');
  }
}

/* ==========================================================================
   11. HELPER UTILITIES
   ========================================================================== */
function getVal(id) {
  const el = document.getElementById(id);
  return el ? el.value : '';
}

function setVal(id, val) {
  const el = document.getElementById(id);
  if (el && val !== undefined && val !== null) el.value = val;
}

function getCheck(id) {
  const el = document.getElementById(id);
  return el ? el.checked : false;
}

function setCheck(id, val) {
  const el = document.getElementById(id);
  if (el) el.checked = Boolean(val);
}

function setDisplay(id, visible) {
  const el = document.getElementById(id);
  if (el) el.style.display = visible ? '' : 'none';
}

function escapeHtml(text) {
  if (!text) return '';
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function copySnippet(elementId) {
  const pre = document.getElementById(elementId);
  if (!pre) return;
  navigator.clipboard.writeText(pre.innerText).then(() => {
    showToast('Code snippet copied to clipboard!', 'success');
  }).catch(() => {
    showToast('Could not copy to clipboard', 'danger');
  });
}

function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  
  let iconClass = 'fa-circle-info';
  if (type === 'success') iconClass = 'fa-circle-check text-green';
  if (type === 'danger') iconClass = 'fa-triangle-exclamation text-rose';
  if (type === 'warning') iconClass = 'fa-circle-exclamation text-amber';

  toast.innerHTML = `<i class="fa-solid ${iconClass}"></i> <span>${message}</span>`;
  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transition = 'opacity 0.3s ease';
    setTimeout(() => toast.remove(), 300);
  }, 4000);
}



/* ==========================================================================
   12. FIREBASE REALTIME DATABASE INTEGRATION (TWO-WAY HARDWARE TELEMETRY)
   ========================================================================== */
function syncDisplayToFirebase(customPayload = null) {
  if (window.RCEFirebaseService && window.RCEFirebaseService.isInitialized) {
    const payload = customPayload || collectDisplayFormData();
    window.RCEFirebaseService.saveDisplaySettings({
      ...payload,
      senderId: window.__RCE_CLIENT_ID__
    }).catch(err => {
      console.debug('[Firebase] Display sync notice:', err);
    });
  }
}

function initFirebaseIntegration() {
  const pill = document.getElementById('firebaseStatusPill');
  const dot = document.getElementById('firebaseStatusDot');
  const label = document.getElementById('firebaseStatusLabel');
  const nodeBadge = document.getElementById('nodeStatusFirebaseBadge');
  const outdatedAlert = document.getElementById('sensorOutdatedAlert');
  const outdatedAge = document.getElementById('sensorOutdatedAge');
  const btnDismissOutdated = document.getElementById('btnDismissOutdatedAlert');

  btnDismissOutdated?.addEventListener('click', () => {
    if (outdatedAlert) outdatedAlert.style.display = 'none';
  });

  if (!window.RCEFirebaseService) {
    console.debug('[Firebase] RCEFirebaseService pending initialization.');
    return;
  }

  // 1. Connection State Listener
  window.RCEFirebaseService.onConnectionStateChange((conn) => {
    if (conn.connected) {
      if (dot) dot.className = 'firebase-status-dot online';
      if (label) label.textContent = 'FIREBASE: CONNECTED';
      if (pill) pill.title = `Firebase Realtime Database Connected (${conn.databaseUrl || 'Singapore'})`;
      if (nodeBadge) {
        nodeBadge.className = 'item-badge online';
        nodeBadge.innerHTML = '<i class="fa-solid fa-circle-check"></i> Connected (Singapore)';
      }
    } else if (conn.state === 'connecting') {
      if (dot) dot.className = 'firebase-status-dot';
      if (label) label.textContent = 'FIREBASE: CONNECTING';
      if (nodeBadge) {
        nodeBadge.className = 'item-badge simulated';
        nodeBadge.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Connecting...';
      }
    } else {
      if (dot) dot.className = 'firebase-status-dot offline';
      if (label) label.textContent = 'FIREBASE: OFFLINE';
      if (pill) pill.title = conn.error ? `Firebase Error: ${conn.error}` : 'Firebase Realtime Database Disconnected';
      if (nodeBadge) {
        nodeBadge.className = 'item-badge offline';
        nodeBadge.innerHTML = '<i class="fa-solid fa-circle-xmark"></i> Offline';
      }
    }
  });

  // 2. Realtime Sensor Telemetry Listener (/sensors/current)
  window.RCEFirebaseService.onSensorData((sensor) => {
    if (!sensor) {
      return;
    }

    // A. Live Temperature & Humidity from DHT22
    if (sensor.temperature !== null && !isNaN(sensor.temperature)) {
      const elValTemp = document.getElementById('valTemperature');
      if (elValTemp) elValTemp.textContent = sensor.temperature.toFixed(1);
      const miniTemp = document.getElementById('miniLedTemp');
      if (miniTemp) miniTemp.textContent = `${sensor.temperature.toFixed(1)}°C`;
      const fullTemp = document.getElementById('ledValTemp');
      if (fullTemp) fullTemp.textContent = `${sensor.temperature.toFixed(1)}°C`;
      const espHistTemp = document.getElementById('esp32HistoryLiveTemp');
      if (espHistTemp) espHistTemp.textContent = `${sensor.temperature.toFixed(1)}°C`;
      const compPhysTemp = document.getElementById('compPhysTemp');
      if (compPhysTemp) compPhysTemp.textContent = `${sensor.temperature.toFixed(1)} °C`;
    }

    if (sensor.humidity !== null && !isNaN(sensor.humidity)) {
      const elValHum = document.getElementById('valHumidity');
      if (elValHum) elValHum.textContent = sensor.humidity.toFixed(1);
      const miniHum = document.getElementById('miniLedHum');
      if (miniHum) miniHum.textContent = `${sensor.humidity.toFixed(1)}%`;
      const fullHum = document.getElementById('ledValHum');
      if (fullHum) fullHum.textContent = `${sensor.humidity.toFixed(1)}%`;
      const espHistHum = document.getElementById('esp32HistoryLiveHum');
      if (espHistHum) espHistHum.textContent = `${sensor.humidity.toFixed(1)}%`;
      const compPhysHum = document.getElementById('compPhysHum');
      if (compPhysHum) compPhysHum.textContent = `${sensor.humidity.toFixed(1)} %`;
    }

    // B. Live Date and Time from DS3231 RTC Module
    if (sensor.time) {
      const elTime = document.getElementById('istLiveTime');
      const miniClock = document.getElementById('miniLedClock');
      const fullClock = document.getElementById('ledPreviewClock');
      if (elTime) elTime.textContent = sensor.time;
      if (miniClock) miniClock.textContent = sensor.time;
      if (fullClock) fullClock.textContent = sensor.time;
    }
    if (sensor.date) {
      const elDate = document.getElementById('istLiveDate');
      const miniDate = document.getElementById('miniLedDate');
      const fullDate = document.getElementById('ledPreviewDate');
      if (elDate) elDate.textContent = sensor.date.toUpperCase();
      if (miniDate) miniDate.textContent = sensor.date.toUpperCase();
      if (fullDate) fullDate.textContent = sensor.date.toUpperCase();
    }

    // C. Source Badges & Time Source Tracking
    const tagTempSource = document.getElementById('tempSourceTag');
    const tagHumSource = document.getElementById('humSourceTag');
    if (tagTempSource) {
      tagTempSource.className = 'source-tag';
      tagTempSource.style.background = 'rgba(16, 185, 129, 0.15)';
      tagTempSource.style.color = '#10B981';
      tagTempSource.textContent = 'FIREBASE DHT22';
    }
    if (tagHumSource) {
      tagHumSource.className = 'source-tag';
      tagHumSource.style.background = 'rgba(16, 185, 129, 0.15)';
      tagHumSource.style.color = '#10B981';
      tagHumSource.textContent = 'FIREBASE DHT22';
    }

    const clockBadge = document.getElementById('istClockSourceBadge');
    if (clockBadge) {
      clockBadge.textContent = 'ESP32 DS3231 (FIREBASE)';
      clockBadge.title = 'Date and Time Synchronized with Hardware DS3231 RTC Module via Firebase';
      clockBadge.style.background = 'rgba(16, 185, 129, 0.2)';
      clockBadge.style.color = '#10B981';
      clockBadge.style.borderColor = '#10B981';
    }

    const espHistTimeSource = document.getElementById('esp32HistoryTimeSource');
    const espHistTimeNote = document.getElementById('esp32HistoryTimeNote');
    if (espHistTimeSource) {
      espHistTimeSource.textContent = 'ESP32 DS3231 RTC Module';
      espHistTimeSource.style.color = '#10B981';
    }
    if (espHistTimeNote) {
      espHistTimeNote.textContent = 'Hardware RTC synchronized via Firebase';
    }

    const espHistConnBadge = document.getElementById('esp32HistoryConnBadge');
    const espHistConnState = document.getElementById('esp32HistoryConnState');
    if (espHistConnBadge) {
      espHistConnBadge.style.background = 'rgba(16, 185, 129, 0.15)';
      espHistConnBadge.style.color = '#10B981';
      espHistConnBadge.style.borderColor = '#10B981';
      espHistConnBadge.innerHTML = '<i class="fa-solid fa-circle-check"></i> Physical Online (Firebase)';
    }
    if (espHistConnState) {
      espHistConnState.style.color = '#10B981';
      espHistConnState.innerHTML = '<i class="fa-solid fa-circle-check"></i> Connected via Firebase RTDB';
    }

    // D. Update Timestamps
    const timeFormatted = sensor.ageSeconds <= 5 ? 'Just now' : `${sensor.ageSeconds}s ago`;
    const elTempUpdate = document.getElementById('tempUpdateTime');
    const statusLastHeard = document.getElementById('statusLastHeard');
    const espHistLastHeard = document.getElementById('esp32HistoryLastHeard');
    if (elTempUpdate) elTempUpdate.textContent = timeFormatted;
    if (statusLastHeard) statusLastHeard.textContent = timeFormatted;
    if (espHistLastHeard) espHistLastHeard.textContent = `Last telemetry: ${timeFormatted}`;

    // E. Outdated Warning Banner Check
    if (sensor.isOutdated) {
      if (outdatedAlert) outdatedAlert.style.display = 'flex';
      if (outdatedAge) {
        const mins = Math.max(5, Math.round(sensor.ageSeconds / 60));
        outdatedAge.textContent = `${mins} minutes ago`;
      }
    } else {
      if (outdatedAlert) outdatedAlert.style.display = 'none';
    }
  });

  // 3. Live Display Settings Listener from Firebase (Instant Cross-Device Sync)
  window.RCEFirebaseService.onDisplayData((disp) => {
    if (!disp) return;
    if (disp.senderId && disp.senderId === window.__RCE_CLIENT_ID__) {
      return; // Ignore local echo from this device
    }
    applyRemoteDisplaySync(disp);
  });

  // 4. Live Theme Preset Listener from Firebase (Instant Cross-Device Theme Sync)
  window.RCEFirebaseService.onThemeData((thm) => {
    if (!thm) return;
    if (thm.senderId && thm.senderId === window.__RCE_CLIENT_ID__) {
      return; // Ignore local echo from this device
    }
    // Strictly ignore initial historical snapshot so Firebase never overrides current theme on load
    if (thm.updatedAt && thm.updatedAt < window.__PAGE_LOAD_TIMESTAMP__) {
      return;
    }
    if (thm.presetId === 'custom') {
      fetch('/api/theme').then(r => r.json()).then(d => {
        if (d && d.theme) applyThemeObject(d.theme);
      }).catch(() => {});
      return;
    }
    if (thm.presetId && thm.presetId !== document.body.getAttribute('data-theme')) {
      applyThemePreset(thm.presetId, false);
      showToast(`Theme synchronized to "${thm.presetId.replace('_', ' ').toUpperCase()}" from another device`, 'info');
    }
  });

  // Initialize Firebase connection
  window.RCEFirebaseService.init().catch(err => {
    console.debug('[Firebase] Service initialization handled:', err);
  });
}

/* ==========================================================================
   FIREBASE REALTIME DATABASE LIVE TELEMETRY & 5-SECOND POLLING
   ========================================================================== */
async function fetchFirebaseLatest() {
  const alertBanner = document.getElementById('systemAlertBanner');
  const alertText = document.getElementById('systemAlertText');
  const alertIcon = document.getElementById('systemAlertIcon');
  const pill = document.getElementById('firebaseStatusPill');
  const dot = document.getElementById('firebaseStatusDot');
  const label = document.getElementById('firebaseStatusLabel');
  const elValTemp = document.getElementById('valTemperature');
  const elValHum = document.getElementById('valHumidity');
  const tagTempSource = document.getElementById('tempSourceTag');
  const tagHumSource = document.getElementById('humSourceTag');
  const elTempUpdate = document.getElementById('tempUpdateTime');
  const nodeBadge = document.getElementById('nodeStatusFirebaseBadge');

  let data = null;
  let fetchError = null;

  // 1. Direct fetch attempt to Firebase Realtime Database (/sensor/latest.json)
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4500);
    const res = await fetch(FIREBASE_RTDB_CONFIG.latestURL, {
      signal: controller.signal,
      cache: 'no-store'
    });
    clearTimeout(timeoutId);
    if (res.ok) {
      data = await res.json();
    } else {
      throw new Error(`HTTP ${res.status}`);
    }
  } catch (directErr) {
    // 2. Fallback to server proxy (/api/firebase/sensor/latest)
    try {
      const res = await fetch(FIREBASE_RTDB_CONFIG.proxyLatestURL, { cache: 'no-store' });
      if (res.ok) {
        data = await res.json();
      } else {
        throw new Error(`Proxy HTTP ${res.status}`);
      }
    } catch (proxyErr) {
      fetchError = directErr.message || proxyErr.message || 'Firebase unreachable';
    }
  }

  // Requirement 4: Show error message if Firebase cannot be reached
  if (!data || fetchError) {
    AppState.firebaseLiveConnected = false;

    if (alertBanner) {
      alertBanner.style.display = 'flex';
      alertBanner.classList.add('firebase-unreachable-banner');
      alertBanner.style.background = 'rgba(239, 68, 68, 0.15)';
      alertBanner.style.borderColor = '#EF4444';
      alertBanner.style.color = '#FCA5A5';
      if (alertIcon) {
        alertIcon.className = 'fa-solid fa-triangle-exclamation';
        alertIcon.style.color = '#EF4444';
      }
      if (alertText) {
        alertText.innerHTML = '<strong>Firebase Realtime Database Unreachable:</strong> Failed to connect to <span style="font-family: monospace;">https://rce-smart-campus-default-rtdb.asia-southeast1.firebasedatabase.app</span>. Retrying in 5 seconds...';
      }
    }

    if (dot) dot.className = 'firebase-status-dot offline';
    if (label) label.textContent = 'FIREBASE: UNREACHABLE';
    if (pill) pill.title = `Firebase Connection Error: ${fetchError || 'Could not reach server'}`;

    if (nodeBadge) {
      nodeBadge.className = 'item-badge offline';
      nodeBadge.innerHTML = '<i class="fa-solid fa-circle-xmark"></i> Unreachable';
    }

    if (tagTempSource) {
      tagTempSource.className = 'source-tag offline';
      tagTempSource.textContent = 'FIREBASE OFFLINE';
    }
    if (tagHumSource) {
      tagHumSource.className = 'source-tag offline';
      tagHumSource.textContent = 'FIREBASE OFFLINE';
    }
    return;
  }

  // Connection succeeded
  AppState.firebaseLiveConnected = true;
  AppState.lastFirebaseSensor = data;

  // Clear / hide unreachable error banner if active or demo banner
  if (alertBanner) {
    if (alertBanner.classList.contains('firebase-unreachable-banner')) {
      alertBanner.style.display = 'none';
      alertBanner.classList.remove('firebase-unreachable-banner');
    } else if (alertText && alertText.textContent.includes('Demo Mode')) {
      alertBanner.style.display = 'none';
    }
  }

  // Update status indicators
  if (dot) dot.className = 'firebase-status-dot online';
  if (label) label.textContent = 'FIREBASE: LIVE CONNECTED';
  if (pill) pill.title = 'Firebase Realtime Database: Connected & Live Streaming';

  if (nodeBadge) {
    nodeBadge.className = 'item-badge online';
    nodeBadge.innerHTML = '<i class="fa-solid fa-circle-check"></i> Connected (Live)';
  }

  // Requirement 1: Show temp and humidity in the dashboard cards
  const tempVal = typeof data.temp === 'number' ? data.temp : parseFloat(data.temp);
  const humVal = typeof data.humidity === 'number' ? data.humidity : parseFloat(data.humidity);

  if (elValTemp && !isNaN(tempVal)) {
    elValTemp.textContent = tempVal.toFixed(1);
  }
  if (elValHum && !isNaN(humVal)) {
    elValHum.textContent = humVal.toFixed(1);
  }

  // Source badges
  if (tagTempSource) {
    tagTempSource.className = 'source-tag';
    tagTempSource.style.background = 'rgba(16, 185, 129, 0.15)';
    tagTempSource.style.color = '#10B981';
    tagTempSource.textContent = 'FIREBASE RTDB';
  }
  if (tagHumSource) {
    tagHumSource.className = 'source-tag';
    tagHumSource.style.background = 'rgba(16, 185, 129, 0.15)';
    tagHumSource.style.color = '#10B981';
    tagHumSource.textContent = 'FIREBASE RTDB';
  }

  // Requirement 2: Show the last update time (convert ts from seconds to a date/time)
  if (data.ts !== undefined && data.ts !== null) {
    const tsSec = Number(data.ts);
    const tsMs = (tsSec > 1e11) ? tsSec : tsSec * 1000;
    const updateDate = new Date(tsMs);

    if (!isNaN(updateDate.getTime())) {
      const dateStr = updateDate.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric'
      });
      const timeStr = updateDate.toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true
      });
      const fullDateTime = `${dateStr}, ${timeStr}`;

      if (elTempUpdate) {
        elTempUpdate.textContent = fullDateTime;
        elTempUpdate.title = `Hardware Sensor Timestamp: ${updateDate.toISOString()} (UNIX: ${tsSec})`;
      }

      const tempStatusText = document.getElementById('tempStatusText');
      if (tempStatusText) {
        tempStatusText.title = `Last Hardware Update: ${fullDateTime}`;
      }

      const statusLastHeard = document.getElementById('statusLastHeard');
      if (statusLastHeard) statusLastHeard.textContent = fullDateTime;

      const espHistLastHeard = document.getElementById('esp32HistoryLastHeard');
      if (espHistLastHeard) espHistLastHeard.textContent = `Last telemetry: ${fullDateTime}`;
    }
  }

  // Keep miniature displays, preview screen, and hardware cards in sync
  if (!isNaN(tempVal)) {
    const miniTemp = document.getElementById('miniLedTemp');
    if (miniTemp) miniTemp.textContent = `${tempVal.toFixed(1)}°C`;
    const fullTemp = document.getElementById('ledValTemp');
    if (fullTemp) fullTemp.textContent = `${tempVal.toFixed(1)}°C`;
    const compPhysTemp = document.getElementById('compPhysTemp');
    if (compPhysTemp) compPhysTemp.textContent = `${tempVal.toFixed(1)} °C`;
    const espLiveTemp = document.getElementById('esp32HistoryLiveTemp');
    if (espLiveTemp) espLiveTemp.textContent = `${tempVal.toFixed(1)}°C`;
  }

  if (!isNaN(humVal)) {
    const miniHum = document.getElementById('miniLedHum');
    if (miniHum) miniHum.textContent = `${humVal.toFixed(1)}%`;
    const fullHum = document.getElementById('ledValHum');
    if (fullHum) fullHum.textContent = `${humVal.toFixed(1)}%`;
    const compPhysHum = document.getElementById('compPhysHum');
    if (compPhysHum) compPhysHum.textContent = `${humVal.toFixed(1)} %`;
    const espLiveHum = document.getElementById('esp32HistoryLiveHum');
    if (espLiveHum) espLiveHum.textContent = `${humVal.toFixed(1)}%`;
  }

  // RSSI / Wi-Fi Signal
  if (data.rssi !== undefined && data.rssi !== null) {
    const espDevId = document.getElementById('esp32HistoryDevId');
    if (espDevId) espDevId.textContent = `Device: ESP32-RCE-01 • RSSI: ${data.rssi} dBm`;
    const wifiRssi = document.getElementById('espWifiRssi');
    if (wifiRssi) wifiRssi.textContent = `${data.rssi} dBm`;
  }

  const espHistConnBadge = document.getElementById('esp32HistoryConnBadge');
  if (espHistConnBadge) {
    espHistConnBadge.style.background = 'rgba(16, 185, 129, 0.15)';
    espHistConnBadge.style.color = '#10B981';
    espHistConnBadge.style.borderColor = '#10B981';
    espHistConnBadge.innerHTML = '<i class="fa-solid fa-circle-check"></i> Physical Online (Firebase)';
  }

  const espHistConnState = document.getElementById('esp32HistoryConnState');
  if (espHistConnState) {
    espHistConnState.style.color = '#10B981';
    espHistConnState.innerHTML = '<i class="fa-solid fa-circle-check"></i> Connected via Firebase RTDB';
  }
}

function initFirebaseLiveTelemetry() {
  // Immediate initial load
  fetchFirebaseLatest();

  // Requirement 1: Fetch /sensor/latest.json every 5 seconds
  if (AppState.firebasePollInterval) {
    clearInterval(AppState.firebasePollInterval);
  }
  AppState.firebasePollInterval = setInterval(fetchFirebaseLatest, 5000);

  // Periodic refresh of trend chart history from /readings.json (every 15 seconds)
  if (AppState.firebaseChartInterval) {
    clearInterval(AppState.firebaseChartInterval);
  }
  AppState.firebaseChartInterval = setInterval(() => {
    loadTrendChart();
  }, 15000);
}

/* ==========================================================================
   13. MULTI-LAPTOP / MULTI-DEVICE REAL-TIME STATE SYNCHRONIZATION
   ========================================================================== */
function initMultiLaptopSync() {
  let lastVer = null;
  let lastDispUpdated = null;
  let lastThmUpdated = null;
  let lastThmPreset = null;

  async function checkSync() {
    try {
      const res = await fetch('/api/sync-state');
      if (!res.ok) return;
      const data = await res.json();

      // 1. Sync Display Settings if modified by another device
      if (data.display && data.display.config) {
        const v = data.display.version;
        const u = data.display.updated_at;
        if (lastVer !== null && (v !== lastVer || u !== lastDispUpdated)) {
          // Automatically synchronize display parameters across all logged-in devices
          applyRemoteDisplaySync(data.display.config);
        }
        lastVer = v;
        lastDispUpdated = u;
      }

      // 2. Sync Theme if modified by another device
      if (data.theme) {
        const tu = data.theme.updated_at;
        const tp = data.theme.preset_id;
        // On initial check, seed tracking state without triggering theme mutations
        if (lastThmUpdated === null) {
          lastThmUpdated = tu;
          lastThmPreset = tp;
        } else if (tu !== lastThmUpdated) {
          // A genuinely new theme update occurred on the server!
          lastThmUpdated = tu;
          lastThmPreset = tp;
          if (tp === 'custom') {
            fetch('/api/theme').then(r => r.json()).then(d => {
              if (d && d.theme) applyThemeObject(d.theme);
            }).catch(() => {});
          } else if (tp && tp !== document.body.getAttribute('data-theme')) {
            applyThemePreset(tp, false); // false = do not re-broadcast
            showToast(`Theme updated to "${tp.replace('_', ' ').toUpperCase()}"`, 'info');
          }
        }
      }
    } catch (e) {
      // Background poll fail silent
    }
  }

  // Initial check and recurring 1.5s interval
  checkSync();
  setInterval(checkSync, 1500);
}
