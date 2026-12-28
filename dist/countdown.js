(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.CountdownCalc = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const DEFAULT_TARGET_ISO = '2026-12-31T23:00:00Z';
  const TRACK_ID_RE = /^[A-Za-z0-9]{22}$/;
  const TRACK_URI_RE = /^spotify:track:([A-Za-z0-9]{22})$/;
  const PLAYLIST_ID_RE = /playlist\/([A-Za-z0-9]{22})/;

  function extractTrackId(raw) {
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    if (TRACK_ID_RE.test(trimmed)) return trimmed;
    const uriMatch = trimmed.match(TRACK_URI_RE);
    if (uriMatch) return uriMatch[1];
    return null;
  }

  function extractPlaylistId(playlistUrl) {
    if (typeof playlistUrl !== 'string') return null;
    const match = playlistUrl.match(PLAYLIST_ID_RE);
    return match ? match[1] : null;
  }

  function buildCumulative(tracks) {
    const cumulative = [0];
    if (!Array.isArray(tracks)) return cumulative;
    for (let i = tracks.length - 1; i >= 0; i--) {
      const duration = Number(tracks[i] && tracks[i][2]) || 0;
      cumulative.push(cumulative[cumulative.length - 1] + duration);
    }
    return cumulative;
  }

  function pickStartTrack(tracks, cumulative, nowMs, targetMs) {
    const count = Array.isArray(tracks) ? tracks.length : 0;
    const totalMs = cumulative && cumulative.length ? cumulative[cumulative.length - 1] : 0;
    const remainingMs = targetMs - nowMs;
    const progress = totalMs > 0 ? Math.max(0, Math.min(1, 1 - remainingMs / totalMs)) : 0;

    if (remainingMs <= 0) {
      return {
        state: 'finished',
        remainingMs,
        totalMs,
        rank: count > 0 ? 1 : 0,
        position: count,
        startMs: targetMs,
        waitMs: 0,
        progress: 1,
        track: count > 0 ? tracks[count - 1] : null
      };
    }

    if (count === 0 || (cumulative[1] || 0) > remainingMs) {
      return {
        state: 'too_late',
        remainingMs,
        totalMs,
        rank: 0,
        position: 0,
        startMs: 0,
        waitMs: 0,
        progress,
        track: null
      };
    }

    if (remainingMs > totalMs) {
      const startMs = targetMs - totalMs;
      return {
        state: 'before',
        remainingMs,
        totalMs,
        rank: count,
        position: 1,
        startMs,
        waitMs: Math.max(0, startMs - nowMs),
        progress: 0,
        track: tracks[0]
      };
    }

    let k = 0;
    while (k < count && cumulative[k + 1] <= remainingMs) {
      k++;
    }
    const startMs = targetMs - cumulative[k];
    const position = count - k + 1;
    return {
      state: 'active',
      remainingMs,
      totalMs,
      rank: k,
      position,
      startMs,
      waitMs: Math.max(0, startMs - nowMs),
      progress,
      track: tracks[count - k]
    };
  }

  function pickNowPlayingTrack(tracks, cumulative, nowMs, targetMs) {
    const count = Array.isArray(tracks) ? tracks.length : 0;
    const totalMs = cumulative && cumulative.length ? cumulative[cumulative.length - 1] : 0;
    const remainingMs = targetMs - nowMs;
    const progress = totalMs > 0 ? Math.max(0, Math.min(1, 1 - remainingMs / totalMs)) : 0;

    if (remainingMs <= 0) {
      return {
        state: 'finished',
        remainingMs,
        totalMs,
        rank: count > 0 ? 1 : 0,
        position: count,
        startMs: targetMs,
        elapsedMs: 0,
        trackDurationMs: 0,
        trackRemainingMs: 0,
        trackProgress: 1,
        progress: 1,
        track: count > 0 ? tracks[count - 1] : null
      };
    }

    if (count === 0) {
      return {
        state: 'too_late',
        remainingMs,
        totalMs,
        rank: 0,
        position: 0,
        startMs: 0,
        elapsedMs: 0,
        trackDurationMs: 0,
        trackRemainingMs: 0,
        trackProgress: 0,
        progress,
        track: null
      };
    }

    if (remainingMs > totalMs) {
      const startMs = targetMs - totalMs;
      return {
        state: 'before',
        remainingMs,
        totalMs,
        rank: count,
        position: 1,
        startMs,
        waitMs: Math.max(0, startMs - nowMs),
        elapsedMs: 0,
        trackDurationMs: Number(tracks[0][2]) || 0,
        trackRemainingMs: Number(tracks[0][2]) || 0,
        trackProgress: 0,
        progress: 0,
        track: tracks[0]
      };
    }

    // Smallest k such that cumulative[k] >= remainingMs -> track playing right now
    let k = 1;
    while (k < count && cumulative[k] < remainingMs) {
      k++;
    }
    const track = tracks[count - k];
    const startMs = targetMs - cumulative[k];
    const trackDurationMs = Number(track[2]) || 0;
    const elapsedMs = Math.max(0, Math.min(trackDurationMs, nowMs - startMs));
    const trackRemainingMs = Math.max(0, trackDurationMs - elapsedMs);
    const trackProgress = trackDurationMs > 0 ? elapsedMs / trackDurationMs : 0;

    return {
      state: 'playing',
      remainingMs,
      totalMs,
      rank: k,
      position: count - k + 1,
      startMs,
      waitMs: 0,
      elapsedMs,
      trackDurationMs,
      trackRemainingMs,
      trackProgress,
      progress,
      track
    };
  }

  function formatTrackTime(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    if (h > 0) {
      return h + ':' + String(m).padStart(2, '0') + ':' + String(sec).padStart(2, '0');
    }
    return String(m).padStart(2, '0') + ':' + String(sec).padStart(2, '0');
  }

  function formatDuration(ms) {
    let s = Math.max(0, Math.ceil(ms / 1000));
    const d = Math.floor(s / 86400);
    s %= 86400;
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    return (
      (d ? d + ' d ' : '') +
      String(h).padStart(2, '0') +
      ':' +
      String(m).padStart(2, '0') +
      ':' +
      String(sec).padStart(2, '0')
    );
  }

  function getSpotifyLinks(track, playlistUrl) {
    const cleanPlaylistUrl = playlistUrl || '';
    const playlistId = extractPlaylistId(cleanPlaylistUrl);
    const embedPlaylistUrl = playlistId
      ? 'https://open.spotify.com/embed/playlist/' + playlistId + '?utm_source=generator'
      : '';

    const title = track && track[0] ? String(track[0]) : '';
    const artist = track && track[1] ? String(track[1]) : '';
    const trackId = track ? extractTrackId(track[3]) : null;
    const query = encodeURIComponent((artist + ' ' + title).trim());
    const searchUrl = 'https://open.spotify.com/search/' + query;

    const trackUrl = trackId ? 'https://open.spotify.com/track/' + trackId : '';
    const trackUri = trackId ? 'spotify:track:' + trackId : '';
    const trackInPlaylistUrl = trackId && playlistId
      ? 'https://open.spotify.com/track/' + trackId + '?context=spotify:playlist:' + playlistId
      : trackUrl;
    const trackInPlaylistUri = trackId && playlistId
      ? 'spotify:track:' + trackId + '?context=spotify:playlist:' + playlistId
      : trackUri;

    return {
      hasTrackId: Boolean(trackId),
      trackId,
      trackUrl,
      trackUri,
      trackInPlaylistUrl,
      trackInPlaylistUri,
      embedTrackUrl: trackId
        ? 'https://open.spotify.com/embed/track/' + trackId + '?utm_source=generator'
        : '',
      searchUrl,
      playlistUrl: cleanPlaylistUrl,
      embedPlaylistUrl
    };
  }

  function validateTracks(tracks) {
    const errors = [];
    if (!Array.isArray(tracks) || tracks.length === 0) {
      return {
        valid: false,
        count: 0,
        nonPositive: 0,
        first: null,
        last: null,
        totalMs: 0,
        withTrackId: 0,
        errors: ['tracks must be a non-empty array']
      };
    }

    let nonPositive = 0;
    let totalMs = 0;
    let withTrackId = 0;
    for (let i = 0; i < tracks.length; i++) {
      const entry = tracks[i];
      if (!Array.isArray(entry) || entry.length < 3) {
        errors.push('Invalid entry at index ' + i);
        continue;
      }
      const dur = Number(entry[2]);
      if (!Number.isFinite(dur) || dur <= 0) {
        nonPositive++;
      } else {
        totalMs += dur;
      }
      if (extractTrackId(entry[3])) {
        withTrackId++;
      }
    }

    if (nonPositive > 0) {
      errors.push(nonPositive + ' tracks have non-positive durations');
    }

    return {
      valid: errors.length === 0,
      count: tracks.length,
      nonPositive,
      first: tracks[0],
      last: tracks[tracks.length - 1],
      totalMs,
      withTrackId,
      errors
    };
  }

  return {
    DEFAULT_TARGET_ISO,
    extractTrackId,
    buildCumulative,
    pickStartTrack,
    pickNowPlayingTrack,
    formatDuration,
    formatTrackTime,
    getSpotifyLinks,
    validateTracks
  };
});
