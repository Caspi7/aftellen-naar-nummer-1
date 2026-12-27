#!/usr/bin/env node
/**
 * Import an Exportify-style CSV export into dist/tracks.json.
 * Default mode is dry-run; pass --write to save changes.
 *
 * Usage:
 *   node scripts/import-spotify-csv.mjs export.csv --reverse
 *   node scripts/import-spotify-csv.mjs export.csv --reverse --write --out dist/tracks.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const CountdownCalc = require('../dist/countdown.js');

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.some(cell => cell.length > 0)) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.some(cell => cell.length > 0)) rows.push(row);
  }
  return rows;
}

const args = process.argv.slice(2);
const csvPath = args.find(a => !a.startsWith('--'));
const reverse = args.includes('--reverse');
const write = args.includes('--write');
const outIdx = args.indexOf('--out');
const outPath = outIdx !== -1 && args[outIdx + 1] ? args[outIdx + 1] : path.join('dist', 'tracks.json');

if (!csvPath) {
  console.error('Usage: node scripts/import-spotify-csv.mjs <export.csv> [--reverse] [--write] [--out dist/tracks.json]');
  process.exit(1);
}

const raw = fs.readFileSync(csvPath, 'utf8').replace(/^\uFEFF/, '');
const rows = parseCsv(raw);
if (rows.length < 2) {
  console.error('CSV has no data rows.');
  process.exit(1);
}

const header = rows[0].map(h => h.trim().toLowerCase());
const idxUri = header.findIndex(h => h === 'track uri' || h === 'uri' || h === 'track id');
const idxName = header.findIndex(h => h === 'track name' || h === 'title' || h === 'name');
const idxArtist = header.findIndex(h => h === 'artist name(s)' || h === 'artist' || h === 'artists');
const idxDur = header.findIndex(h => h === 'duration (ms)' || h === 'duration_ms' || h === 'duration');

if (idxName === -1 || idxArtist === -1 || idxDur === -1) {
  console.error('Missing required columns. Found:', rows[0]);
  process.exit(1);
}

let tracks = rows.slice(1).map(r => {
  const title = (r[idxName] || '').trim();
  const artist = (r[idxArtist] || '').trim().replace(/;/g, ', ');
  const durationMs = Number((r[idxDur] || '').trim());
  const trackId = idxUri !== -1 ? CountdownCalc.extractTrackId(r[idxUri] || '') : null;
  return trackId ? [title, artist, durationMs, trackId] : [title, artist, durationMs];
});

if (reverse) tracks = tracks.reverse();

const check = CountdownCalc.validateTracks(tracks);
console.log(JSON.stringify({
  mode: write ? 'write' : 'dry-run',
  outPath,
  reverse,
  valid: check.valid,
  count: check.count,
  withTrackId: check.withTrackId,
  nonPositive: check.nonPositive,
  first: check.first,
  last: check.last,
  totalDuration: CountdownCalc.formatDuration(check.totalMs),
  errors: check.errors
}, null, 2));

if (!check.valid) {
  process.exit(1);
}

if (write) {
  fs.writeFileSync(outPath, JSON.stringify(tracks), 'utf8');
  console.log(`Wrote ${tracks.length} tracks to ${outPath}`);
} else {
  console.log('Dry run only. Pass --write to overwrite output file.');
}
