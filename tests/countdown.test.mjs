import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const CountdownCalc = require(path.join(rootDir, 'dist', 'countdown.js'));
const tracks = JSON.parse(fs.readFileSync(path.join(rootDir, 'dist', 'tracks.json'), 'utf8'));

test('dist/tracks.json passes integrity checks', () => {
  const result = CountdownCalc.validateTracks(tracks);
  assert.equal(result.valid, true);
  assert.equal(result.count, 2181);
  assert.equal(result.nonPositive, 0);
  assert.equal(result.first[0], 'Orphans');
  assert.ok(result.last[0].startsWith('Brothers In Arms'));
  assert.equal(result.withTrackId, 2181);
  assert.ok(result.totalMs > 0);
});

test('pickStartTrack handles before, active, boundary, too_late, and finished states', () => {
  const cumulative = CountdownCalc.buildCumulative(tracks);
  const totalMs = cumulative[cumulative.length - 1];
  const targetMs = Date.parse(CountdownCalc.DEFAULT_TARGET_ISO);

  // Before full list starts
  const before = CountdownCalc.pickStartTrack(tracks, cumulative, targetMs - totalMs - 60000, targetMs);
  assert.equal(before.state, 'before');
  assert.equal(before.rank, tracks.length);
  assert.equal(before.position, 1);
  assert.equal(before.startMs + cumulative[before.rank], targetMs);
  assert.equal(before.waitMs, 60000);

  // Mid-list
  const midRemaining = Math.floor(totalMs / 2);
  const mid = CountdownCalc.pickStartTrack(tracks, cumulative, targetMs - midRemaining, targetMs);
  assert.equal(mid.state, 'active');
  assert.ok(mid.rank > 1 && mid.rank < tracks.length);
  assert.equal(mid.position, tracks.length - mid.rank + 1);
  assert.equal(mid.startMs + cumulative[mid.rank], targetMs);
  assert.equal(mid.track, tracks[mid.position - 1]);

  // Exact boundary of last track
  const lastDur = tracks[tracks.length - 1][2];
  const boundary = CountdownCalc.pickStartTrack(tracks, cumulative, targetMs - lastDur, targetMs);
  assert.equal(boundary.state, 'active');
  assert.equal(boundary.rank, 1);
  assert.equal(boundary.position, tracks.length);
  assert.equal(boundary.waitMs, 0);
  assert.equal(boundary.startMs, targetMs - lastDur);

  // Too late (remaining < last track duration)
  const tooLate = CountdownCalc.pickStartTrack(tracks, cumulative, targetMs - lastDur + 1000, targetMs);
  assert.equal(tooLate.state, 'too_late');
  assert.equal(tooLate.rank, 0);

  // Finished (at and after target)
  const atTarget = CountdownCalc.pickStartTrack(tracks, cumulative, targetMs, targetMs);
  assert.equal(atTarget.state, 'finished');
  assert.equal(atTarget.rank, 1);

  const afterTarget = CountdownCalc.pickStartTrack(tracks, cumulative, targetMs + 5000, targetMs);
  assert.equal(afterTarget.state, 'finished');
  assert.equal(afterTarget.progress, 1);
});

test('pickNowPlayingTrack handles before, mid-track playing, last track, and finished', () => {
  const cumulative = CountdownCalc.buildCumulative(tracks);
  const totalMs = cumulative[cumulative.length - 1];
  const targetMs = Date.parse(CountdownCalc.DEFAULT_TARGET_ISO);

  // Before full list starts
  const before = CountdownCalc.pickNowPlayingTrack(tracks, cumulative, targetMs - totalMs - 30000, targetMs);
  assert.equal(before.state, 'before');
  assert.equal(before.rank, tracks.length);
  assert.equal(before.elapsedMs, 0);

  // Mid-track in last track (#1 Brothers In Arms)
  const lastDur = tracks[tracks.length - 1][2];
  const inLast = CountdownCalc.pickNowPlayingTrack(tracks, cumulative, targetMs - Math.floor(lastDur / 2), targetMs);
  assert.equal(inLast.state, 'playing');
  assert.equal(inLast.rank, 1);
  assert.equal(inLast.position, tracks.length);
  assert.equal(inLast.startMs, targetMs - lastDur);
  assert.equal(inLast.elapsedMs, lastDur - Math.floor(lastDur / 2));
  assert.equal(inLast.trackRemainingMs, Math.floor(lastDur / 2));
  assert.ok(inLast.trackProgress > 0.49 && inLast.trackProgress < 0.51);

  // Exact boundary: track #2 finishes -> #1 just started (0 elapsed)
  const exact = CountdownCalc.pickNowPlayingTrack(tracks, cumulative, targetMs - lastDur, targetMs);
  assert.equal(exact.state, 'playing');
  assert.equal(exact.rank, 1);
  assert.equal(exact.elapsedMs, 0);

  // Finished
  const done = CountdownCalc.pickNowPlayingTrack(tracks, cumulative, targetMs, targetMs);
  assert.equal(done.state, 'finished');
  assert.equal(done.rank, 1);

  // formatTrackTime
  assert.equal(CountdownCalc.formatTrackTime(0), '00:00');
  assert.equal(CountdownCalc.formatTrackTime(83900), '01:23');
  assert.equal(CountdownCalc.formatTrackTime(3723000), '1:02:03');
});

test('formatDuration handles edge cases', () => {
  assert.equal(CountdownCalc.formatDuration(0), '00:00:00');
  assert.equal(CountdownCalc.formatDuration(-5000), '00:00:00');
  assert.equal(CountdownCalc.formatDuration(250), '00:00:01');
  assert.equal(CountdownCalc.formatDuration(90061000), '1 d 01:01:01');
});

test('getSpotifyLinks extracts valid track IDs and URIs', () => {
  const playlistUrl = 'https://open.spotify.com/playlist/641Z9uwNlSj7y85AS0sSiw';

  const withoutId = CountdownCalc.getSpotifyLinks(['Orphans', 'Coldplay', 197533], playlistUrl);
  assert.equal(withoutId.hasTrackId, false);
  assert.equal(withoutId.trackUrl, '');
  assert.equal(withoutId.embedTrackUrl, '');
  assert.equal(withoutId.embedPlaylistUrl, 'https://open.spotify.com/embed/playlist/641Z9uwNlSj7y85AS0sSiw?utm_source=generator');
  assert.match(withoutId.searchUrl, /Coldplay/);

  const withId = CountdownCalc.getSpotifyLinks(['Test', 'Artist', 180000, '4uLU6hMCjMI75M1A2tKUQC'], playlistUrl);
  assert.equal(withId.hasTrackId, true);
  assert.equal(withId.trackUrl, 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC');
  assert.equal(withId.trackUri, 'spotify:track:4uLU6hMCjMI75M1A2tKUQC');
  assert.equal(withId.trackInPlaylistUrl, 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC?context=spotify:playlist:641Z9uwNlSj7y85AS0sSiw');
  assert.equal(withId.trackInPlaylistUri, 'spotify:track:4uLU6hMCjMI75M1A2tKUQC?context=spotify:playlist:641Z9uwNlSj7y85AS0sSiw');
  assert.equal(withId.embedTrackUrl, 'https://open.spotify.com/embed/track/4uLU6hMCjMI75M1A2tKUQC?utm_source=generator');

  const withUri = CountdownCalc.getSpotifyLinks(['Test', 'Artist', 180000, 'spotify:track:4uLU6hMCjMI75M1A2tKUQC'], playlistUrl);
  assert.equal(withUri.hasTrackId, true);
  assert.equal(withUri.trackId, '4uLU6hMCjMI75M1A2tKUQC');
});

test('DEFAULT_TARGET_ISO matches 1 jan 2027 00:00:00 in Europe/Amsterdam', () => {
  const target = new Date(CountdownCalc.DEFAULT_TARGET_ISO);
  const parts = new Intl.DateTimeFormat('nl-NL', {
    timeZone: 'Europe/Amsterdam',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(target);

  const map = Object.fromEntries(parts.map(p => [p.type, p.value]));
  assert.equal(map.year, '2027');
  assert.equal(map.month, '1');
  assert.equal(map.day, '1');
  assert.equal(map.hour, '00');
  assert.equal(map.minute, '00');
  assert.equal(map.second, '00');
});

test('dist/spotify-auth.js exposes expected PKCE API', () => {
  const SpotifySync = require(path.join(rootDir, 'dist', 'spotify-auth.js'));
  assert.equal(typeof SpotifySync.login, 'function');
  assert.equal(typeof SpotifySync.logout, 'function');
  assert.equal(typeof SpotifySync.handleCallback, 'function');
  assert.equal(typeof SpotifySync.startInPlaylist, 'function');
  assert.equal(typeof SpotifySync.getClientId, 'function');
  assert.equal(typeof SpotifySync.isConfigured, 'function');
  assert.equal(typeof SpotifySync.isConnected, 'function');
  assert.match(SpotifySync.SCOPES, /user-modify-playback-state/);
  assert.match(SpotifySync.SCOPES, /user-read-playback-state/);
});

test('dist/screensaver.js exposes expected themes and API', () => {
  const Screensaver = require(path.join(rootDir, 'dist', 'screensaver.js'));
  assert.ok(Array.isArray(Screensaver.THEMES) && Screensaver.THEMES.length === 6);
  const ids = Screensaver.THEMES.map(t => t.id);
  assert.deepEqual(ids, ['artwork', 'vinyl', 'cassette', 'visualizer', 'lyrics', 'minimal']);
  assert.equal(typeof Screensaver.show, 'function');
  assert.equal(typeof Screensaver.hide, 'function');
  assert.equal(typeof Screensaver.setTheme, 'function');
  assert.equal(typeof Screensaver.update, 'function');
  assert.equal(typeof Screensaver.isOpen, 'function');
});
