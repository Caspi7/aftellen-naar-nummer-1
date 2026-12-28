(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.Screensaver = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const THEMES = [
    { id: 'vinyl', label: 'Vinyl' },
    { id: 'cassette', label: 'Cassette' },
    { id: 'visualizer', label: 'Ritme' },
    { id: 'minimal', label: 'Minimaal' }
  ];
  const STORAGE_THEME = 'aftellen-screensaver-theme';

  let mounted = false;
  let open = false;
  let theme = 'vinyl';
  let wakeLock = null;
  let idleTimer = null;
  let rafId = null;
  let latestData = {
    rank: 0,
    position: 0,
    totalCount: 2181,
    title: 'Aftellen naar #1',
    artist: 'Ultimate List Libanon',
    countdown: '—',
    clock: '—:—:—',
    timeLabel: '',
    progressLabel: '',
    trackProgress: 0,
    overallProgress: 0,
    state: 'loading'
  };

  let overlay, controlsEl, canvasEl, ctx, particles = [];
  let els = {};

  function loadTheme() {
    try {
      const saved = localStorage.getItem(STORAGE_THEME);
      if (THEMES.some(t => t.id === saved)) return saved;
    } catch {}
    return 'vinyl';
  }

  function saveTheme(id) {
    try { localStorage.setItem(STORAGE_THEME, id); } catch {}
  }

  function injectStyles() {
    if (document.getElementById('ss-styles')) return;
    const style = document.createElement('style');
    style.id = 'ss-styles';
    style.textContent = `
      .ss-overlay {
        position: fixed;
        inset: 0;
        z-index: 9999;
        display: none;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        overflow: hidden;
        background: #0d1220;
        color: #f7eedf;
        font-family: 'DM Sans', system-ui, -apple-system, sans-serif;
        user-select: none;
        padding: 32px 24px 96px;
      }
      .ss-overlay.is-open { display: flex; }
      .ss-overlay.is-idle { cursor: none; }
      .ss-overlay.theme-vinyl {
        background: radial-gradient(circle at 50% 42%, #1c243b 0%, #0e1320 62%, #080b12 100%);
      }
      .ss-overlay.theme-cassette {
        background-color: #f7eedf;
        background-image:
          radial-gradient(rgba(20, 26, 42, 0.08) 1px, transparent 1px),
          linear-gradient(to right, rgba(20, 26, 42, 0.045) 1px, transparent 1px),
          linear-gradient(to bottom, rgba(20, 26, 42, 0.045) 1px, transparent 1px);
        background-size: 10px 10px, 32px 32px, 32px 32px;
        color: #141a2a;
      }
      .ss-overlay.theme-visualizer {
        background: radial-gradient(circle at 50% 70%, #1b2847 0%, #0d1322 55%, #070a12 100%);
      }
      .ss-overlay.theme-minimal {
        background: #05070c;
      }

      .ss-canvas {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        pointer-events: none;
        display: none;
      }
      .ss-overlay.theme-visualizer .ss-canvas { display: block; }

      .ss-top-bar {
        position: absolute;
        top: 22px;
        left: 26px;
        right: 26px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
        font-family: 'IBM Plex Mono', ui-monospace, monospace;
        font-size: 0.78rem;
        letter-spacing: 0.14em;
        text-transform: uppercase;
        opacity: 0.75;
        z-index: 3;
      }

      .ss-stage {
        position: relative;
        z-index: 2;
        width: 100%;
        max-width: 960px;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        text-align: center;
        gap: 20px;
        transition: transform 2.4s ease-in-out;
      }

      /* Theme panels */
      .ss-panel { display: none; width: 100%; flex-direction: column; align-items: center; gap: 22px; }
      .ss-overlay.theme-vinyl .ss-panel-vinyl { display: flex; }
      .ss-overlay.theme-cassette .ss-panel-cassette { display: flex; }
      .ss-overlay.theme-visualizer .ss-panel-visualizer { display: flex; }
      .ss-overlay.theme-minimal .ss-panel-minimal { display: flex; }

      /* Shared typography */
      .ss-rank {
        font-family: 'Bricolage Grotesque', system-ui, sans-serif;
        font-weight: 800;
        font-size: clamp(2.8rem, 7vw, 5.4rem);
        line-height: 0.95;
        letter-spacing: -0.04em;
        color: #f2c75c;
      }
      .ss-overlay.theme-cassette .ss-rank { color: #b18625; }
      .ss-title {
        font-family: 'Bricolage Grotesque', system-ui, sans-serif;
        font-weight: 800;
        font-size: clamp(1.9rem, 5.2vw, 4rem);
        line-height: 1.04;
        letter-spacing: -0.03em;
        max-width: 18ch;
        margin: 0;
      }
      .ss-artist {
        font-size: clamp(1.05rem, 2.4vw, 1.55rem);
        opacity: 0.78;
        margin: 0;
      }
      .ss-meta {
        font-family: 'IBM Plex Mono', ui-monospace, monospace;
        font-size: clamp(0.75rem, 1.4vw, 0.92rem);
        letter-spacing: 0.12em;
        text-transform: uppercase;
        opacity: 0.72;
      }
      .ss-countdown-big {
        font-family: 'IBM Plex Mono', ui-monospace, monospace;
        font-weight: 700;
        font-size: clamp(1.35rem, 3.4vw, 2.5rem);
        letter-spacing: 0.04em;
        color: #f2c75c;
        margin-top: 4px;
      }
      .ss-overlay.theme-cassette .ss-countdown-big { color: #141a2a; }

      .ss-progress {
        width: min(560px, 88vw);
        height: 10px;
        border-radius: 999px;
        background: rgba(247, 238, 223, 0.16);
        overflow: hidden;
        border: 1.5px solid rgba(247, 238, 223, 0.25);
      }
      .ss-overlay.theme-cassette .ss-progress {
        background: #fffaf0;
        border: 2px solid #141a2a;
        height: 12px;
      }
      .ss-progress-fill {
        height: 100%;
        width: 0%;
        background: linear-gradient(90deg, #b18625, #f2c75c);
        transition: width 0.25s linear;
      }
      .ss-progress-labels {
        width: min(560px, 88vw);
        display: flex;
        justify-content: space-between;
        font-family: 'IBM Plex Mono', ui-monospace, monospace;
        font-size: 0.74rem;
        opacity: 0.72;
        margin-top: -12px;
      }

      /* VINYL THEME */
      .ss-turntable {
        position: relative;
        width: min(320px, 68vw);
        height: min(320px, 68vw);
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .ss-vinyl-disc {
        width: 100%;
        height: 100%;
        border-radius: 50%;
        background:
          radial-gradient(circle at center, #0d1220 0 4%, #f2c75c 4.2% 28%, #141a2a 28.4% 29.5%, transparent 29.6%),
          repeating-radial-gradient(circle at center, #11151f 0 3px, #1d2333 3px 5px, #11151f 5px 8px);
        box-shadow: 0 22px 60px rgba(0, 0, 0, 0.55), inset 0 0 0 4px rgba(255, 255, 255, 0.06);
        display: flex;
        align-items: center;
        justify-content: center;
        animation: ss-spin 9s linear infinite;
        position: relative;
      }
      .ss-vinyl-label {
        width: 44%;
        height: 44%;
        border-radius: 50%;
        background: radial-gradient(circle at 35% 30%, #f6d57a, #b18625);
        color: #141a2a;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        padding: 12px;
        text-align: center;
        box-shadow: inset 0 0 0 3px rgba(20, 26, 42, 0.2);
      }
      .ss-vinyl-label-rank {
        font-family: 'Bricolage Grotesque', system-ui, sans-serif;
        font-weight: 800;
        font-size: clamp(1rem, 3.2vw, 1.5rem);
        line-height: 1;
      }
      .ss-vinyl-label-text {
        font-family: 'IBM Plex Mono', ui-monospace, monospace;
        font-size: 0.58rem;
        font-weight: 700;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        margin-top: 4px;
        max-width: 11ch;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .ss-vinyl-spindle {
        position: absolute;
        width: 14px;
        height: 14px;
        border-radius: 50%;
        background: #0d1220;
        border: 2px solid #f7eedf;
        z-index: 2;
      }
      .ss-tonearm {
        position: absolute;
        top: 6%;
        right: -12%;
        width: 48%;
        height: 8px;
        background: linear-gradient(90deg, #e5e7eb, #9ca3af);
        border-radius: 999px;
        transform-origin: 92% 50%;
        transform: rotate(-18deg);
        box-shadow: 0 6px 14px rgba(0, 0, 0, 0.4);
        transition: transform 0.6s ease;
        z-index: 4;
      }
      .ss-tonearm::before {
        content: '';
        position: absolute;
        right: -8px;
        top: -10px;
        width: 28px;
        height: 28px;
        border-radius: 50%;
        background: #f2c75c;
        border: 3px solid #141a2a;
      }
      .ss-tonearm::after {
        content: '';
        position: absolute;
        left: -6px;
        top: -4px;
        width: 18px;
        height: 16px;
        border-radius: 4px;
        background: #2450d8;
        border: 2px solid #141a2a;
      }
      @keyframes ss-spin {
        from { transform: rotate(0deg); }
        to { transform: rotate(360deg); }
      }

      /* CASSETTE THEME */
      .ss-cassette {
        width: min(620px, 92vw);
        background: #fffaf0;
        border: 4px solid #141a2a;
        border-radius: 26px;
        box-shadow: 10px 10px 0 0 #141a2a;
        padding: 22px 24px 20px;
        display: flex;
        flex-direction: column;
        gap: 16px;
      }
      .ss-cassette-sticker {
        background: #f2c75c;
        border: 3px solid #141a2a;
        border-radius: 16px;
        padding: 16px 20px;
        text-align: left;
      }
      .ss-cassette-sticker-top {
        display: flex;
        justify-content: space-between;
        align-items: center;
        font-family: 'IBM Plex Mono', ui-monospace, monospace;
        font-size: 0.72rem;
        font-weight: 700;
        letter-spacing: 0.12em;
        text-transform: uppercase;
        border-bottom: 2px dashed rgba(20, 26, 42, 0.35);
        padding-bottom: 8px;
        margin-bottom: 10px;
      }
      .ss-cassette-song {
        font-family: 'Bricolage Grotesque', system-ui, sans-serif;
        font-weight: 800;
        font-size: clamp(1.35rem, 3.6vw, 2.2rem);
        letter-spacing: -0.02em;
        line-height: 1.08;
        color: #141a2a;
      }
      .ss-cassette-artist {
        font-size: clamp(0.95rem, 2vw, 1.2rem);
        color: #2b3348;
        margin-top: 4px;
      }
      .ss-cassette-window {
        background: #141a2a;
        border-radius: 18px;
        padding: 22px 28px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 18px;
        position: relative;
        overflow: hidden;
      }
      .ss-reel {
        width: clamp(72px, 16vw, 112px);
        height: clamp(72px, 16vw, 112px);
        border-radius: 50%;
        background: #fffaf0;
        border: 4px solid #f2c75c;
        position: relative;
        display: flex;
        align-items: center;
        justify-content: center;
        animation: ss-spin 4.5s linear infinite;
        flex: 0 0 auto;
      }
      .ss-reel::before {
        content: '';
        position: absolute;
        inset: 14%;
        border-radius: 50%;
        border: 4px dashed #141a2a;
      }
      .ss-reel::after {
        content: '';
        width: 24%;
        height: 24%;
        border-radius: 50%;
        background: #141a2a;
      }
      .ss-reel-wrap {
        position: relative;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .ss-tape-ring {
        position: absolute;
        border-radius: 50%;
        background: #4e3629;
        z-index: 0;
        pointer-events: none;
      }
      .ss-reel { z-index: 1; }
      .ss-tape-bridge {
        flex: 1;
        height: 8px;
        background: repeating-linear-gradient(90deg, #4e3629 0 12px, #2450d8 12px 18px);
        border-radius: 999px;
        opacity: 0.9;
      }

      /* Controls bar */
      .ss-controls {
        position: fixed;
        bottom: 20px;
        left: 50%;
        transform: translateX(-50%);
        z-index: 5;
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
        justify-content: center;
        background: rgba(20, 26, 42, 0.88);
        border: 2px solid rgba(247, 238, 223, 0.35);
        border-radius: 999px;
        padding: 7px 10px;
        backdrop-filter: blur(8px);
        transition: opacity 0.35s ease;
        max-width: 94vw;
      }
      .ss-overlay.is-idle .ss-controls,
      .ss-overlay.is-idle .ss-top-bar {
        opacity: 0;
        pointer-events: none;
      }
      .ss-ctrl-btn {
        appearance: none;
        border: 1.5px solid transparent;
        background: transparent;
        color: #f7eedf;
        font-family: 'IBM Plex Mono', ui-monospace, monospace;
        font-size: 0.7rem;
        font-weight: 700;
        letter-spacing: 0.08em;
        text-transform: uppercase;
        padding: 7px 12px;
        border-radius: 999px;
        cursor: pointer;
        transition: background 0.15s ease, color 0.15s ease;
      }
      .ss-ctrl-btn:hover { background: rgba(247, 238, 223, 0.14); }
      .ss-ctrl-btn.active {
        background: #f2c75c;
        color: #141a2a;
      }
      .ss-ctrl-sep {
        width: 1px;
        height: 18px;
        background: rgba(247, 238, 223, 0.28);
        margin: 0 2px;
      }
      .ss-ctrl-close {
        background: rgba(239, 68, 68, 0.18);
        border-color: rgba(248, 113, 113, 0.5);
        color: #fecaca;
      }
      .ss-ctrl-close:hover { background: rgba(239, 68, 68, 0.35); color: #fff; }

      @media (prefers-reduced-motion: reduce) {
        .ss-vinyl-disc, .ss-reel { animation: none !important; }
      }
    `;
    document.head.appendChild(style);
  }

  function buildOverlay() {
    if (mounted) return;
    mounted = true;
    injectStyles();
    theme = loadTheme();

    overlay = document.createElement('div');
    overlay.className = 'ss-overlay theme-' + theme;
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Screensaver');

    overlay.innerHTML = `
      <canvas class="ss-canvas" id="ss-canvas"></canvas>
      <div class="ss-top-bar">
        <span id="ss-top-left">Ultimate List Libanon · Aftellen naar #1</span>
        <span id="ss-top-clock">—:—:—</span>
      </div>

      <div class="ss-stage" id="ss-stage">
        <!-- VINYL -->
        <div class="ss-panel ss-panel-vinyl">
          <div class="ss-turntable">
            <div class="ss-vinyl-disc" id="ss-vinyl-disc">
              <div class="ss-vinyl-label">
                <div class="ss-vinyl-label-rank" id="ss-v-label-rank">#—</div>
                <div class="ss-vinyl-label-text" id="ss-v-label-text">Ultimate List</div>
              </div>
              <div class="ss-vinyl-spindle"></div>
            </div>
            <div class="ss-tonearm" id="ss-tonearm"></div>
          </div>
          <h2 class="ss-title" id="ss-v-title">—</h2>
          <p class="ss-artist" id="ss-v-artist">—</p>
          <div class="ss-progress"><div class="ss-progress-fill" id="ss-v-fill"></div></div>
          <div class="ss-progress-labels">
            <span id="ss-v-time"></span>
            <span id="ss-v-pos"></span>
          </div>
          <div class="ss-countdown-big" id="ss-v-countdown">—</div>
        </div>

        <!-- CASSETTE -->
        <div class="ss-panel ss-panel-cassette">
          <div class="ss-cassette">
            <div class="ss-cassette-sticker">
              <div class="ss-cassette-sticker-top">
                <span id="ss-c-pos">Aftellijst —</span>
                <span id="ss-c-rank">Rank #—</span>
              </div>
              <div class="ss-cassette-song" id="ss-c-title">—</div>
              <div class="ss-cassette-artist" id="ss-c-artist">—</div>
            </div>
            <div class="ss-cassette-window">
              <div class="ss-reel-wrap">
                <div class="ss-tape-ring" id="ss-tape-left"></div>
                <div class="ss-reel"></div>
              </div>
              <div class="ss-tape-bridge"></div>
              <div class="ss-reel-wrap">
                <div class="ss-tape-ring" id="ss-tape-right"></div>
                <div class="ss-reel"></div>
              </div>
            </div>
          </div>
          <div class="ss-progress"><div class="ss-progress-fill" id="ss-c-fill"></div></div>
          <div class="ss-progress-labels">
            <span id="ss-c-time"></span>
            <span>00:00 op 1 jan 2027</span>
          </div>
          <div class="ss-countdown-big" id="ss-c-countdown">—</div>
        </div>

        <!-- VISUALIZER -->
        <div class="ss-panel ss-panel-visualizer">
          <div class="ss-rank" id="ss-z-rank">#—</div>
          <h2 class="ss-title" id="ss-z-title">—</h2>
          <p class="ss-artist" id="ss-z-artist">—</p>
          <div class="ss-progress"><div class="ss-progress-fill" id="ss-z-fill"></div></div>
          <div class="ss-progress-labels">
            <span id="ss-z-time"></span>
            <span id="ss-z-pos"></span>
          </div>
          <div class="ss-countdown-big" id="ss-z-countdown">—</div>
        </div>

        <!-- MINIMAL -->
        <div class="ss-panel ss-panel-minimal">
          <div class="ss-meta" id="ss-m-pos">Ultimate List Libanon</div>
          <div class="ss-rank" id="ss-m-rank">#—</div>
          <h2 class="ss-title" id="ss-m-title">—</h2>
          <p class="ss-artist" id="ss-m-artist">—</p>
          <div class="ss-progress"><div class="ss-progress-fill" id="ss-m-fill"></div></div>
          <div class="ss-countdown-big" id="ss-m-countdown">—</div>
        </div>
      </div>

      <div class="ss-controls" id="ss-controls">
        ${THEMES.map(t => `<button type="button" class="ss-ctrl-btn" data-ss-theme="${t.id}">${t.label}</button>`).join('')}
        <span class="ss-ctrl-sep"></span>
        <button type="button" class="ss-ctrl-btn" id="ss-fs-btn">Volledig scherm</button>
        <button type="button" class="ss-ctrl-btn ss-ctrl-close" id="ss-close-btn">Sluiten</button>
      </div>
    `;

    document.body.appendChild(overlay);
    controlsEl = document.getElementById('ss-controls');
    canvasEl = document.getElementById('ss-canvas');
    ctx = canvasEl.getContext('2d');

    els = {
      stage: document.getElementById('ss-stage'),
      topClock: document.getElementById('ss-top-clock'),
      vLabelRank: document.getElementById('ss-v-label-rank'),
      vLabelText: document.getElementById('ss-v-label-text'),
      vTitle: document.getElementById('ss-v-title'),
      vArtist: document.getElementById('ss-v-artist'),
      vFill: document.getElementById('ss-v-fill'),
      vTime: document.getElementById('ss-v-time'),
      vPos: document.getElementById('ss-v-pos'),
      vCountdown: document.getElementById('ss-v-countdown'),
      tonearm: document.getElementById('ss-tonearm'),
      cPos: document.getElementById('ss-c-pos'),
      cRank: document.getElementById('ss-c-rank'),
      cTitle: document.getElementById('ss-c-title'),
      cArtist: document.getElementById('ss-c-artist'),
      cFill: document.getElementById('ss-c-fill'),
      cTime: document.getElementById('ss-c-time'),
      cCountdown: document.getElementById('ss-c-countdown'),
      tapeLeft: document.getElementById('ss-tape-left'),
      tapeRight: document.getElementById('ss-tape-right'),
      zRank: document.getElementById('ss-z-rank'),
      zTitle: document.getElementById('ss-z-title'),
      zArtist: document.getElementById('ss-z-artist'),
      zFill: document.getElementById('ss-z-fill'),
      zTime: document.getElementById('ss-z-time'),
      zPos: document.getElementById('ss-z-pos'),
      zCountdown: document.getElementById('ss-z-countdown'),
      mPos: document.getElementById('ss-m-pos'),
      mRank: document.getElementById('ss-m-rank'),
      mTitle: document.getElementById('ss-m-title'),
      mArtist: document.getElementById('ss-m-artist'),
      mFill: document.getElementById('ss-m-fill'),
      mCountdown: document.getElementById('ss-m-countdown'),
      fsBtn: document.getElementById('ss-fs-btn'),
      closeBtn: document.getElementById('ss-close-btn')
    };

    overlay.querySelectorAll('[data-ss-theme]').forEach(btn => {
      btn.addEventListener('click', () => setTheme(btn.getAttribute('data-ss-theme')));
    });
    els.closeBtn.addEventListener('click', hide);
    els.fsBtn.addEventListener('click', toggleFullscreen);

    ['mousemove', 'mousedown', 'touchstart', 'keydown'].forEach(evt => {
      overlay.addEventListener(evt, resetIdle, { passive: true });
    });

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', resizeCanvas);
    document.addEventListener('fullscreenchange', () => {
      if (els.fsBtn) {
        els.fsBtn.textContent = document.fullscreenElement ? 'Normaal' : 'Volledig scherm';
      }
    });

    initParticles();
    setTheme(theme);
  }

  function initParticles() {
    particles = [];
    for (let i = 0; i < 42; i++) {
      particles.push({
        x: Math.random(),
        y: Math.random(),
        r: 1.5 + Math.random() * 3,
        vy: 0.00025 + Math.random() * 0.00045,
        phase: Math.random() * Math.PI * 2,
        gold: Math.random() > 0.35
      });
    }
  }

  function resizeCanvas() {
    if (!canvasEl) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvasEl.width = Math.floor(window.innerWidth * dpr);
    canvasEl.height = Math.floor(window.innerHeight * dpr);
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function drawVisualizer(ts) {
    if (!open || !ctx || theme !== 'visualizer') return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    ctx.clearRect(0, 0, w, h);

    const t = ts * 0.001;
    // Floating warm particles
    for (const p of particles) {
      p.y -= p.vy;
      if (p.y < -0.05) {
        p.y = 1.05;
        p.x = Math.random();
      }
      const px = p.x * w + Math.sin(t + p.phase) * 14;
      const py = p.y * h;
      ctx.beginPath();
      ctx.arc(px, py, p.r, 0, Math.PI * 2);
      ctx.fillStyle = p.gold ? 'rgba(242, 199, 92, 0.35)' : 'rgba(36, 80, 216, 0.38)';
      ctx.fill();
    }

    // Audio equalizer bars along the bottom
    const bars = w < 640 ? 28 : 48;
    const gap = 6;
    const barW = Math.max(4, (w - gap * (bars - 1)) / bars);
    const maxH = h * 0.28;
    const seed = (latestData.rank || 1) * 0.37;

    for (let i = 0; i < bars; i++) {
      const centerDist = Math.abs((i / (bars - 1)) - 0.5) * 2;
      const envelope = 1 - centerDist * 0.55;
      const wave =
        0.5 +
        0.28 * Math.sin(t * 2.6 + i * 0.35 + seed) +
        0.22 * Math.sin(t * 4.3 - i * 0.22 + seed * 0.5);
      const barH = Math.max(10, wave * envelope * maxH);
      const x = i * (barW + gap);
      const y = h - barH;
      const grad = ctx.createLinearGradient(0, y, 0, h);
      grad.addColorStop(0, 'rgba(242, 199, 92, 0.72)');
      grad.addColorStop(0.55, 'rgba(177, 134, 37, 0.45)');
      grad.addColorStop(1, 'rgba(36, 80, 216, 0.28)');
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, barW, barH);
    }
  }

  function loop(ts) {
    if (!open) return;
    if (theme === 'visualizer') {
      drawVisualizer(ts);
    } else if (theme === 'minimal' && els.stage) {
      // Gentle OLED anti-burn-in drift
      const t = ts * 0.00018;
      els.stage.style.transform =
        'translate(' + (Math.sin(t) * 18).toFixed(1) + 'px,' + (Math.cos(t * 0.7) * 14).toFixed(1) + 'px)';
    } else if (els.stage) {
      els.stage.style.transform = '';
    }
    rafId = requestAnimationFrame(loop);
  }

  function setTheme(id) {
    if (!THEMES.some(t => t.id === id)) id = 'vinyl';
    theme = id;
    saveTheme(id);
    if (!overlay) return;
    THEMES.forEach(t => overlay.classList.toggle('theme-' + t.id, t.id === id));
    overlay.querySelectorAll('[data-ss-theme]').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-ss-theme') === id);
    });
    if (id === 'visualizer') resizeCanvas();
    if (els.stage && id !== 'minimal') els.stage.style.transform = '';
  }

  function resetIdle() {
    if (!overlay) return;
    overlay.classList.remove('is-idle');
    clearTimeout(idleTimer);
    if (open) {
      idleTimer = setTimeout(() => {
        if (open) overlay.classList.add('is-idle');
      }, 3000);
    }
  }

  async function requestWakeLock() {
    try {
      if ('wakeLock' in navigator && !wakeLock) {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => { wakeLock = null; });
      }
    } catch {}
  }

  function releaseWakeLock() {
    try {
      if (wakeLock) {
        wakeLock.release();
        wakeLock = null;
      }
    } catch {}
  }

  function toggleFullscreen() {
    try {
      if (!document.fullscreenElement) {
        overlay.requestFullscreen();
      } else {
        document.exitFullscreen();
      }
    } catch {}
  }

  function onKeyDown(e) {
    if (!open) return;
    if (e.key === 'Escape') {
      hide();
    } else if (e.key === 'ArrowRight') {
      const idx = THEMES.findIndex(t => t.id === theme);
      setTheme(THEMES[(idx + 1) % THEMES.length].id);
    } else if (e.key === 'ArrowLeft') {
      const idx = THEMES.findIndex(t => t.id === theme);
      setTheme(THEMES[(idx - 1 + THEMES.length) % THEMES.length].id);
    } else if (e.key === 'f' || e.key === 'F') {
      toggleFullscreen();
    }
  }

  function renderData() {
    if (!mounted) return;
    const d = latestData;
    const rankStr = d.rank ? '#' + d.rankFormatted : '—';
    const posStr = d.position ? 'Aftellijst #' + d.posFormatted + ' / ' + d.totalFormatted : 'Ultimate List Libanon';
    const pct = Math.max(0, Math.min(100, (d.trackProgress || 0) * 100));
    const overall = Math.max(0, Math.min(1, d.overallProgress || 0));

    els.topClock.textContent = d.clock || '—:—:—';

    // Vinyl
    els.vLabelRank.textContent = rankStr;
    els.vLabelText.textContent = d.title || 'Ultimate List';
    els.vTitle.textContent = d.title || '—';
    els.vArtist.textContent = d.artist || '—';
    els.vFill.style.width = pct.toFixed(2) + '%';
    els.vTime.textContent = d.timeLabel || '';
    els.vPos.textContent = posStr;
    els.vCountdown.textContent = d.countdown || '—';
    // Tonearm sweeps from -18deg (outer edge) to +8deg (inner groove)
    const armDeg = -18 + (pct / 100) * 26;
    els.tonearm.style.transform = 'rotate(' + armDeg.toFixed(2) + 'deg)';

    // Cassette
    els.cPos.textContent = posStr;
    els.cRank.textContent = 'Rank ' + rankStr;
    els.cTitle.textContent = d.title || '—';
    els.cArtist.textContent = d.artist || '—';
    els.cFill.style.width = pct.toFixed(2) + '%';
    els.cTime.textContent = d.timeLabel || '';
    els.cCountdown.textContent = d.countdown || '—';
    const leftSize = 100 + (1 - overall) * 52;
    const rightSize = 100 + overall * 52;
    els.tapeLeft.style.width = leftSize.toFixed(1) + '%';
    els.tapeLeft.style.height = leftSize.toFixed(1) + '%';
    els.tapeRight.style.width = rightSize.toFixed(1) + '%';
    els.tapeRight.style.height = rightSize.toFixed(1) + '%';

    // Visualizer
    els.zRank.textContent = rankStr;
    els.zTitle.textContent = d.title || '—';
    els.zArtist.textContent = d.artist || '—';
    els.zFill.style.width = pct.toFixed(2) + '%';
    els.zTime.textContent = d.timeLabel || '';
    els.zPos.textContent = posStr;
    els.zCountdown.textContent = d.countdown || '—';

    // Minimal
    els.mPos.textContent = posStr;
    els.mRank.textContent = rankStr;
    els.mTitle.textContent = d.title || '—';
    els.mArtist.textContent = d.artist || '—';
    els.mFill.style.width = pct.toFixed(2) + '%';
    els.mCountdown.textContent = d.countdown || '—';
  }

  function update(data) {
    latestData = Object.assign({}, latestData, data);
    if (open) renderData();
  }

  function show() {
    buildOverlay();
    open = true;
    overlay.classList.add('is-open');
    document.body.style.overflow = 'hidden';
    resizeCanvas();
    renderData();
    resetIdle();
    requestWakeLock();
    cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(loop);
  }

  function hide() {
    open = false;
    clearTimeout(idleTimer);
    cancelAnimationFrame(rafId);
    if (overlay) {
      overlay.classList.remove('is-open', 'is-idle');
    }
    document.body.style.overflow = '';
    releaseWakeLock();
    if (document.fullscreenElement) {
      try { document.exitFullscreen(); } catch {}
    }
  }

  function isOpen() {
    return open;
  }

  return {
    THEMES,
    show,
    hide,
    isOpen,
    setTheme,
    update
  };
});
