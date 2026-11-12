/**
 * RCE Smart Campus — Weather Canvas Particle Renderer
 * High-performance, 60fps 2D Canvas engine for rain, snow, lightning, stars, and wind streaks.
 */

(function (window) {
  'use strict';

  class CanvasRenderer {
    constructor(canvasElement, onLightningStrike) {
      this.canvas = canvasElement;
      this.ctx = canvasElement.getContext('2d');
      this.onLightningStrike = onLightningStrike || function () {};

      this.width = 0;
      this.height = 0;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.isMobile = window.innerWidth < 768;

      this.activeTheme = null;
      this.animFrameId = null;
      this.isRunning = false;

      // Particle Collections
      this.raindrops = [];
      this.splashes = [];
      this.snowflakes = [];
      this.stars = [];
      this.shootingStars = [];
      this.windStreaks = [];
      this.windLeaves = [];

      // Lightning State
      this.lightningActive = false;
      this.lightningBolts = [];
      this.nextLightningTime = 0;

      this.resize = this.resize.bind(this);
      this.renderLoop = this.renderLoop.bind(this);

      this.resize();
      window.addEventListener('resize', this.resize, { passive: true });
    }

    resize() {
      const rect = this.canvas.parentElement.getBoundingClientRect();
      this.width = rect.width || window.innerWidth;
      this.height = rect.height || window.innerHeight;
      this.isMobile = this.width < 768;

      this.canvas.width = Math.floor(this.width * this.dpr);
      this.canvas.height = Math.floor(this.height * this.dpr);
      this.ctx.scale(this.dpr, this.dpr);

      // Re-init theme particles if running
      if (this.activeTheme) {
        this.initThemeParticles(this.activeTheme);
      }
    }

    setTheme(theme) {
      this.activeTheme = theme;
      this.initThemeParticles(theme);

      if (!this.isRunning) {
        this.isRunning = true;
        this.renderLoop();
      }
    }

    stop() {
      this.isRunning = false;
      if (this.animFrameId) {
        cancelAnimationFrame(this.animFrameId);
        this.animFrameId = null;
      }
      this.ctx.clearRect(0, 0, this.width, this.height);
    }

    resume() {
      if (!this.isRunning && this.activeTheme) {
        this.isRunning = true;
        this.renderLoop();
      }
    }

    // ------------------------------------------------------------------------
    // PARTICLE INITIALIZATION
    // ------------------------------------------------------------------------
    initThemeParticles(theme) {
      // Clear all pools
      this.raindrops = [];
      this.splashes = [];
      this.snowflakes = [];
      this.stars = [];
      this.shootingStars = [];
      this.windStreaks = [];
      this.windLeaves = [];
      this.lightningBolts = [];
      this.lightningActive = false;

      const factor = this.isMobile ? 0.45 : 1.0;

      switch (theme) {
        case 'rain': {
          const count = Math.floor(180 * factor);
          for (let i = 0; i < count; i++) {
            this.raindrops.push(this.createRaindrop(false));
          }
          break;
        }

        case 'monsoon': {
          const count = Math.floor(340 * factor);
          for (let i = 0; i < count; i++) {
            this.raindrops.push(this.createRaindrop(true));
          }
          this.scheduleLightning(5000, 12000);
          break;
        }

        case 'thunderstorm': {
          const count = Math.floor(380 * factor);
          for (let i = 0; i < count; i++) {
            this.raindrops.push(this.createRaindrop(true));
          }
          this.scheduleLightning(2500, 7000);
          break;
        }

        case 'snow': {
          const count = Math.floor(140 * factor);
          for (let i = 0; i < count; i++) {
            this.snowflakes.push(this.createSnowflake());
          }
          break;
        }

        case 'clear-night': {
          const count = Math.floor(160 * factor);
          for (let i = 0; i < count; i++) {
            this.stars.push(this.createStar());
          }
          break;
        }

        case 'windy': {
          const streakCount = Math.floor(45 * factor);
          for (let i = 0; i < streakCount; i++) {
            this.windStreaks.push(this.createWindStreak());
          }
          const leafCount = Math.floor(25 * factor);
          for (let i = 0; i < leafCount; i++) {
            this.windLeaves.push(this.createWindLeaf());
          }
          break;
        }

        case 'sunny': {
          // Sunny has subtle ambient dust motes / sunbeams on canvas
          const moteCount = Math.floor(25 * factor);
          for (let i = 0; i < moteCount; i++) {
            this.stars.push({
              x: Math.random() * this.width,
              y: Math.random() * this.height,
              radius: Math.random() * 2 + 1,
              alpha: Math.random() * 0.35 + 0.1,
              speedY: Math.random() * 0.3 + 0.1,
              speedX: (Math.random() - 0.5) * 0.2,
              isSunMote: true
            });
          }
          break;
        }

        default:
          break;
      }
    }

    // ------------------------------------------------------------------------
    // FACTORY METHODS
    // ------------------------------------------------------------------------
    createRaindrop(isHeavy) {
      const angle = isHeavy ? 0.25 : 0.08;
      const speed = isHeavy ? Math.random() * 12 + 18 : Math.random() * 8 + 10;
      const length = isHeavy ? Math.random() * 20 + 25 : Math.random() * 12 + 14;

      return {
        x: Math.random() * (this.width + 200) - 100,
        y: Math.random() * -this.height,
        length: length,
        speed: speed,
        angle: angle,
        thickness: isHeavy ? Math.random() * 1.4 + 1.1 : Math.random() * 0.8 + 0.7,
        alpha: Math.random() * 0.45 + 0.35,
        floorY: this.height - Math.random() * 60
      };
    }

    createSplash(x, y, isHeavy) {
      const count = isHeavy ? 4 : 2;
      for (let i = 0; i < count; i++) {
        this.splashes.push({
          x: x,
          y: y,
          radius: Math.random() * 2 + 1,
          maxRadius: Math.random() * (isHeavy ? 14 : 9) + 4,
          speedX: (Math.random() - 0.5) * (isHeavy ? 6 : 3),
          speedY: -Math.random() * (isHeavy ? 4 : 2) - 1,
          alpha: 0.7,
          life: 0,
          maxLife: Math.random() * 10 + 12
        });
      }
    }

    createSnowflake() {
      return {
        x: Math.random() * this.width,
        y: Math.random() * -this.height,
        radius: Math.random() * 2.8 + 1.2,
        speedY: Math.random() * 1.5 + 0.8,
        speedX: (Math.random() - 0.5) * 0.6,
        wobble: Math.random() * Math.PI * 2,
        wobbleSpeed: Math.random() * 0.03 + 0.015,
        alpha: Math.random() * 0.6 + 0.4
      };
    }

    createStar() {
      return {
        x: Math.random() * this.width,
        y: Math.random() * (this.height * 0.75),
        radius: Math.random() * 1.4 + 0.6,
        baseAlpha: Math.random() * 0.6 + 0.3,
        blinkSpeed: Math.random() * 0.04 + 0.015,
        phase: Math.random() * Math.PI * 2
      };
    }

    createShootingStar() {
      return {
        x: Math.random() * (this.width * 0.7) + 50,
        y: Math.random() * (this.height * 0.3) + 20,
        length: Math.random() * 80 + 70,
        speed: Math.random() * 12 + 16,
        angle: Math.PI / 4 + (Math.random() - 0.5) * 0.2,
        alpha: 1.0,
        life: 0,
        maxLife: 28
      };
    }

    createWindStreak() {
      return {
        x: -Math.random() * 400,
        y: Math.random() * this.height,
        length: Math.random() * 160 + 80,
        speed: Math.random() * 14 + 16,
        thickness: Math.random() * 1.6 + 0.8,
        alpha: Math.random() * 0.35 + 0.15
      };
    }

    createWindLeaf() {
      return {
        x: -50,
        y: Math.random() * this.height,
        size: Math.random() * 8 + 6,
        speedX: Math.random() * 9 + 8,
        speedY: Math.sin(Math.random() * 10) * 2 + 1,
        rotation: Math.random() * Math.PI * 2,
        rotationSpeed: (Math.random() - 0.5) * 0.12,
        alpha: Math.random() * 0.6 + 0.35,
        color: ['#b45309', '#d97706', '#92400e', '#78350f', '#065f46'][Math.floor(Math.random() * 5)]
      };
    }

    scheduleLightning(minMs, maxMs) {
      const delay = Math.random() * (maxMs - minMs) + minMs;
      this.nextLightningTime = performance.now() + delay;
    }

    triggerProceduralLightning() {
      const startX = Math.random() * (this.width * 0.7) + this.width * 0.15;
      const startY = 0;
      const bolt = [];

      let currentX = startX;
      let currentY = startY;
      const endY = this.height * (Math.random() * 0.4 + 0.5);

      bolt.push({ x: currentX, y: currentY });

      while (currentY < endY) {
        currentY += Math.random() * 25 + 15;
        currentX += (Math.random() - 0.5) * 45;
        bolt.push({ x: currentX, y: currentY });

        // Occasional branch fork
        if (Math.random() < 0.25) {
          const branch = [];
          let bX = currentX;
          let bY = currentY;
          for (let i = 0; i < 4; i++) {
            bY += Math.random() * 18 + 10;
            bX += (Math.random() - 0.3) * 35;
            branch.push({ x: bX, y: bY });
          }
          this.lightningBolts.push({ points: branch, alpha: 0.8, thickness: 1.2 });
        }
      }

      this.lightningBolts.push({ points: bolt, alpha: 1.0, thickness: 2.8 });
      this.lightningActive = true;

      // Notify manager for screen flash & sound trigger
      this.onLightningStrike();

      setTimeout(() => {
        this.lightningBolts = [];
        this.lightningActive = false;
      }, 160);
    }

    // ------------------------------------------------------------------------
    // MAIN ANIMATION LOOP
    // ------------------------------------------------------------------------
    renderLoop() {
      if (!this.isRunning) return;

      this.ctx.clearRect(0, 0, this.width, this.height);

      const now = performance.now();

      // 1. Rain & Monsoon
      if (this.raindrops.length > 0) {
        this.renderRain();
      }

      // 2. Splashes
      if (this.splashes.length > 0) {
        this.renderSplashes();
      }

      // 3. Snow
      if (this.snowflakes.length > 0) {
        this.renderSnow();
      }

      // 4. Stars & Night Sky
      if (this.stars.length > 0) {
        this.renderStars();
      }

      // 5. Shooting Stars
      if (this.activeTheme === 'clear-night') {
        if (Math.random() < 0.004 && this.shootingStars.length === 0) {
          this.shootingStars.push(this.createShootingStar());
        }
        this.renderShootingStars();
      }

      // 6. Wind & Leaves
      if (this.windStreaks.length > 0 || this.windLeaves.length > 0) {
        this.renderWind();
      }

      // 7. Lightning Bolts
      if (this.activeTheme === 'thunderstorm' || this.activeTheme === 'monsoon') {
        if (now >= this.nextLightningTime) {
          this.triggerProceduralLightning();
          const isThunderstorm = this.activeTheme === 'thunderstorm';
          this.scheduleLightning(isThunderstorm ? 2500 : 6000, isThunderstorm ? 7500 : 14000);
        }
        if (this.lightningBolts.length > 0) {
          this.renderLightning();
        }
      }

      this.animFrameId = requestAnimationFrame(this.renderLoop);
    }

    // ------------------------------------------------------------------------
    // INDIVIDUAL RENDERERS
    // ------------------------------------------------------------------------
    renderRain() {
      this.ctx.save();
      const isMonsoon = this.activeTheme === 'monsoon' || this.activeTheme === 'thunderstorm';

      for (let i = 0; i < this.raindrops.length; i++) {
        const drop = this.raindrops[i];

        drop.x += Math.sin(drop.angle) * drop.speed;
        drop.y += Math.cos(drop.angle) * drop.speed;

        this.ctx.strokeStyle = isMonsoon
          ? `rgba(203, 213, 225, ${drop.alpha * 0.95})`
          : `rgba(186, 230, 253, ${drop.alpha})`;
        this.ctx.lineWidth = drop.thickness;
        this.ctx.lineCap = 'round';

        this.ctx.beginPath();
        this.ctx.moveTo(drop.x, drop.y);
        this.ctx.lineTo(
          drop.x + Math.sin(drop.angle) * drop.length,
          drop.y + Math.cos(drop.angle) * drop.length
        );
        this.ctx.stroke();

        // Floor collision -> trigger splash
        if (drop.y >= drop.floorY) {
          if (Math.random() < 0.45) {
            this.createSplash(drop.x, drop.floorY, isMonsoon);
          }
          // Reset drop to top
          drop.x = Math.random() * (this.width + 200) - 100;
          drop.y = -drop.length - Math.random() * 50;
        }

        // Out of horizontal bounds
        if (drop.x > this.width + 100) {
          drop.x = -50;
        }
      }
      this.ctx.restore();
    }

    renderSplashes() {
      this.ctx.save();
      for (let i = this.splashes.length - 1; i >= 0; i--) {
        const sp = this.splashes[i];
        sp.x += sp.speedX;
        sp.y += sp.speedY;
        sp.speedY += 0.35; // Gravity
        sp.life++;
        sp.alpha = Math.max(0, 1 - sp.life / sp.maxLife);

        this.ctx.fillStyle = `rgba(186, 230, 253, ${sp.alpha * 0.7})`;
        this.ctx.beginPath();
        this.ctx.arc(sp.x, sp.y, sp.radius, 0, Math.PI * 2);
        this.ctx.fill();

        if (sp.life >= sp.maxLife) {
          this.splashes.splice(i, 1);
        }
      }
      this.ctx.restore();
    }

    renderSnow() {
      this.ctx.save();
      for (let i = 0; i < this.snowflakes.length; i++) {
        const f = this.snowflakes[i];

        f.wobble += f.wobbleSpeed;
        f.x += Math.sin(f.wobble) * 1.1 + f.speedX;
        f.y += f.speedY;

        this.ctx.fillStyle = `rgba(255, 255, 255, ${f.alpha})`;
        this.ctx.beginPath();
        this.ctx.arc(f.x, f.y, f.radius, 0, Math.PI * 2);
        this.ctx.fill();

        if (f.y > this.height + 10) {
          f.y = -10;
          f.x = Math.random() * this.width;
        }
        if (f.x > this.width + 10) f.x = -10;
        if (f.x < -10) f.x = this.width + 10;
      }
      this.ctx.restore();
    }

    renderStars() {
      this.ctx.save();
      for (let i = 0; i < this.stars.length; i++) {
        const s = this.stars[i];

        if (s.isSunMote) {
          // Subtle drifting sun dust mote
          s.y += s.speedY;
          s.x += s.speedX;
          if (s.y > this.height) s.y = -10;
          if (s.x > this.width) s.x = 0;
          if (s.x < 0) s.x = this.width;

          this.ctx.fillStyle = `rgba(254, 240, 138, ${s.alpha})`;
          this.ctx.beginPath();
          this.ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
          this.ctx.fill();
        } else {
          // Night sky twinkling star
          s.phase += s.blinkSpeed;
          const dynamicAlpha = s.baseAlpha * (0.55 + 0.45 * Math.sin(s.phase));

          this.ctx.fillStyle = `rgba(248, 250, 252, ${Math.max(0.1, dynamicAlpha)})`;
          this.ctx.shadowBlur = s.radius * 3;
          this.ctx.shadowColor = 'rgba(224, 231, 255, 0.8)';
          this.ctx.beginPath();
          this.ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
          this.ctx.fill();
        }
      }
      this.ctx.restore();
    }

    renderShootingStars() {
      this.ctx.save();
      for (let i = this.shootingStars.length - 1; i >= 0; i--) {
        const ss = this.shootingStars[i];

        ss.x += Math.cos(ss.angle) * ss.speed;
        ss.y += Math.sin(ss.angle) * ss.speed;
        ss.life++;
        ss.alpha = Math.max(0, 1 - ss.life / ss.maxLife);

        const tailX = ss.x - Math.cos(ss.angle) * ss.length;
        const tailY = ss.y - Math.sin(ss.angle) * ss.length;

        const grad = this.ctx.createLinearGradient(tailX, tailY, ss.x, ss.y);
        grad.addColorStop(0, 'rgba(255, 255, 255, 0)');
        grad.addColorStop(1, `rgba(255, 255, 255, ${ss.alpha})`);

        this.ctx.strokeStyle = grad;
        this.ctx.lineWidth = 2.0;
        this.ctx.beginPath();
        this.ctx.moveTo(tailX, tailY);
        this.ctx.lineTo(ss.x, ss.y);
        this.ctx.stroke();

        if (ss.life >= ss.maxLife) {
          this.shootingStars.splice(i, 1);
        }
      }
      this.ctx.restore();
    }

    renderWind() {
      this.ctx.save();

      // 1. Wind speed streaks
      for (let i = 0; i < this.windStreaks.length; i++) {
        const w = this.windStreaks[i];
        w.x += w.speed;

        const grad = this.ctx.createLinearGradient(w.x - w.length, w.y, w.x, w.y);
        grad.addColorStop(0, 'rgba(224, 242, 254, 0)');
        grad.addColorStop(1, `rgba(224, 242, 254, ${w.alpha})`);

        this.ctx.strokeStyle = grad;
        this.ctx.lineWidth = w.thickness;
        this.ctx.lineCap = 'round';

        this.ctx.beginPath();
        this.ctx.moveTo(w.x - w.length, w.y);
        this.ctx.lineTo(w.x, w.y);
        this.ctx.stroke();

        if (w.x - w.length > this.width) {
          w.x = -Math.random() * 200;
          w.y = Math.random() * this.height;
        }
      }

      // 2. Tumbling leaves
      for (let i = 0; i < this.windLeaves.length; i++) {
        const l = this.windLeaves[i];
        l.x += l.speedX;
        l.y += l.speedY;
        l.rotation += l.rotationSpeed;

        this.ctx.save();
        this.ctx.translate(l.x, l.y);
        this.ctx.rotate(l.rotation);

        this.ctx.fillStyle = l.color;
        this.ctx.globalAlpha = l.alpha;
        this.ctx.beginPath();
        this.ctx.ellipse(0, 0, l.size, l.size * 0.45, 0, 0, Math.PI * 2);
        this.ctx.fill();

        this.ctx.restore();

        if (l.x > this.width + 50) {
          l.x = -50;
          l.y = Math.random() * this.height;
        }
      }

      this.ctx.restore();
    }

    renderLightning() {
      this.ctx.save();
      this.ctx.shadowBlur = 24;
      this.ctx.shadowColor = 'rgba(199, 210, 254, 0.95)';

      for (let i = 0; i < this.lightningBolts.length; i++) {
        const bolt = this.lightningBolts[i];
        if (!bolt.points || bolt.points.length < 2) continue;

        this.ctx.strokeStyle = `rgba(255, 255, 255, ${bolt.alpha})`;
        this.ctx.lineWidth = bolt.thickness;
        this.ctx.lineCap = 'round';
        this.ctx.lineJoin = 'round';

        this.ctx.beginPath();
        this.ctx.moveTo(bolt.points[0].x, bolt.points[0].y);
        for (let j = 1; j < bolt.points.length; j++) {
          this.ctx.lineTo(bolt.points[j].x, bolt.points[j].y);
        }
        this.ctx.stroke();
      }
      this.ctx.restore();
    }
  }

  window.WeatherCanvasRenderer = CanvasRenderer;
})(window);
