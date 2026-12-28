(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.Screensaver = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const THEMES = [
    { id: 'artwork', label: 'Albumhoes' },
    { id: 'vinyl', label: 'Vinyl' },
    { id: 'cassette', label: 'Cassette' },
    { id: 'visualizer', label: 'Ritme' },
    { id: 'lyrics', label: 'Songtekst' },
    { id: 'minimal', label: 'Minimaal' }
  ];
  const STORAGE_THEME = 'aftellen-screensaver-theme';
  const STORAGE_LYRIC_OFFSET = 'aftellen-lyric-offset-ms';
  const artCache = new Map();
  const lyricsCache = new Map();

  let mounted = false;
  let open = false;
  let theme = 'artwork';
  let wakeLock = null;
  let idleTimer = null;
  let rafId = null;
  let currentArtTrackId = '';
  let currentArtUrl = '';
  let currentLyricsKey = '';
  let currentLyrics = null; // { type: 'synced'|'plain'|'none', lines: [{ms, text}]|string[] }
  let lastActiveLyricIdx = -2;
  let lyricOffsetMs = 0; // positive = delay lyrics (show later)
  let currentHue = 42;
  let latestData = {
    trackId: '',
    rank: 0,
    rankFormatted: '',
    position: 0,
    posFormatted: '',
    totalCount: 2181,
    totalFormatted: '2.181',
    title: 'Aftellen naar #1',
    artist: 'Ultimate List Libanon',
    nextTitle: '',
    nextArtist: '',
    nextRankFormatted: '',
    elapsedMs: 0,
    durationMs: 0,
    countdown: '—',
    clock: '—:—:—',
    timeLabel: '',
    trackProgress: 0,
    overallProgress: 0,
    state: 'loading'
  };

  let overlay, canvasEl, ctx, particles = [];
  let els = {};
  let audioCtx = null;
  let analyser = null;
  let freqData = null;
  let audioStream = null;
  let audioMode = 'off'; // 'off' | 'mic' | 'system'
  let smoothBars = [];
  let bassEnergy = 0;
  let audioPeak = 0.25;

  function loadTheme() {
    try {
      const saved = localStorage.getItem(STORAGE_THEME);
      if (THEMES.some(t => t.id === saved)) return saved;
    } catch {}
    return 'artwork';
  }

  function saveTheme(id) {
    try { localStorage.setItem(STORAGE_THEME, id); } catch {}
  }

  function loadLyricOffset() {
    try {
      const val = Number(localStorage.getItem(STORAGE_LYRIC_OFFSET));
      if (Number.isFinite(val)) return Math.max(-15000, Math.min(15000, Math.round(val / 500) * 500));
    } catch {}
    return 0;
  }

  function saveLyricOffset(ms) {
    try { localStorage.setItem(STORAGE_LYRIC_OFFSET, String(ms)); } catch {}
  }

  function updateOffsetUI() {
    if (!els.lOffVal) return;
    const sec = (lyricOffsetMs / 1000).toFixed(1);
    els.lOffVal.textContent = (lyricOffsetMs > 0 ? '+' : '') + sec + 's';
  }

  function adjustLyricOffset(deltaMs) {
    lyricOffsetMs = Math.max(-15000, Math.min(15000, lyricOffsetMs + deltaMs));
    saveLyricOffset(lyricOffsetMs);
    lastActiveLyricIdx = -2;
    updateOffsetUI();
    renderLyrics(true);
  }

  function hashHue(str) {
    let h = 2166136261;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return Math.abs(h) % 360;
  }

  async function fetchArtwork(trackId) {
    if (!trackId) return '';
    if (artCache.has(trackId)) return artCache.get(trackId);
    const url = 'https://open.spotify.com/oembed?url=' + encodeURIComponent('https://open.spotify.com/track/' + trackId);
    try {
      const resp = await fetch(url);
      if (!resp.ok) {
        artCache.set(trackId, '');
        return '';
      }
      const data = await resp.json();
      const thumb = (data && typeof data.thumbnail_url === 'string') ? data.thumbnail_url : '';
      // Prefer 640x640 variant when Spotify returns the 300x300 cover URL
      const hd = thumb.replace('/ab67616d00001e02', '/ab67616d0000b273');
      artCache.set(trackId, hd || thumb);
      return hd || thumb;
    } catch {
      artCache.set(trackId, '');
      return '';
    }
  }

  function applyArtwork(artUrl) {
    currentArtUrl = artUrl || '';
    if (!mounted) return;
    if (currentArtUrl) {
      els.backdrop.style.backgroundImage = 'url("' + currentArtUrl + '")';
      els.backdrop.classList.add('has-art');
      els.aCover.src = currentArtUrl;
      els.aCover.style.display = 'block';
      els.vCover.src = currentArtUrl;
      els.vCover.style.display = 'block';
      els.cCover.src = currentArtUrl;
      els.cCover.style.display = 'block';
      els.lCover.src = currentArtUrl;
      els.lCover.style.display = 'block';
    } else {
      els.backdrop.style.backgroundImage = '';
      els.backdrop.classList.remove('has-art');
      els.aCover.style.display = 'none';
      els.vCover.style.display = 'none';
      els.cCover.style.display = 'none';
      els.lCover.style.display = 'none';
    }
  }

  function parseLrc(lrc) {
    const out = [];
    const lines = String(lrc || '').split(/\r?\n/);
    const re = /^\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]\s*(.*)$/;
    for (const raw of lines) {
      const m = raw.match(re);
      if (!m) continue;
      const min = Number(m[1]) || 0;
      const sec = Number(m[2]) || 0;
      const frac = m[3] ? Number(m[3].padEnd(3, '0').slice(0, 3)) : 0;
      const text = m[4].trim();
      if (!text) continue;
      out.push({ ms: min * 60000 + sec * 1000 + frac, text });
    }
    out.sort((a, b) => a.ms - b.ms);
    return out;
  }

  function cleanTrackTitle(title) {
    return String(title || '')
      .replace(/\s*[-–—]\s*(remaster(ed)?|mono|stereo|live|single|radio edit|album version).*$/i, '')
      .replace(/\s*\((remaster(ed)?|mono|stereo|live|single|radio edit|feat\.?[^)]*|with [^)]*)\)/gi, '')
      .trim();
  }

  async function fetchLyrics(title, artist, durationMs) {
    const key = (artist || '') + '|' + (title || '');
    if (!title || !artist) return { type: 'none', lines: [] };
    if (lyricsCache.has(key)) return lyricsCache.get(key);

    const durSec = Math.round((Number(durationMs) || 0) / 1000);
    const tryGet = async (t, a) => {
      const params = new URLSearchParams({ artist_name: a, track_name: t });
      if (durSec > 0) params.set('duration', String(durSec));
      const resp = await fetch('https://lrclib.net/api/get?' + params.toString());
      if (!resp.ok) return null;
      return resp.json();
    };
    const trySearch = async (t, a) => {
      const params = new URLSearchParams({ artist_name: a, track_name: t });
      const resp = await fetch('https://lrclib.net/api/search?' + params.toString());
      if (!resp.ok) return null;
      const arr = await resp.json();
      if (!Array.isArray(arr) || !arr.length) return null;
      return arr.find(x => x && x.syncedLyrics) || arr.find(x => x && x.plainLyrics) || null;
    };

    try {
      let data = await tryGet(title, artist);
      if (!data) {
        const cleaned = cleanTrackTitle(title);
        const primaryArtist = String(artist).split(/[,&/]/)[0].trim();
        data = await trySearch(cleaned || title, primaryArtist || artist);
      }
      if (data && data.syncedLyrics) {
        const parsed = parseLrc(data.syncedLyrics);
        if (parsed.length) {
          const result = { type: 'synced', lines: parsed };
          lyricsCache.set(key, result);
          return result;
        }
      }
      if (data && data.plainLyrics) {
        const plain = String(data.plainLyrics)
          .split(/\r?\n/)
          .map(s => s.trim())
          .filter(Boolean);
        if (plain.length) {
          const result = { type: 'plain', lines: plain };
          lyricsCache.set(key, result);
          return result;
        }
      }
    } catch {}

    const none = { type: 'none', lines: [] };
    lyricsCache.set(key, none);
    return none;
  }

  function renderLyrics(force) {
    if (!mounted || !els.lBody) return;
    const d = latestData;
    const liveSnippet = (el) => {
      if (!el) return;
      if (!currentLyrics || currentLyrics.type !== 'synced' || !currentLyrics.lines.length) {
        el.textContent = '';
        return;
      }
      const ms = (Number(d.elapsedMs) || 0) - lyricOffsetMs;
      let idx = -1;
      for (let i = 0; i < currentLyrics.lines.length; i++) {
        if (currentLyrics.lines[i].ms <= ms + 250) idx = i;
        else break;
      }
      el.textContent = idx >= 0 ? '“' + currentLyrics.lines[idx].text + '”' : '';
    };

    liveSnippet(els.aLyric);
    liveSnippet(els.mLyric);

    if (!currentLyrics) {
      if (force) els.lBody.innerHTML = '<div class="ss-lyric-status">Songtekst laden…</div>';
      return;
    }

    if (currentLyrics.type === 'none') {
      if (force || lastActiveLyricIdx !== -3) {
        lastActiveLyricIdx = -3;
        els.lBody.innerHTML = '<div class="ss-lyric-status">Geen songtekst gevonden voor dit nummer.</div>';
      }
      return;
    }

    if (currentLyrics.type === 'plain') {
      if (force || lastActiveLyricIdx !== -4) {
        lastActiveLyricIdx = -4;
        els.lBody.innerHTML = currentLyrics.lines
          .slice(0, 120)
          .map(line => '<div class="ss-lyric-line is-plain">' + escapeHtml(line) + '</div>')
          .join('');
        els.lBody.classList.add('is-plain');
      }
      return;
    }

    els.lBody.classList.remove('is-plain');
    const ms = (Number(d.elapsedMs) || 0) - lyricOffsetMs;
    let activeIdx = -1;
    for (let i = 0; i < currentLyrics.lines.length; i++) {
      if (currentLyrics.lines[i].ms <= ms + 250) activeIdx = i;
      else break;
    }
    if (!force && activeIdx === lastActiveLyricIdx) return;
    lastActiveLyricIdx = activeIdx;

    const lines = currentLyrics.lines;
    const start = Math.max(0, activeIdx - 2);
    const end = Math.min(lines.length, Math.max(5, activeIdx + 4));
    let html = '';
    for (let i = start; i < end; i++) {
      const cls = i === activeIdx
        ? 'ss-lyric-line is-active'
        : i < activeIdx
          ? 'ss-lyric-line is-past'
          : 'ss-lyric-line is-next';
      html += '<div class="' + cls + '">' + escapeHtml(lines[i].text) + '</div>';
    }
    els.lBody.innerHTML = html;
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function updateSongVisuals() {
    const d = latestData;
    currentHue = hashHue((d.trackId || '') + '|' + (d.title || '') + '|' + (d.artist || ''));
    if (overlay) {
      overlay.style.setProperty('--ss-hue', String(currentHue));
    }
    if (d.trackId && d.trackId !== currentArtTrackId) {
      currentArtTrackId = d.trackId;
      applyArtwork('');
      fetchArtwork(d.trackId).then(url => {
        if (d.trackId === currentArtTrackId) {
          applyArtwork(url);
        }
      });
    } else if (!d.trackId && currentArtTrackId) {
      currentArtTrackId = '';
      applyArtwork('');
    }

    const lKey = (d.artist || '') + '|' + (d.title || '');
    if (d.title && d.artist && lKey !== currentLyricsKey) {
      currentLyricsKey = lKey;
      currentLyrics = null;
      lastActiveLyricIdx = -2;
      renderLyrics(true);
      fetchLyrics(d.title, d.artist, d.durationMs).then(result => {
        if (lKey === currentLyricsKey) {
          currentLyrics = result;
          lastActiveLyricIdx = -2;
          renderLyrics(true);
        }
      });
    }
  }

  function injectStyles() {
    if (document.getElementById('ss-styles')) return;
    const style = document.createElement('style');
    style.id = 'ss-styles';
    style.textContent = `
      .ss-overlay {
        --ss-hue: 42;
        position: fixed;
        inset: 0;
        z-index: 9999;
        display: none;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        overflow: hidden;
        background: #0b101d;
        color: #f7eedf;
        font-family: 'DM Sans', system-ui, -apple-system, sans-serif;
        user-select: none;
        padding: 32px 24px 96px;
      }
      .ss-overlay.is-open { display: flex; }
      .ss-overlay.is-idle { cursor: none; }

      .ss-backdrop {
        position: absolute;
        inset: -12%;
        background-size: cover;
        background-position: center;
        filter: blur(56px) saturate(1.35) brightness(0.42);
        transform: scale(1.08);
        opacity: 0;
        transition: opacity 1.1s ease, background-image 0.8s ease;
        pointer-events: none;
        z-index: 0;
        animation: ss-breathe 22s ease-in-out infinite alternate;
      }
      .ss-backdrop.has-art { opacity: 1; }
      .ss-overlay.theme-cassette .ss-backdrop,
      .ss-overlay.theme-minimal .ss-backdrop { display: none; }
      .ss-overlay.theme-visualizer .ss-backdrop.has-art { opacity: 0.45; }
      .ss-overlay.theme-vinyl .ss-backdrop.has-art { opacity: 0.65; }
      .ss-overlay.theme-lyrics .ss-backdrop.has-art { opacity: 0.78; }

      @keyframes ss-breathe {
        from { transform: scale(1.06) translate(-1%, -1%); }
        to { transform: scale(1.16) translate(1%, 1%); }
      }

      .ss-backdrop-vignette {
        position: absolute;
        inset: 0;
        background: radial-gradient(circle at 50% 44%, rgba(11, 16, 29, 0.25) 0%, rgba(7, 10, 18, 0.78) 100%);
        pointer-events: none;
        z-index: 0;
      }
      .ss-overlay.theme-cassette .ss-backdrop-vignette,
      .ss-overlay.theme-minimal .ss-backdrop-vignette { display: none; }

      .ss-overlay.theme-artwork {
        background: radial-gradient(circle at 50% 35%, hsl(var(--ss-hue), 45%, 18%) 0%, #090d16 72%);
      }
      .ss-overlay.theme-lyrics {
        background: radial-gradient(circle at 50% 35%, hsl(var(--ss-hue), 45%, 16%) 0%, #080b13 72%);
      }
      .ss-overlay.theme-vinyl {
        background: radial-gradient(circle at 50% 42%, hsl(var(--ss-hue), 38%, 16%) 0%, #080b12 72%);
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
        background: radial-gradient(circle at 50% 70%, hsl(var(--ss-hue), 42%, 15%) 0%, #070a12 70%);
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
        z-index: 1;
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
        opacity: 0.8;
        z-index: 3;
        transition: opacity 0.35s ease;
      }

      .ss-stage {
        position: relative;
        z-index: 2;
        width: 100%;
        max-width: 1040px;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        text-align: center;
        gap: 20px;
        transition: transform 2.4s ease-in-out;
      }

      .ss-panel { display: none; width: 100%; flex-direction: column; align-items: center; gap: 22px; }
      .ss-overlay.theme-artwork .ss-panel-artwork { display: flex; }
      .ss-overlay.theme-vinyl .ss-panel-vinyl { display: flex; }
      .ss-overlay.theme-cassette .ss-panel-cassette { display: flex; }
      .ss-overlay.theme-visualizer .ss-panel-visualizer { display: flex; }
      .ss-overlay.theme-lyrics .ss-panel-lyrics { display: flex; }
      .ss-overlay.theme-minimal .ss-panel-minimal { display: flex; }

      /* LYRICS THEME */
      .ss-lyrics-head {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 14px;
        flex-wrap: wrap;
        text-align: left;
      }
      .ss-lyrics-mini-cover {
        width: 58px;
        height: 58px;
        border-radius: 12px;
        object-fit: cover;
        border: 2px solid rgba(255, 255, 255, 0.25);
        display: none;
        flex: 0 0 auto;
      }
      .ss-lyrics-meta-title {
        font-family: 'Bricolage Grotesque', system-ui, sans-serif;
        font-weight: 800;
        font-size: clamp(1.1rem, 2.4vw, 1.55rem);
        line-height: 1.1;
      }
      .ss-lyrics-meta-sub {
        font-family: 'IBM Plex Mono', ui-monospace, monospace;
        font-size: 0.72rem;
        letter-spacing: 0.08em;
        text-transform: uppercase;
        opacity: 0.75;
        margin-top: 3px;
      }
      .ss-lyrics-body {
        width: min(820px, 92vw);
        min-height: 220px;
        max-height: 52vh;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 14px;
        text-align: center;
        overflow: hidden;
        padding: 8px 6px;
      }
      .ss-lyrics-body.is-plain {
        justify-content: flex-start;
        overflow-y: auto;
        mask-image: linear-gradient(to bottom, transparent 0%, #000 10%, #000 90%, transparent 100%);
        -webkit-mask-image: linear-gradient(to bottom, transparent 0%, #000 10%, #000 90%, transparent 100%);
      }
      .ss-lyric-line {
        font-family: 'Bricolage Grotesque', system-ui, sans-serif;
        font-weight: 700;
        line-height: 1.2;
        letter-spacing: -0.02em;
        transition: opacity 0.35s ease, transform 0.35s ease, color 0.35s ease;
        max-width: 24ch;
        text-wrap: balance;
      }
      .ss-lyric-line.is-active {
        font-size: clamp(1.55rem, 4.1vw, 2.8rem);
        color: #f2c75c;
        opacity: 1;
        transform: scale(1.02);
        text-shadow: 0 4px 28px rgba(0, 0, 0, 0.55);
      }
      .ss-lyric-line.is-past {
        font-size: clamp(1rem, 2.1vw, 1.35rem);
        opacity: 0.36;
      }
      .ss-lyric-line.is-next {
        font-size: clamp(1.05rem, 2.3vw, 1.45rem);
        opacity: 0.56;
      }
      .ss-lyric-line.is-plain {
        font-size: clamp(1rem, 2.2vw, 1.35rem);
        opacity: 0.85;
      }
      .ss-lyric-status {
        font-family: 'IBM Plex Mono', ui-monospace, monospace;
        font-size: 0.86rem;
        opacity: 0.72;
      }
      .ss-lyric-snippet {
        font-family: 'Bricolage Grotesque', system-ui, sans-serif;
        font-weight: 700;
        font-size: clamp(0.95rem, 1.9vw, 1.25rem);
        color: #f6e3a8;
        opacity: 0.92;
        min-height: 1.3em;
        max-width: 34ch;
        text-wrap: balance;
      }

      /* ARTWORK THEME (TV / Living Room ambient mode) */
      .ss-artwork-layout {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: clamp(24px, 5vw, 56px);
        flex-wrap: wrap;
        width: 100%;
      }
      .ss-cover-frame {
        position: relative;
        width: clamp(220px, 32vw, 380px);
        aspect-ratio: 1 / 1;
        border-radius: 22px;
        overflow: hidden;
        background: linear-gradient(135deg, hsl(var(--ss-hue), 55%, 28%), hsl(calc(var(--ss-hue) + 45), 55%, 18%));
        border: 3px solid rgba(255, 255, 255, 0.22);
        box-shadow: 0 28px 80px rgba(0, 0, 0, 0.58);
        flex: 0 0 auto;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .ss-cover-img {
        width: 100%;
        height: 100%;
        object-fit: cover;
        display: none;
      }
      .ss-cover-fallback {
        position: absolute;
        font-family: 'Bricolage Grotesque', system-ui, sans-serif;
        font-weight: 800;
        font-size: clamp(2.5rem, 6vw, 4.5rem);
        color: rgba(255, 255, 255, 0.35);
      }
      .ss-artwork-info {
        flex: 1 1 320px;
        max-width: 540px;
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        text-align: left;
        gap: 12px;
      }
      @media (max-width: 720px) {
        .ss-artwork-info { align-items: center; text-align: center; }
      }

      /* Shared typography */
      .ss-rank {
        font-family: 'Bricolage Grotesque', system-ui, sans-serif;
        font-weight: 800;
        font-size: clamp(2.6rem, 6.2vw, 4.8rem);
        line-height: 0.95;
        letter-spacing: -0.04em;
        color: #f2c75c;
      }
      .ss-overlay.theme-cassette .ss-rank { color: #b18625; }
      .ss-overlay.theme-minimal .ss-rank { color: hsl(var(--ss-hue), 72%, 72%); }

      .ss-title {
        font-family: 'Bricolage Grotesque', system-ui, sans-serif;
        font-weight: 800;
        font-size: clamp(1.85rem, 4.8vw, 3.6rem);
        line-height: 1.04;
        letter-spacing: -0.03em;
        max-width: 18ch;
        margin: 0;
        text-wrap: balance;
      }
      .ss-artist {
        font-size: clamp(1.05rem, 2.3vw, 1.5rem);
        opacity: 0.84;
        margin: 0;
      }
      .ss-meta {
        font-family: 'IBM Plex Mono', ui-monospace, monospace;
        font-size: clamp(0.74rem, 1.35vw, 0.9rem);
        letter-spacing: 0.12em;
        text-transform: uppercase;
        opacity: 0.78;
      }
      .ss-countdown-big {
        font-family: 'IBM Plex Mono', ui-monospace, monospace;
        font-weight: 700;
        font-size: clamp(1.3rem, 3.2vw, 2.35rem);
        letter-spacing: 0.04em;
        color: #f2c75c;
        margin-top: 2px;
      }
      .ss-overlay.theme-cassette .ss-countdown-big { color: #141a2a; }
      .ss-next-line {
        font-family: 'IBM Plex Mono', ui-monospace, monospace;
        font-size: 0.76rem;
        letter-spacing: 0.04em;
        opacity: 0.74;
        margin-top: 2px;
      }

      .ss-progress {
        width: min(560px, 88vw);
        height: 10px;
        border-radius: 999px;
        background: rgba(247, 238, 223, 0.18);
        overflow: hidden;
        border: 1.5px solid rgba(247, 238, 223, 0.28);
      }
      .ss-artwork-info .ss-progress,
      .ss-artwork-info .ss-progress-labels {
        width: 100%;
        max-width: 480px;
      }
      .ss-overlay.theme-cassette .ss-progress {
        background: #fffaf0;
        border: 2px solid #141a2a;
        height: 12px;
      }
      .ss-progress-fill {
        height: 100%;
        width: 0%;
        background: linear-gradient(90deg, hsl(var(--ss-hue), 72%, 52%), #f2c75c);
        transition: width 0.25s linear;
      }
      .ss-progress-labels {
        width: min(560px, 88vw);
        display: flex;
        justify-content: space-between;
        font-family: 'IBM Plex Mono', ui-monospace, monospace;
        font-size: 0.74rem;
        opacity: 0.78;
        margin-top: -12px;
      }
      .ss-artwork-info .ss-progress-labels { margin-top: -4px; }

      /* VINYL THEME */
      .ss-turntable {
        position: relative;
        width: min(300px, 64vw, 38vh);
        height: min(300px, 64vw, 38vh);
        margin-top: 12px;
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
        box-shadow: 0 22px 60px rgba(0, 0, 0, 0.58), inset 0 0 0 4px rgba(255, 255, 255, 0.06);
        display: flex;
        align-items: center;
        justify-content: center;
        animation: ss-spin 9s linear infinite;
        position: relative;
      }
      .ss-vinyl-label {
        position: relative;
        width: 46%;
        height: 46%;
        border-radius: 50%;
        background: radial-gradient(circle at 35% 30%, #f6d57a, #b18625);
        color: #141a2a;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        padding: 12px;
        text-align: center;
        overflow: hidden;
        box-shadow: inset 0 0 0 3px rgba(20, 26, 42, 0.25);
      }
      .ss-vinyl-cover {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        object-fit: cover;
        display: none;
      }
      .ss-vinyl-label-rank {
        position: relative;
        z-index: 1;
        font-family: 'Bricolage Grotesque', system-ui, sans-serif;
        font-weight: 800;
        font-size: clamp(0.95rem, 2.8vw, 1.35rem);
        line-height: 1;
        background: rgba(20, 26, 42, 0.72);
        color: #f2c75c;
        padding: 3px 8px;
        border-radius: 999px;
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
        top: 4%;
        left: 102%;
        width: 8px;
        height: 68%;
        margin-left: -4px;
        background: linear-gradient(180deg, #e5e7eb, #9ca3af);
        border-radius: 999px;
        transform-origin: 50% 0%;
        transform: rotate(7.5deg);
        box-shadow: 0 6px 14px rgba(0, 0, 0, 0.45);
        transition: transform 0.6s ease;
        z-index: 4;
      }
      .ss-tonearm::before {
        content: '';
        position: absolute;
        left: 50%;
        top: -14px;
        transform: translateX(-50%);
        width: 28px;
        height: 28px;
        border-radius: 50%;
        background: #f2c75c;
        border: 3px solid #141a2a;
        box-shadow: 0 4px 10px rgba(0, 0, 0, 0.4);
      }
      .ss-tonearm::after {
        content: '';
        position: absolute;
        left: 50%;
        bottom: -8px;
        transform: translateX(-50%) rotate(18deg);
        width: 14px;
        height: 20px;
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
        width: min(640px, 92vw);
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
      .ss-cassette-head {
        display: flex;
        align-items: center;
        gap: 14px;
      }
      .ss-cassette-cover {
        width: 68px;
        height: 68px;
        border-radius: 10px;
        border: 2.5px solid #141a2a;
        object-fit: cover;
        flex: 0 0 auto;
        display: none;
      }
      .ss-cassette-song {
        font-family: 'Bricolage Grotesque', system-ui, sans-serif;
        font-weight: 800;
        font-size: clamp(1.3rem, 3.4vw, 2.05rem);
        letter-spacing: -0.02em;
        line-height: 1.08;
        color: #141a2a;
      }
      .ss-cassette-artist {
        font-size: clamp(0.95rem, 2vw, 1.15rem);
        color: #2b3348;
        margin-top: 3px;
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
        z-index: 1;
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
        gap: 6px;
        flex-wrap: nowrap;
        justify-content: center;
        background: rgba(20, 26, 42, 0.9);
        border: 2px solid rgba(247, 238, 223, 0.35);
        border-radius: 999px;
        padding: 6px 10px;
        backdrop-filter: blur(8px);
        transition: opacity 0.35s ease;
        width: max-content;
        max-width: calc(100vw - 24px);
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
        font-size: 0.66rem;
        font-weight: 700;
        letter-spacing: 0.07em;
        text-transform: uppercase;
        padding: 7px 10px;
        border-radius: 999px;
        cursor: pointer;
        white-space: nowrap;
        flex: 0 0 auto;
        transition: background 0.15s ease, color 0.15s ease;
      }
      .ss-ctrl-btn:hover { background: rgba(247, 238, 223, 0.14); }
      .ss-ctrl-btn.active {
        background: #f2c75c;
        color: #141a2a;
      }
      .ss-ctrl-btn.is-live {
        background: #22c55e;
        color: #052e16;
      }
      .ss-ctrl-audio {
        display: none;
      }
      .ss-overlay.theme-visualizer .ss-ctrl-audio {
        display: inline-flex;
      }
      .ss-ctrl-lyrics {
        display: none;
      }
      .ss-overlay.theme-lyrics .ss-ctrl-lyrics {
        display: inline-flex;
        align-items: center;
      }
      .ss-offset-group {
        gap: 2px;
        background: rgba(247, 238, 223, 0.08);
        border-radius: 999px;
        padding: 2px;
      }
      .ss-offset-val {
        font-family: 'IBM Plex Mono', ui-monospace, monospace;
        font-size: 0.66rem;
        font-weight: 700;
        color: #f2c75c;
        min-width: 44px;
        text-align: center;
        cursor: pointer;
        border: 0;
        background: transparent;
        padding: 4px 4px;
      }

      .ss-controls-themes,
      .ss-controls-actions {
        display: flex;
        align-items: center;
        gap: 6px;
      }

      /* Tablet & mobile-friendly bottom dock */
      @media (max-width: 920px) {
        .ss-overlay {
          padding: 58px 16px 128px;
        }
        .ss-top-bar {
          top: 14px;
          left: 14px;
          right: 14px;
          font-size: 0.66rem;
        }
        .ss-controls {
          bottom: 12px;
          width: calc(100vw - 20px);
          max-width: none;
          border-radius: 20px;
          padding: 8px;
          flex-direction: column;
          gap: 6px;
        }
        .ss-ctrl-sep { display: none; }
        .ss-controls-themes {
          width: 100%;
          overflow-x: auto;
          -webkit-overflow-scrolling: touch;
          scrollbar-width: none;
          flex-wrap: nowrap;
          justify-content: flex-start;
          padding-bottom: 2px;
        }
        .ss-controls-themes::-webkit-scrollbar { display: none; }
        .ss-controls-themes .ss-ctrl-btn {
          flex: 0 0 auto;
          white-space: nowrap;
          padding: 7px 11px;
          font-size: 0.66rem;
        }
        .ss-controls-actions {
          width: 100%;
          justify-content: space-between;
          gap: 6px;
        }
        .ss-controls-actions .ss-ctrl-btn {
          flex: 1 1 auto;
          text-align: center;
          padding: 7px 8px;
          font-size: 0.64rem;
          white-space: nowrap;
          background: rgba(247, 238, 223, 0.08);
        }
        .ss-controls-actions .ss-ctrl-close {
          background: rgba(239, 68, 68, 0.24);
        }
        .ss-lyrics-body {
          max-height: 44vh;
        }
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
        .ss-vinyl-disc, .ss-reel, .ss-backdrop { animation: none !important; }
      }
    `;
    document.head.appendChild(style);
  }

  function buildOverlay() {
    if (mounted) return;
    mounted = true;
    injectStyles();
    theme = loadTheme();
    lyricOffsetMs = loadLyricOffset();

    overlay = document.createElement('div');
    overlay.className = 'ss-overlay theme-' + theme;
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Screensaver');

    overlay.innerHTML = `
      <div class="ss-backdrop" id="ss-backdrop"></div>
      <div class="ss-backdrop-vignette"></div>
      <canvas class="ss-canvas" id="ss-canvas"></canvas>

      <div class="ss-top-bar">
        <span>Ultimate List Libanon · Aftellen naar #1</span>
        <span id="ss-top-clock">—:—:—</span>
      </div>

      <div class="ss-stage" id="ss-stage">
        <!-- ARTWORK (default, song-specific!) -->
        <div class="ss-panel ss-panel-artwork">
          <div class="ss-artwork-layout">
            <div class="ss-cover-frame">
              <span class="ss-cover-fallback" id="ss-a-fallback">#—</span>
              <img class="ss-cover-img" id="ss-a-cover" alt="" />
            </div>
            <div class="ss-artwork-info">
              <div class="ss-meta" id="ss-a-pos">Ultimate List Libanon</div>
              <div class="ss-rank" id="ss-a-rank">#—</div>
              <h2 class="ss-title" id="ss-a-title">—</h2>
              <p class="ss-artist" id="ss-a-artist">—</p>
              <div class="ss-progress"><div class="ss-progress-fill" id="ss-a-fill"></div></div>
              <div class="ss-progress-labels">
                <span id="ss-a-time"></span>
                <span>00:00 op 1 jan 2027</span>
              </div>
              <div class="ss-countdown-big" id="ss-a-countdown">—</div>
              <div class="ss-lyric-snippet" id="ss-a-lyric"></div>
              <div class="ss-next-line" id="ss-a-next"></div>
            </div>
          </div>
        </div>

        <!-- VINYL -->
        <div class="ss-panel ss-panel-vinyl">
          <div class="ss-turntable">
            <div class="ss-vinyl-disc">
              <div class="ss-vinyl-label">
                <img class="ss-vinyl-cover" id="ss-v-cover" alt="" />
                <div class="ss-vinyl-label-rank" id="ss-v-label-rank">#—</div>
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
          <div class="ss-next-line" id="ss-v-next"></div>
        </div>

        <!-- CASSETTE -->
        <div class="ss-panel ss-panel-cassette">
          <div class="ss-cassette">
            <div class="ss-cassette-sticker">
              <div class="ss-cassette-sticker-top">
                <span id="ss-c-pos">Aftellijst —</span>
                <span id="ss-c-rank">Rank #—</span>
              </div>
              <div class="ss-cassette-head">
                <img class="ss-cassette-cover" id="ss-c-cover" alt="" />
                <div>
                  <div class="ss-cassette-song" id="ss-c-title">—</div>
                  <div class="ss-cassette-artist" id="ss-c-artist">—</div>
                </div>
              </div>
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
          <div class="ss-next-line" id="ss-z-next"></div>
        </div>

        <!-- LYRICS -->
        <div class="ss-panel ss-panel-lyrics">
          <div class="ss-lyrics-head">
            <img class="ss-lyrics-mini-cover" id="ss-l-cover" alt="" />
            <div>
              <div class="ss-lyrics-meta-title" id="ss-l-title">—</div>
              <div class="ss-lyrics-meta-sub" id="ss-l-sub">Ultimate List Libanon</div>
            </div>
          </div>
          <div class="ss-lyrics-body" id="ss-l-body">
            <div class="ss-lyric-status">Songtekst laden…</div>
          </div>
          <div class="ss-progress"><div class="ss-progress-fill" id="ss-l-fill"></div></div>
          <div class="ss-progress-labels">
            <span id="ss-l-time"></span>
            <span id="ss-l-countdown">—</span>
          </div>
        </div>

        <!-- MINIMAL -->
        <div class="ss-panel ss-panel-minimal">
          <div class="ss-meta" id="ss-m-pos">Ultimate List Libanon</div>
          <div class="ss-rank" id="ss-m-rank">#—</div>
          <h2 class="ss-title" id="ss-m-title">—</h2>
          <p class="ss-artist" id="ss-m-artist">—</p>
          <div class="ss-lyric-snippet" id="ss-m-lyric"></div>
          <div class="ss-progress"><div class="ss-progress-fill" id="ss-m-fill"></div></div>
          <div class="ss-countdown-big" id="ss-m-countdown">—</div>
          <div class="ss-next-line" id="ss-m-next"></div>
        </div>
      </div>

      <div class="ss-controls">
        <div class="ss-controls-themes">
          ${THEMES.map(t => `<button type="button" class="ss-ctrl-btn" data-ss-theme="${t.id}">${t.label}</button>`).join('')}
        </div>
        <span class="ss-ctrl-sep"></span>
        <div class="ss-controls-actions">
          <button type="button" class="ss-ctrl-btn ss-ctrl-audio" id="ss-mic-btn" title="Reageer live op muziek via microfoon">Mic: Uit</button>
          <button type="button" class="ss-ctrl-btn ss-ctrl-audio" id="ss-sys-btn" title="Reageer op tabblad- of schermaudio (desktop)">Tab: Uit</button>
          <div class="ss-ctrl-lyrics ss-offset-group" title="Vertraag (+) of versnel (−) de songtekst">
            <button type="button" class="ss-ctrl-btn" id="ss-loff-minus" aria-label="Tekst 0,5 seconde eerder">−0.5s</button>
            <button type="button" class="ss-offset-val" id="ss-loff-val" title="Klik om te resetten naar 0.0s">0.0s</button>
            <button type="button" class="ss-ctrl-btn" id="ss-loff-plus" aria-label="Tekst 0,5 seconde later">+0.5s</button>
          </div>
          <button type="button" class="ss-ctrl-btn" id="ss-fs-btn">Volledig</button>
          <button type="button" class="ss-ctrl-btn ss-ctrl-close" id="ss-close-btn">Sluiten</button>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);
    canvasEl = document.getElementById('ss-canvas');
    ctx = canvasEl.getContext('2d');

    els = {
      backdrop: document.getElementById('ss-backdrop'),
      stage: document.getElementById('ss-stage'),
      topClock: document.getElementById('ss-top-clock'),
      aCover: document.getElementById('ss-a-cover'),
      aFallback: document.getElementById('ss-a-fallback'),
      aPos: document.getElementById('ss-a-pos'),
      aRank: document.getElementById('ss-a-rank'),
      aTitle: document.getElementById('ss-a-title'),
      aArtist: document.getElementById('ss-a-artist'),
      aFill: document.getElementById('ss-a-fill'),
      aTime: document.getElementById('ss-a-time'),
      aCountdown: document.getElementById('ss-a-countdown'),
      aLyric: document.getElementById('ss-a-lyric'),
      aNext: document.getElementById('ss-a-next'),
      vCover: document.getElementById('ss-v-cover'),
      vLabelRank: document.getElementById('ss-v-label-rank'),
      vTitle: document.getElementById('ss-v-title'),
      vArtist: document.getElementById('ss-v-artist'),
      vFill: document.getElementById('ss-v-fill'),
      vTime: document.getElementById('ss-v-time'),
      vPos: document.getElementById('ss-v-pos'),
      vCountdown: document.getElementById('ss-v-countdown'),
      vNext: document.getElementById('ss-v-next'),
      tonearm: document.getElementById('ss-tonearm'),
      cCover: document.getElementById('ss-c-cover'),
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
      zNext: document.getElementById('ss-z-next'),
      lCover: document.getElementById('ss-l-cover'),
      lTitle: document.getElementById('ss-l-title'),
      lSub: document.getElementById('ss-l-sub'),
      lBody: document.getElementById('ss-l-body'),
      lFill: document.getElementById('ss-l-fill'),
      lTime: document.getElementById('ss-l-time'),
      lCountdown: document.getElementById('ss-l-countdown'),
      mPos: document.getElementById('ss-m-pos'),
      mRank: document.getElementById('ss-m-rank'),
      mTitle: document.getElementById('ss-m-title'),
      mArtist: document.getElementById('ss-m-artist'),
      mLyric: document.getElementById('ss-m-lyric'),
      mFill: document.getElementById('ss-m-fill'),
      mCountdown: document.getElementById('ss-m-countdown'),
      mNext: document.getElementById('ss-m-next'),
      micBtn: document.getElementById('ss-mic-btn'),
      sysBtn: document.getElementById('ss-sys-btn'),
      lOffMinus: document.getElementById('ss-loff-minus'),
      lOffVal: document.getElementById('ss-loff-val'),
      lOffPlus: document.getElementById('ss-loff-plus'),
      fsBtn: document.getElementById('ss-fs-btn'),
      closeBtn: document.getElementById('ss-close-btn')
    };

    overlay.querySelectorAll('[data-ss-theme]').forEach(btn => {
      btn.addEventListener('click', () => setTheme(btn.getAttribute('data-ss-theme')));
    });
    els.micBtn.addEventListener('click', () => toggleAudio('mic'));
    els.sysBtn.addEventListener('click', () => toggleAudio('system'));
    els.lOffMinus.addEventListener('click', () => adjustLyricOffset(-500));
    els.lOffPlus.addEventListener('click', () => adjustLyricOffset(500));
    els.lOffVal.addEventListener('click', () => {
      lyricOffsetMs = 0;
      saveLyricOffset(0);
      lastActiveLyricIdx = -2;
      updateOffsetUI();
      renderLyrics(true);
    });
    updateOffsetUI();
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
    updateSongVisuals();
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

  function updateAudioButtons() {
    if (!els.micBtn || !els.sysBtn) return;
    const micOn = audioMode === 'mic';
    const sysOn = audioMode === 'system';
    els.micBtn.textContent = micOn ? 'Mic: Live' : 'Mic: Uit';
    els.micBtn.classList.toggle('is-live', micOn);
    els.sysBtn.textContent = sysOn ? 'Tab: Live' : 'Tab: Uit';
    els.sysBtn.classList.toggle('is-live', sysOn);
  }

  function stopAudio() {
    if (audioStream) {
      audioStream.getTracks().forEach(tr => {
        try { tr.stop(); } catch {}
      });
      audioStream = null;
    }
    if (audioCtx) {
      try { audioCtx.close(); } catch {}
      audioCtx = null;
    }
    analyser = null;
    freqData = null;
    audioMode = 'off';
    bassEnergy = 0;
    updateAudioButtons();
  }

  async function toggleAudio(kind) {
    if (audioMode === kind) {
      stopAudio();
      return;
    }
    stopAudio();
    try {
      let stream;
      if (kind === 'mic') {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return;
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: { ideal: false },
            noiseSuppression: { ideal: false },
            autoGainControl: { ideal: false }
          }
        });
      } else {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) return;
        const display = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
        const audioTracks = display.getAudioTracks();
        if (!audioTracks.length) {
          display.getTracks().forEach(tr => tr.stop());
          return;
        }
        // Keep only audio track(s) active for analysis
        display.getVideoTracks().forEach(tr => tr.stop());
        stream = new MediaStream(audioTracks);
      }

      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) {
        stream.getTracks().forEach(tr => tr.stop());
        return;
      }
      audioCtx = new AC();
      if (audioCtx.state === 'suspended') {
        try { await audioCtx.resume(); } catch {}
      }
      const source = audioCtx.createMediaStreamSource(stream);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;
      analyser.minDecibels = -95;
      analyser.maxDecibels = -15;
      source.connect(analyser);
      freqData = new Uint8Array(analyser.frequencyBinCount);
      audioPeak = 0.2;
      audioStream = stream;
      audioMode = kind;
      stream.getTracks().forEach(tr => {
        tr.addEventListener('ended', () => {
          if (audioMode === kind) stopAudio();
        });
      });
      updateAudioButtons();
    } catch {
      stopAudio();
    }
  }

  function drawVisualizer(ts) {
    if (!open || !ctx || theme !== 'visualizer') return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    ctx.clearRect(0, 0, w, h);

    const t = ts * 0.001;
    const hue = currentHue;
    const hue2 = (hue + 48) % 360;

    let hasLive = false;
    let framePeak = 0;
    if (analyser && freqData && audioMode !== 'off') {
      if (audioCtx && audioCtx.state === 'suspended') {
        try { audioCtx.resume(); } catch {}
      }
      analyser.getByteFrequencyData(freqData);
      hasLive = true;
      let bassSum = 0;
      const bassBins = Math.min(10, freqData.length);
      for (let i = 0; i < bassBins; i++) bassSum += freqData[i];
      for (let i = 0; i < freqData.length; i++) {
        const v = freqData[i] / 255;
        if (v > framePeak) framePeak = v;
      }
      // Adaptive auto-gain so both quiet room music and loud speakers animate vividly
      audioPeak = Math.max(0.18, Math.max(framePeak, audioPeak * 0.985));
      const rawBass = (bassSum / (bassBins * 255)) / audioPeak;
      bassEnergy = bassEnergy * 0.7 + Math.min(1.2, rawBass) * 0.3;
    } else {
      bassEnergy *= 0.9;
    }

    const particleBoost = hasLive ? 1 + bassEnergy * 2.4 : 1;
    for (const p of particles) {
      p.y -= p.vy * particleBoost;
      if (p.y < -0.05) {
        p.y = 1.05;
        p.x = Math.random();
      }
      const px = p.x * w + Math.sin(t + p.phase) * 14;
      const py = p.y * h;
      const pr = p.r * (hasLive ? 1 + bassEnergy * 0.9 : 1);
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, Math.PI * 2);
      ctx.fillStyle = p.gold
        ? 'hsla(' + hue + ', 80%, 68%, ' + (hasLive ? (0.35 + bassEnergy * 0.5).toFixed(2) : '0.4') + ')'
        : 'hsla(' + hue2 + ', 75%, 64%, ' + (hasLive ? (0.32 + bassEnergy * 0.45).toFixed(2) : '0.38') + ')';
      ctx.fill();
    }

    const bars = w < 640 ? 28 : 48;
    const gap = 6;
    const barW = Math.max(4, (w - gap * (bars - 1)) / bars);
    const maxH = h * (hasLive ? 0.42 : 0.28);
    const seed = (latestData.rank || 1) * 0.37;
    if (smoothBars.length !== bars) smoothBars = new Array(bars).fill(0);

    for (let i = 0; i < bars; i++) {
      let level;
      if (hasLive) {
        // Mirror low-to-high frequencies symmetrically from center outward with adaptive gain
        const distFromCenter = Math.abs((i / (bars - 1)) - 0.5) * 2;
        const binIndex = Math.min(freqData.length - 1, Math.floor(distFromCenter * (freqData.length * 0.65)));
        const norm = Math.min(1, (freqData[binIndex] / 255) / audioPeak);
        // Subtle idle floor if the room is completely silent or mic is muted
        const floor = 0.06 + 0.04 * Math.sin(t * 2.2 + i * 0.4);
        level = Math.max(floor, norm);
        smoothBars[i] = smoothBars[i] * 0.42 + level * 0.58;
        level = smoothBars[i];
      } else {
        const centerDist = Math.abs((i / (bars - 1)) - 0.5) * 2;
        const envelope = 1 - centerDist * 0.55;
        const wave =
          0.5 +
          0.28 * Math.sin(t * 2.6 + i * 0.35 + seed) +
          0.22 * Math.sin(t * 4.3 - i * 0.22 + seed * 0.5);
        level = wave * envelope;
      }

      const barH = Math.max(10, level * maxH);
      const x = i * (barW + gap);
      const y = h - barH;
      const grad = ctx.createLinearGradient(0, y, 0, h);
      grad.addColorStop(0, 'hsla(' + hue + ', 82%, 70%, ' + (hasLive ? '0.9' : '0.78') + ')');
      grad.addColorStop(0.55, 'hsla(' + hue + ', 70%, 48%, 0.52)');
      grad.addColorStop(1, 'hsla(' + hue2 + ', 65%, 42%, 0.28)');
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, barW, barH);
    }
  }

  function loop(ts) {
    if (!open) return;
    if (theme === 'visualizer') {
      drawVisualizer(ts);
    } else if (theme === 'minimal' && els.stage) {
      const t = ts * 0.00018;
      els.stage.style.transform =
        'translate(' + (Math.sin(t) * 18).toFixed(1) + 'px,' + (Math.cos(t * 0.7) * 14).toFixed(1) + 'px)';
    } else if (els.stage) {
      els.stage.style.transform = '';
    }
    rafId = requestAnimationFrame(loop);
  }

  function setTheme(id) {
    if (!THEMES.some(t => t.id === id)) id = 'artwork';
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
    const nextText = d.nextTitle
      ? 'Straks: #' + d.nextRankFormatted + ' ' + d.nextTitle + ' – ' + d.nextArtist
      : '';

    els.topClock.textContent = d.clock || '—:—:—';

    // Artwork
    els.aFallback.textContent = rankStr;
    els.aPos.textContent = posStr;
    els.aRank.textContent = rankStr;
    els.aTitle.textContent = d.title || '—';
    els.aArtist.textContent = d.artist || '—';
    els.aFill.style.width = pct.toFixed(2) + '%';
    els.aTime.textContent = d.timeLabel || '';
    els.aCountdown.textContent = d.countdown || '—';
    els.aNext.textContent = nextText;

    // Vinyl
    els.vLabelRank.textContent = rankStr;
    els.vTitle.textContent = d.title || '—';
    els.vArtist.textContent = d.artist || '—';
    els.vFill.style.width = pct.toFixed(2) + '%';
    els.vTime.textContent = d.timeLabel || '';
    els.vPos.textContent = posStr;
    els.vCountdown.textContent = d.countdown || '—';
    els.vNext.textContent = nextText;
    // 0% -> 7.5deg (outermost groove, r≈48%), 100% -> 30deg (inner groove next to label, r≈22%)
    const armDeg = 7.5 + (pct / 100) * 22.5;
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
    els.zNext.textContent = nextText;

    // Lyrics
    els.lTitle.textContent = rankStr + ' · ' + (d.title || '—');
    els.lSub.textContent = (d.artist || '—') + ' · ' + posStr;
    els.lFill.style.width = pct.toFixed(2) + '%';
    els.lTime.textContent = d.timeLabel || '';
    els.lCountdown.textContent = d.countdown || '—';
    renderLyrics(false);

    // Minimal
    els.mPos.textContent = posStr;
    els.mRank.textContent = rankStr;
    els.mTitle.textContent = d.title || '—';
    els.mArtist.textContent = d.artist || '—';
    els.mFill.style.width = pct.toFixed(2) + '%';
    els.mCountdown.textContent = d.countdown || '—';
    els.mNext.textContent = nextText;
  }

  function update(data) {
    latestData = Object.assign({}, latestData, data);
    if (open) {
      updateSongVisuals();
      renderData();
    }
  }

  function show() {
    buildOverlay();
    open = true;
    overlay.classList.add('is-open');
    document.body.style.overflow = 'hidden';
    resizeCanvas();
    updateSongVisuals();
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
    stopAudio();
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
