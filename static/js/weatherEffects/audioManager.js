/**
 * RCE Smart Campus — Weather Procedural Audio Manager
 * Generates ambient rain patter and distant thunder using Web Audio API synthesis.
 * Self-contained, zero-dependency, and strictly muted by default.
 */

(function (window) {
  'use strict';

  class WeatherAudioManager {
    constructor() {
      this.audioCtx = null;
      this.isEnabled = false;
      this.currentTheme = null;

      // Audio Nodes
      this.rainGain = null;
      this.rainNoiseNode = null;
      this.thunderGain = null;

      this.initContext = this.initContext.bind(this);
    }

    initContext() {
      if (!this.audioCtx) {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (AudioContext) {
          this.audioCtx = new AudioContext();
        }
      }
      if (this.audioCtx && this.audioCtx.state === 'suspended') {
        this.audioCtx.resume();
      }
    }

    toggle() {
      this.isEnabled = !this.isEnabled;
      if (this.isEnabled) {
        this.initContext();
        this.applyThemeAudio(this.currentTheme);
      } else {
        this.stopAll();
      }
      return this.isEnabled;
    }

    setTheme(theme) {
      this.currentTheme = theme;
      if (this.isEnabled) {
        this.applyThemeAudio(theme);
      }
    }

    applyThemeAudio(theme) {
      if (!this.isEnabled || !this.audioCtx) return;

      const isRain = theme === 'rain';
      const isHeavy = theme === 'monsoon' || theme === 'thunderstorm';

      if (isRain || isHeavy) {
        this.startRainSound(isHeavy ? 0.35 : 0.18, isHeavy);
      } else {
        this.stopRainSound();
      }
    }

    // ------------------------------------------------------------------------
    // PROCEDURAL RAIN SOUND (BROWN/PINK NOISE FILTER)
    // ------------------------------------------------------------------------
    startRainSound(targetVolume, isHeavy) {
      if (!this.audioCtx) return;

      if (!this.rainNoiseNode) {
        // Generate 3 seconds of looping pink-like noise buffer
        const bufferSize = this.audioCtx.sampleRate * 3;
        const noiseBuffer = this.audioCtx.createBuffer(1, bufferSize, this.audioCtx.sampleRate);
        const output = noiseBuffer.getChannelData(0);

        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        for (let i = 0; i < bufferSize; i++) {
          const white = Math.random() * 2 - 1;
          b0 = 0.99886 * b0 + white * 0.0555179;
          b1 = 0.99332 * b1 + white * 0.0750759;
          b2 = 0.96900 * b2 + white * 0.1538520;
          b3 = 0.86650 * b3 + white * 0.3104856;
          b4 = 0.55000 * b4 + white * 0.5329522;
          b5 = -0.7616 * b5 - white * 0.0168980;
          output[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.06;
          b6 = white * 0.115926;
        }

        const whiteNoise = this.audioCtx.createBufferSource();
        whiteNoise.buffer = noiseBuffer;
        whiteNoise.loop = true;

        // Bandpass Filter to emulate rain drops hitting roof/ground
        const filter = this.audioCtx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = isHeavy ? 1800 : 1200;

        this.rainGain = this.audioCtx.createGain();
        this.rainGain.gain.setValueAtTime(0.001, this.audioCtx.currentTime);

        whiteNoise.connect(filter);
        filter.connect(this.rainGain);
        this.rainGain.connect(this.audioCtx.destination);

        whiteNoise.start();
        this.rainNoiseNode = whiteNoise;
      }

      // Smooth fade-in
      if (this.rainGain) {
        this.rainGain.gain.cancelScheduledValues(this.audioCtx.currentTime);
        this.rainGain.gain.linearRampToValueAtTime(targetVolume, this.audioCtx.currentTime + 1.2);
      }
    }

    stopRainSound() {
      if (this.rainGain && this.audioCtx) {
        this.rainGain.gain.cancelScheduledValues(this.audioCtx.currentTime);
        this.rainGain.gain.linearRampToValueAtTime(0.0001, this.audioCtx.currentTime + 0.8);
        setTimeout(() => {
          if (this.rainNoiseNode) {
            try { this.rainNoiseNode.stop(); } catch (e) {}
            this.rainNoiseNode.disconnect();
            this.rainNoiseNode = null;
            this.rainGain = null;
          }
        }, 900);
      }
    }

    // ------------------------------------------------------------------------
    // PROCEDURAL THUNDER RUMBLE
    // ------------------------------------------------------------------------
    triggerThunder() {
      if (!this.isEnabled || !this.audioCtx) return;

      const now = this.audioCtx.currentTime;

      // Deep oscillating noise burst
      const bufferSize = this.audioCtx.sampleRate * 2.5;
      const noiseBuffer = this.audioCtx.createBuffer(1, bufferSize, this.audioCtx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * 0.8;
      }

      const noise = this.audioCtx.createBufferSource();
      noise.buffer = noiseBuffer;

      const filter = this.audioCtx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(260, now);
      filter.frequency.exponentialRampToValueAtTime(80, now + 2.0);

      const thunderGain = this.audioCtx.createGain();
      thunderGain.gain.setValueAtTime(0.01, now);
      thunderGain.gain.linearRampToValueAtTime(0.4, now + 0.15); // Initial crash
      thunderGain.gain.exponentialRampToValueAtTime(0.001, now + 2.4); // Long low rumble

      noise.connect(filter);
      filter.connect(thunderGain);
      thunderGain.connect(this.audioCtx.destination);

      noise.start(now);
      noise.stop(now + 2.5);
    }

    stopAll() {
      this.stopRainSound();
    }
  }

  window.WeatherAudioManager = WeatherAudioManager;
})(window);
