/**
 * RCE Smart Campus — Weather Effects Demo & City Weather Switcher
 * Provides manual preset toggling for all 10 weather states and live city search.
 * Activated by floating toggle button or ?demo=true URL parameter.
 */

(function (window) {
  'use strict';

  class DemoSwitcher {
    constructor() {
      this.container = null;
      this.toggleBtn = null;
      this.dropdown = null;
      this.cityInput = null;
      this.activeTheme = null;

      this.init();
    }

    init() {
      this.createUI();
      this.bindEvents();

      // Check if ?demo=true is in URL -> auto open dropdown
      const urlParams = new URLSearchParams(window.location.search);
      if (urlParams.get('demo') === 'true' && this.dropdown) {
        this.dropdown.classList.add('active');
      }

      // Sync active state when theme changes
      window.addEventListener('weatherThemeChange', (e) => {
        this.activeTheme = e.detail.theme;
        this.updateActiveButton(e.detail.theme);
      });
    }

    createUI() {
      this.container = document.createElement('div');
      this.container.id = 'weatherDemoSwitcher';
      this.container.innerHTML = `
        <button type="button" class="demo-switcher-toggle" id="demoSwitcherToggle" aria-label="Toggle Weather Simulator">
          <i class="fa-solid fa-wand-magic-sparkles"></i>
          <span>Weather FX</span>
          <span class="demo-switcher-badge">DEMO</span>
        </button>

        <div class="demo-switcher-dropdown" id="demoSwitcherDropdown">
          <div class="demo-dropdown-header">
            <span class="demo-dropdown-title">
              <i class="fa-solid fa-cloud-bolt"></i>
              <span>Weather Simulator</span>
            </span>
            <button type="button" class="demo-live-badge" id="btnResetToLive" title="Restore live sensor & campus weather">
              <i class="fa-solid fa-satellite-dish"></i>
              <span>Live Campus</span>
            </button>
          </div>

          <!-- Real-Time City Search -->
          <div class="demo-city-search-box">
            <i class="fa-solid fa-magnifying-glass"></i>
            <input 
              type="text" 
              class="demo-city-search-input" 
              id="demoCitySearchInput" 
              placeholder="Search world city (e.g. London, Tokyo)..."
              autocomplete="off"
            >
            <button type="button" class="demo-city-search-btn" id="demoCitySearchBtn">Go</button>
          </div>

          <!-- 10 Preset Weather State Buttons -->
          <div class="demo-presets-grid">
            <button type="button" class="demo-preset-btn" data-theme="sunny">
              <i class="fa-solid fa-sun text-warning"></i>
              <span>1. Sunny Day</span>
            </button>

            <button type="button" class="demo-preset-btn" data-theme="clear-night">
              <i class="fa-solid fa-moon text-info"></i>
              <span>2. Clear Night</span>
            </button>

            <button type="button" class="demo-preset-btn" data-theme="cloudy">
              <i class="fa-solid fa-cloud"></i>
              <span>3. Overcast</span>
            </button>

            <button type="button" class="demo-preset-btn" data-theme="rain">
              <i class="fa-solid fa-cloud-rain text-primary"></i>
              <span>4. Rain</span>
            </button>

            <button type="button" class="demo-preset-btn" data-theme="monsoon">
              <i class="fa-solid fa-cloud-showers-heavy text-primary"></i>
              <span>5. Monsoon</span>
            </button>

            <button type="button" class="demo-preset-btn" data-theme="thunderstorm">
              <i class="fa-solid fa-bolt text-warning"></i>
              <span>6. Thunderstorm</span>
            </button>

            <button type="button" class="demo-preset-btn" data-theme="windy">
              <i class="fa-solid fa-wind text-info"></i>
              <span>7. Windy</span>
            </button>

            <button type="button" class="demo-preset-btn" data-theme="snow">
              <i class="fa-solid fa-snowflake"></i>
              <span>8. Snow</span>
            </button>

            <button type="button" class="demo-preset-btn" data-theme="fog">
              <i class="fa-solid fa-smog"></i>
              <span>9. Fog / Mist</span>
            </button>

            <button type="button" class="demo-preset-btn" data-theme="heatwave">
              <i class="fa-solid fa-temperature-arrow-up text-danger"></i>
              <span>10. Heatwave</span>
            </button>
          </div>
        </div>
      `;

      document.body.appendChild(this.container);

      this.toggleBtn = document.getElementById('demoSwitcherToggle');
      this.dropdown = document.getElementById('demoSwitcherDropdown');
      this.cityInput = document.getElementById('demoCitySearchInput');
    }

    bindEvents() {
      // Toggle dropdown open/close
      if (this.toggleBtn && this.dropdown) {
        this.toggleBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.dropdown.classList.toggle('active');
        });

        // Close when clicking outside
        document.addEventListener('click', (e) => {
          if (!this.container.contains(e.target)) {
            this.dropdown.classList.remove('active');
          }
        });
      }

      // Preset buttons click
      const presetButtons = this.container.querySelectorAll('.demo-preset-btn');
      presetButtons.forEach((btn) => {
        btn.addEventListener('click', () => {
          const theme = btn.getAttribute('data-theme');
          if (window.WeatherEffects && theme) {
            window.WeatherEffects.applyTheme(theme, true);
            this.updateActiveButton(theme);
            if (typeof window.showToast === 'function') {
              window.showToast(`Previewing: ${btn.textContent.trim()} weather state`, 'info');
            }
          }
        });
      });

      // Reset to Live Campus Weather
      const resetBtn = document.getElementById('btnResetToLive');
      if (resetBtn) {
        resetBtn.addEventListener('click', () => {
          if (window.WeatherEffects && window.AppState && window.AppState.lastWeather) {
            window.WeatherEffects.resetDemoToLive(window.AppState.lastWeather);
            this.updateActiveButton(window.WeatherEffects.currentTheme);
            if (typeof window.showToast === 'function') {
              window.showToast('Restored live campus telemetry & ambient effects', 'success');
            }
          }
        });
      }

      // City Search
      const searchBtn = document.getElementById('demoCitySearchBtn');
      if (searchBtn && this.cityInput) {
        const executeSearch = () => {
          const query = this.cityInput.value.trim();
          if (query) {
            this.searchAndApplyCityWeather(query);
          }
        };

        searchBtn.addEventListener('click', executeSearch);
        this.cityInput.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            executeSearch();
          }
        });
      }
    }

    updateActiveButton(theme) {
      if (!this.container) return;
      const presetButtons = this.container.querySelectorAll('.demo-preset-btn');
      presetButtons.forEach((btn) => {
        if (btn.getAttribute('data-theme') === theme) {
          btn.classList.add('active');
        } else {
          btn.classList.remove('active');
        }
      });
    }

    async searchAndApplyCityWeather(cityName) {
      if (typeof window.showToast === 'function') {
        window.showToast(`Searching live weather for ${cityName}...`, 'info');
      }

      try {
        // Direct Open-Meteo Geocoding
        const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cityName)}&count=1&language=en&format=json`;
        const geoRes = await fetch(geoUrl);
        if (!geoRes.ok) throw new Error('Geocoding service unavailable');
        const geoData = await geoRes.json();

        if (!geoData.results || geoData.results.length === 0) {
          if (typeof window.showToast === 'function') {
            window.showToast(`City "${cityName}" not found`, 'warning');
          }
          return;
        }

        const city = geoData.results[0];
        const lat = city.latitude;
        const lon = city.longitude;
        const resolvedName = `${city.name}, ${city.country || ''}`;

        // Fetch Open-Meteo Weather for target city
        const weatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,precipitation,rain,weather_code,surface_pressure,cloud_cover,wind_speed_10m,is_day&timezone=auto`;
        const weatherRes = await fetch(weatherUrl);
        if (!weatherRes.ok) throw new Error('Weather forecast unavailable for target coordinates');
        const wData = await weatherRes.json();

        const current = wData.current || {};
        const simulatedPayload = {
          weather_code: current.weather_code,
          is_day: current.is_day,
          reference_temperature: current.temperature_2m,
          precipitation: current.precipitation,
          rain: current.rain,
          wind_speed_10m: current.wind_speed_10m,
          cloud_cover: current.cloud_cover,
          location: resolvedName
        };

        if (window.WeatherEffects) {
          const targetTheme = window.WeatherEffects.getWeatherTheme(simulatedPayload);
          window.WeatherEffects.applyTheme(targetTheme, true);
          this.updateActiveButton(targetTheme);

          // Update header subtext to indicate searched city
          const campusSub = document.querySelector('.header-college-sub');
          if (campusSub) {
            campusSub.setAttribute('data-original-text', campusSub.getAttribute('data-original-text') || campusSub.textContent);
            campusSub.innerHTML = `<span style="color: #6EE7B7;"><i class="fa-solid fa-location-dot"></i> Live Weather: ${resolvedName} (${current.temperature_2m}°C, WMO ${current.weather_code})</span>`;
          }

          if (typeof window.showToast === 'function') {
            window.showToast(`Applied live weather for ${resolvedName} (${targetTheme.toUpperCase()})`, 'success');
          }
        }
      } catch (err) {
        console.error('City search weather error:', err);
        if (typeof window.showToast === 'function') {
          window.showToast(`Weather search failed: ${err.message}`, 'danger');
        }
      }
    }
  }

  // Initialize Demo Switcher
  function initDemoSwitcher() {
    if (!window.WeatherDemoSwitcher) {
      window.WeatherDemoSwitcher = new DemoSwitcher();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initDemoSwitcher);
  } else {
    initDemoSwitcher();
  }
})(window);
