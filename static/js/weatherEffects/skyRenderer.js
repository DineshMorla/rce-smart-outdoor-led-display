/**
 * RCE Smart Campus — Weather Sky DOM Renderer
 * Manages celestial bodies (animated sun, glowing moon), parallax cloud banks,
 * fog mist sheets, heat-haze shimmer, and lightning screen flashes.
 */

(function (window) {
  'use strict';

  class SkyRenderer {
    constructor(skyContainerElement, flashElement, heatShimmerElement) {
      this.container = skyContainerElement;
      this.flashEl = flashElement;
      this.heatShimmerEl = heatShimmerElement;

      this.sunEl = null;
      this.moonEl = null;
      this.cloudsEl = null;
      this.fogSheet1 = null;
      this.fogSheet2 = null;

      this.createDOMElements();
    }

    createDOMElements() {
      // 1. Sun Element
      this.sunEl = document.createElement('div');
      this.sunEl.className = 'sky-sun-wrapper';
      this.sunEl.innerHTML = `
        <div class="sky-sun-rays"></div>
        <div class="sky-sun-core"></div>
      `;
      this.container.appendChild(this.sunEl);

      // 2. Moon Element
      this.moonEl = document.createElement('div');
      this.moonEl.className = 'sky-moon-wrapper';
      this.moonEl.innerHTML = `
        <div class="sky-moon-core">
          <div class="sky-moon-crater c1"></div>
          <div class="sky-moon-crater c2"></div>
          <div class="sky-moon-crater c3"></div>
        </div>
      `;
      this.container.appendChild(this.moonEl);

      // 3. Cloud Parallax Layers
      this.cloudsEl = document.createElement('div');
      this.cloudsEl.className = 'sky-clouds-container';
      this.cloudsEl.innerHTML = `
        <div class="cloud-layer cloud-layer-back"></div>
        <div class="cloud-layer cloud-layer-mid"></div>
        <div class="cloud-layer cloud-layer-front"></div>
      `;
      this.container.appendChild(this.cloudsEl);

      // 4. Fog Sheets
      this.fogSheet1 = document.createElement('div');
      this.fogSheet1.className = 'sky-fog-sheet sheet-1';
      this.container.appendChild(this.fogSheet1);

      this.fogSheet2 = document.createElement('div');
      this.fogSheet2.className = 'sky-fog-sheet sheet-2';
      this.container.appendChild(this.fogSheet2);
    }

    setTheme(theme) {
      // Reset all celestial visibility
      this.sunEl.classList.remove('visible');
      this.moonEl.classList.remove('visible');
      this.cloudsEl.classList.remove('visible');
      this.fogSheet1.classList.remove('visible');
      this.fogSheet2.classList.remove('visible');
      if (this.heatShimmerEl) this.heatShimmerEl.classList.remove('visible');

      switch (theme) {
        case 'sunny':
          this.sunEl.classList.add('visible');
          // Sunny has very faint drifting background clouds
          this.cloudsEl.classList.add('visible');
          this.cloudsEl.style.opacity = '0.35';
          break;

        case 'clear-night':
          this.moonEl.classList.add('visible');
          break;

        case 'cloudy':
          this.cloudsEl.classList.add('visible');
          this.cloudsEl.style.opacity = '0.9';
          break;

        case 'rain':
          this.cloudsEl.classList.add('visible');
          this.cloudsEl.style.opacity = '0.85';
          break;

        case 'monsoon':
        case 'thunderstorm':
          this.cloudsEl.classList.add('visible');
          this.cloudsEl.style.opacity = '1.0';
          break;

        case 'windy':
          this.cloudsEl.classList.add('visible');
          this.cloudsEl.style.opacity = '0.65';
          break;

        case 'snow':
          this.cloudsEl.classList.add('visible');
          this.cloudsEl.style.opacity = '0.7';
          break;

        case 'fog':
          this.fogSheet1.classList.add('visible');
          this.fogSheet2.classList.add('visible');
          this.cloudsEl.classList.add('visible');
          this.cloudsEl.style.opacity = '0.5';
          break;

        case 'heatwave':
          this.sunEl.classList.add('visible');
          if (this.heatShimmerEl) this.heatShimmerEl.classList.add('visible');
          break;

        default:
          break;
      }
    }

    triggerLightningFlash() {
      if (!this.flashEl) return;
      this.flashEl.classList.add('flash-active');

      // Random double-pulse or single pulse
      setTimeout(() => {
        this.flashEl.classList.remove('flash-active');
        if (Math.random() < 0.45) {
          setTimeout(() => {
            this.flashEl.classList.add('flash-active');
            setTimeout(() => {
              this.flashEl.classList.remove('flash-active');
            }, 60);
          }, 80);
        }
      }, 90);
    }
  }

  window.WeatherSkyRenderer = SkyRenderer;
})(window);
