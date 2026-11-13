/**
 * RCE Smart Campus — Weather Effects Manager
 * Orchestrates central WMO-to-theme mapping, smooth 1.2s cross-fades,
 * tab visibility pausing, and responsive lifecycle management.
 */

(function (window) {
  'use strict';

  class EffectsManager {
    constructor() {
      this.currentTheme = null;
      this.isForcedDemo = false;
      this.activeLayerIndex = 0; // 0 for layer A, 1 for layer B

      this.container = null;
      this.layerA = null;
      this.layerB = null;
      this.canvasEl = null;
      this.skyContainer = null;
      this.flashEl = null;
      this.heatShimmerEl = null;

      this.canvasRenderer = null;
      this.skyRenderer = null;
      this.audioManager = null;

      this.prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      this.init();
    }

    init() {
      this.createContainerElements();

      // Audio Manager
      if (window.WeatherAudioManager) {
        this.audioManager = new window.WeatherAudioManager();
      }

      // Sky DOM Renderer
      if (window.WeatherSkyRenderer) {
        this.skyRenderer = new window.WeatherSkyRenderer(
          this.skyContainer,
          this.flashEl,
          this.heatShimmerEl
        );
      }

      // Canvas Particle Renderer
      if (window.WeatherCanvasRenderer && !this.prefersReducedMotion) {
        this.canvasRenderer = new window.WeatherCanvasRenderer(
          this.canvasEl,
          () => {
            // Triggered on lightning strike
            if (this.skyRenderer) this.skyRenderer.triggerLightningFlash();
            if (this.audioManager) this.audioManager.triggerThunder();
          }
        );
      }

      // Tab visibility listener to pause render loops and audio
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
          if (this.canvasRenderer) this.canvasRenderer.stop();
          if (this.audioManager) this.audioManager.stopAll();
        } else {
          if (this.canvasRenderer && !this.prefersReducedMotion) {
            this.canvasRenderer.resume();
          }
          if (this.audioManager && this.currentTheme) {
            this.audioManager.setTheme(this.currentTheme);
          }
        }
      });

      // Reduced motion listener
      const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
      motionQuery.addEventListener('change', (e) => {
        this.prefersReducedMotion = e.matches;
        if (e.matches && this.canvasRenderer) {
          this.canvasRenderer.stop();
        } else if (!e.matches && this.canvasRenderer && this.currentTheme) {
          this.canvasRenderer.setTheme(this.currentTheme);
        }
      });

      // Only activate weather canvas visual effects when explicitly initiated in demo/simulator
      // to ensure the user's dashboard theme in Appearance & Themes is strictly respected.
    }

    createContainerElements() {
      this.container = document.createElement('div');
      this.container.id = 'weatherEffectsContainer';
      this.container.setAttribute('aria-hidden', 'true');

      // Two background layers for seamless cross-fading
      this.layerA = document.createElement('div');
      this.layerA.className = 'weather-bg-layer active';

      this.layerB = document.createElement('div');
      this.layerB.className = 'weather-bg-layer';

      // Sky DOM container
      this.skyContainer = document.createElement('div');
      this.skyContainer.id = 'weatherSkyContainer';

      // Canvas
      this.canvasEl = document.createElement('canvas');
      this.canvasEl.id = 'weatherCanvas';

      // Lightning Flash
      this.flashEl = document.createElement('div');
      this.flashEl.id = 'weatherLightningFlash';

      // Heat Shimmer
      this.heatShimmerEl = document.createElement('div');
      this.heatShimmerEl.id = 'weatherHeatShimmer';

      this.container.appendChild(this.layerA);
      this.container.appendChild(this.layerB);
      this.container.appendChild(this.skyContainer);
      this.container.appendChild(this.canvasEl);
      this.container.appendChild(this.flashEl);
      this.container.appendChild(this.heatShimmerEl);

      // Prepend to body so it stays behind everything
      document.body.insertBefore(this.container, document.body.firstChild);
    }

    // ------------------------------------------------------------------------
    // CENTRAL WEATHER MAPPING FUNCTION
    // ------------------------------------------------------------------------
    /**
     * Maps real weather API data to one of the 10 defined weather states.
     * @param {Object} data - Weather API payload from /api/weather
     * @returns {string} Theme key: "sunny" | "clear-night" | "cloudy" | "rain" |
     *                    "monsoon" | "thunderstorm" | "windy" | "snow" | "fog" | "heatwave"
     */
    getWeatherTheme(data) {
      if (!data) return 'sunny';

      const code = Number(data.weather_code !== undefined && data.weather_code !== null ? data.weather_code : 0);
      const isDay = data.is_day !== undefined ? (Number(data.is_day) === 1) : true;
      const temp = Number(data.reference_temperature || data.temperature || 28.0);
      const rainProb = Number(data.rain_probability || 0);
      const rainMm = Number(data.rain || data.precipitation || 0.0);
      const windSpeed = Number(data.wind_speed_10m || data.wind_speed || 0.0); // in m/s (or km/h converted)
      const cloudCover = Number(data.cloud_cover !== undefined ? data.cloud_cover : 40);

      // Rule 1: Thunderstorm
      // WMO 95: Thunderstorm, 96: with slight hail, 99: with heavy hail
      if (code === 95 || code === 96 || code === 99) {
        return 'thunderstorm';
      }

      // Rule 2: Heavy Rain / Monsoon
      // WMO 65: Heavy rain, 82: Violent rain showers, or rain >= 7 mm/h or very high probability
      if (code === 65 || code === 82 || rainMm >= 7.0 || (rainProb >= 85 && rainMm >= 4.0)) {
        return 'monsoon';
      }

      // Rule 3: Regular Rain & Drizzle
      // WMO 51-55: Drizzle, 61, 63: Rain, 80, 81: Rain showers
      if ((code >= 51 && code <= 65) || (code >= 80 && code <= 82) || rainMm > 0.2 || rainProb >= 60) {
        return 'rain';
      }

      // Rule 4: Snow & Freezing Precip
      // WMO 56, 57: Freezing drizzle, 66, 67: Freezing rain, 71-77: Snowfall, 85, 86: Snow showers
      if (code === 56 || code === 57 || code === 66 || code === 67 || (code >= 71 && code <= 77) || code === 85 || code === 86) {
        return 'snow';
      }

      // Rule 5: Fog & Mist
      // WMO 45, 48: Fog
      if (code === 45 || code === 48) {
        return 'fog';
      }

      // Rule 6: Extreme Heat / Heatwave
      // High ambient temperature (> 38°C) under clear conditions
      if (temp >= 38.0 && rainMm === 0 && rainProb < 30) {
        return 'heatwave';
      }

      // Rule 7: Windy
      // Wind speed above ~10 m/s (~36 km/h) with no active precipitation
      if (windSpeed >= 10.0 && rainMm === 0 && rainProb < 35) {
        return 'windy';
      }

      // Rule 8: Cloudy / Overcast
      // WMO 2: Partly cloudy, 3: Overcast, or cloud cover > 65%
      if (code === 3 || (code === 2 && cloudCover >= 65) || cloudCover >= 75) {
        return 'cloudy';
      }

      // Rule 9 & 10: Clear Sky (Night vs Day)
      if (!isDay) {
        return 'clear-night';
      }

      return 'sunny';
    }

    // ------------------------------------------------------------------------
    // TRANSITION & CROSS-FADE LOGIC
    // ------------------------------------------------------------------------
    applyTheme(theme, isDemo = false) {
      // STRICT LOCK: Ambient weather data must NEVER change dashboard background or themes.
      // Effects can ONLY activate if explicitly triggered by the user via the demo simulator.
      if (!isDemo) return;
      if (this.currentTheme === theme) return;

      const previousTheme = this.currentTheme;
      this.currentTheme = theme;
      this.isForcedDemo = true;
      document.body.classList.add('weather-effects-active');

      // Identify active and inactive layers for crossfade
      const currentLayer = this.activeLayerIndex === 0 ? this.layerA : this.layerB;
      const nextLayer = this.activeLayerIndex === 0 ? this.layerB : this.layerA;

      // Prepare next layer with target theme class
      this.clearThemeClasses(nextLayer);
      nextLayer.classList.add(`weather-theme-${theme}`);

      // Perform 1.2s smooth cross-fade
      nextLayer.classList.add('active');
      currentLayer.classList.remove('active');

      // Toggle active layer pointer
      this.activeLayerIndex = this.activeLayerIndex === 0 ? 1 : 0;

      // Update Sky Elements (sun, moon, clouds, fog)
      if (this.skyRenderer) {
        this.skyRenderer.setTheme(theme);
      }

      // Update Canvas Particles
      if (this.canvasRenderer && !this.prefersReducedMotion) {
        this.canvasRenderer.setTheme(theme);
      }

      // Update Ambient Audio
      if (this.audioManager) {
        this.audioManager.setTheme(theme);
      }

      // Update dashboard body attribute for style hooks
      document.body.setAttribute('data-weather-state', theme);

      // Dispatch custom event for external listeners
      window.dispatchEvent(
        new CustomEvent('weatherThemeChange', {
          detail: { theme, previousTheme, isDemo: this.isForcedDemo }
        })
      );
    }

    clearThemeClasses(element) {
      const themes = [
        'sunny', 'clear-night', 'cloudy', 'rain', 'monsoon',
        'thunderstorm', 'windy', 'snow', 'fog', 'heatwave'
      ];
      themes.forEach((t) => element.classList.remove(`weather-theme-${t}`));
    }

    updateWeather(weatherData) {
      // Disabled: Ambient weather data must NEVER alter the dashboard background or theme.
      return;
    }

    resetDemoToLive(weatherData) {
      this.isForcedDemo = false;
      this.currentTheme = null;
      document.body.classList.remove('weather-effects-active');
      document.body.removeAttribute('data-weather-state');
      this.clearThemeClasses(this.layerA);
      this.clearThemeClasses(this.layerB);
      this.layerA.classList.remove('active');
      this.layerB.classList.remove('active');
      if (this.canvasRenderer) this.canvasRenderer.stop();
      if (this.audioManager) this.audioManager.stopAll();
    }

    toggleAudio() {
      if (this.audioManager) {
        return this.audioManager.toggle();
      }
      return false;
    }

    dispose() {
      if (this.canvasRenderer) this.canvasRenderer.stop();
      if (this.audioManager) this.audioManager.stopAll();
      if (this.container && this.container.parentNode) {
        this.container.parentNode.removeChild(this.container);
      }
      document.body.classList.remove('weather-effects-active');
    }
  }

  // Instantiate singleton on DOM load or immediately if ready
  function initWeatherEffects() {
    if (!window.WeatherEffects) {
      window.WeatherEffects = new EffectsManager();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initWeatherEffects);
  } else {
    initWeatherEffects();
  }
})(window);
