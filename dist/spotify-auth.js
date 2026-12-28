(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.SpotifySync = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Public Spotify Developer App Client ID (safe in frontend when using PKCE — NO client secret!)
  // Configure this after creating an app at https://developer.spotify.com/dashboard
  const DEFAULT_CLIENT_ID = '0d3912b43726477195bff8c2634e2668';
  const SCOPES = 'user-modify-playback-state user-read-playback-state';
  const STORAGE_TOKEN = 'aftellen-spotify-token';
  const STORAGE_CLIENT_ID = 'aftellen-spotify-client-id';
  const STORAGE_VERIFIER = 'aftellen-spotify-pkce-verifier';
  const STORAGE_STATE = 'aftellen-spotify-oauth-state';
  const CLIENT_ID_RE = /^[a-f0-9]{32}$/i;

  function getClientId() {
    try {
      const params = new URLSearchParams(location.search);
      const fromQuery = params.get('spotify_client_id');
      if (fromQuery && CLIENT_ID_RE.test(fromQuery.trim())) {
        localStorage.setItem(STORAGE_CLIENT_ID, fromQuery.trim());
        return fromQuery.trim();
      }
      const fromStorage = localStorage.getItem(STORAGE_CLIENT_ID);
      if (fromStorage && CLIENT_ID_RE.test(fromStorage.trim())) {
        return fromStorage.trim();
      }
    } catch {}
    return DEFAULT_CLIENT_ID && CLIENT_ID_RE.test(DEFAULT_CLIENT_ID.trim())
      ? DEFAULT_CLIENT_ID.trim()
      : '';
  }

  function isConfigured() {
    return Boolean(getClientId());
  }

  function getRedirectUri() {
    if (typeof location === 'undefined') return '';
    return location.origin + location.pathname;
  }

  function readToken() {
    try {
      const raw = localStorage.getItem(STORAGE_TOKEN);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  function saveToken(data) {
    const now = Date.now();
    const record = {
      access_token: data.access_token,
      refresh_token: data.refresh_token || (readToken() && readToken().refresh_token) || '',
      expires_at: now + (Number(data.expires_in) || 3600) * 1000 - 30000
    };
    try {
      localStorage.setItem(STORAGE_TOKEN, JSON.stringify(record));
    } catch {}
    return record;
  }

  function logout() {
    try {
      localStorage.removeItem(STORAGE_TOKEN);
      sessionStorage.removeItem(STORAGE_VERIFIER);
      sessionStorage.removeItem(STORAGE_STATE);
    } catch {}
  }

  function isConnected() {
    const tok = readToken();
    return Boolean(tok && (tok.access_token || tok.refresh_token));
  }

  function randomString(length) {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    const bytes = new Uint8Array(length);
    crypto.getRandomValues(bytes);
    let out = '';
    for (let i = 0; i < length; i++) {
      out += chars[bytes[i] % chars.length];
    }
    return out;
  }

  async function sha256Base64Url(plain) {
    const data = new TextEncoder().encode(plain);
    const digest = await crypto.subtle.digest('SHA-256', data);
    const bytes = new Uint8Array(digest);
    let str = '';
    for (let i = 0; i < bytes.length; i++) {
      str += String.fromCharCode(bytes[i]);
    }
    return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  async function login() {
    const clientId = getClientId();
    if (!clientId) {
      throw new Error('Nog geen Spotify Client ID ingesteld. Maak een app aan op developer.spotify.com/dashboard.');
    }
    const verifier = randomString(64);
    const state = randomString(24);
    const challenge = await sha256Base64Url(verifier);
    try {
      sessionStorage.setItem(STORAGE_VERIFIER, verifier);
      sessionStorage.setItem(STORAGE_STATE, state);
    } catch {}

    const params = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      scope: SCOPES,
      code_challenge_method: 'S256',
      code_challenge: challenge,
      state,
      redirect_uri: getRedirectUri()
    });
    location.href = 'https://accounts.spotify.com/authorize?' + params.toString();
  }

  function cleanAuthParamsFromUrl() {
    try {
      const url = new URL(location.href);
      url.searchParams.delete('code');
      url.searchParams.delete('state');
      url.searchParams.delete('error');
      url.searchParams.delete('spotify_client_id');
      history.replaceState({}, document.title, url.pathname + url.search + url.hash);
    } catch {}
  }

  async function handleCallback() {
    if (typeof location === 'undefined') return { handled: false };
    const params = new URLSearchParams(location.search);
    const error = params.get('error');
    if (error) {
      cleanAuthParamsFromUrl();
      return { handled: true, ok: false, message: 'Spotify-login geannuleerd (' + error + ').' };
    }
    const code = params.get('code');
    if (!code) return { handled: false };

    const state = params.get('state');
    const expectedState = sessionStorage.getItem(STORAGE_STATE);
    const verifier = sessionStorage.getItem(STORAGE_VERIFIER);
    const clientId = getClientId();

    cleanAuthParamsFromUrl();

    if (!clientId || !verifier || (expectedState && state !== expectedState)) {
      return { handled: true, ok: false, message: 'Inlogsessie ongeldig of verlopen. Probeer opnieuw.' };
    }

    const body = new URLSearchParams({
      client_id: clientId,
      grant_type: 'authorization_code',
      code,
      redirect_uri: getRedirectUri(),
      code_verifier: verifier
    });

    const resp = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString()
    });

    try {
      sessionStorage.removeItem(STORAGE_VERIFIER);
      sessionStorage.removeItem(STORAGE_STATE);
    } catch {}

    if (!resp.ok) {
      return { handled: true, ok: false, message: 'Kon niet inloggen bij Spotify (HTTP ' + resp.status + ').' };
    }

    const data = await resp.json();
    saveToken(data);
    return { handled: true, ok: true, message: 'Verbonden met Spotify! Klik om direct in de afspeellijst te starten.' };
  }

  async function getValidToken() {
    const tok = readToken();
    if (!tok) return null;
    if (tok.access_token && Date.now() < tok.expires_at) {
      return tok.access_token;
    }
    const clientId = getClientId();
    if (!tok.refresh_token || !clientId) {
      logout();
      return null;
    }
    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: tok.refresh_token,
      client_id: clientId
    });
    const resp = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString()
    });
    if (!resp.ok) {
      logout();
      return null;
    }
    const data = await resp.json();
    const updated = saveToken(data);
    return updated.access_token;
  }

  async function startInPlaylist(playlistId, trackId, positionMs) {
    const token = await getValidToken();
    if (!token) {
      return { ok: false, code: 401, message: 'Sessie verlopen. Log opnieuw in bij Spotify.' };
    }

    // Try to find an active Spotify device (or the first available one)
    let deviceId = '';
    let deviceName = '';
    try {
      const devResp = await fetch('https://api.spotify.com/v1/me/player/devices', {
        headers: { Authorization: 'Bearer ' + token }
      });
      if (devResp.status === 401) {
        logout();
        return { ok: false, code: 401, message: 'Sessie verlopen. Log opnieuw in bij Spotify.' };
      }
      if (devResp.ok) {
        const devData = await devResp.json();
        const devices = Array.isArray(devData.devices) ? devData.devices : [];
        const active = devices.find(d => d.is_active) || devices[0];
        if (active) {
          deviceId = active.id || '';
          deviceName = active.name || '';
        } else {
          return {
            ok: false,
            code: 404,
            message: 'Geen actief Spotify-apparaat gevonden. Open eerst de Spotify-app op je computer of telefoon en probeer opnieuw.'
          };
        }
      }
    } catch {}

    const url = 'https://api.spotify.com/v1/me/player/play' + (deviceId ? '?device_id=' + encodeURIComponent(deviceId) : '');
    const playResp = await fetch(url, {
      method: 'PUT',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        context_uri: 'spotify:playlist:' + playlistId,
        offset: { uri: 'spotify:track:' + trackId },
        position_ms: Math.max(0, Math.floor(Number(positionMs) || 0))
      })
    });

    if (playResp.status === 204 || playResp.ok) {
      return {
        ok: true,
        deviceName,
        message: 'Gestart in de afspeellijst' + (deviceName ? ' op ' + deviceName : '') + '!'
      };
    }

    if (playResp.status === 401) {
      logout();
      return { ok: false, code: 401, message: 'Sessie verlopen. Log opnieuw in bij Spotify.' };
    }
    if (playResp.status === 403) {
      return { ok: false, code: 403, message: 'Direct afspelen in Spotify vereist Spotify Premium.' };
    }
    if (playResp.status === 404) {
      return {
        ok: false,
        code: 404,
        message: 'Geen actief Spotify-apparaat gevonden. Open eerst de Spotify-app op je computer of telefoon.'
      };
    }
    if (playResp.status === 429) {
      return { ok: false, code: 429, message: 'Te veel verzoeken naar Spotify. Wacht even en probeer opnieuw.' };
    }
    return {
      ok: false,
      code: playResp.status,
      message: 'Kon niet starten in Spotify (HTTP ' + playResp.status + ').'
    };
  }

  return {
    DEFAULT_CLIENT_ID,
    SCOPES,
    getClientId,
    isConfigured,
    isConnected,
    getRedirectUri,
    login,
    logout,
    handleCallback,
    getValidToken,
    startInPlaylist
  };
});
