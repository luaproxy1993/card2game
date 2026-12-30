#!/usr/bin/env node
/**
 * Card2Game push CLI (zero dependencies, Node 18+).
 *
 *   node scripts/push-game.mjs game.json
 *   node scripts/push-game.mjs game.json --id <id> --token <editToken>
 *   node scripts/push-game.mjs --delete --id <id> --token <editToken>
 *   node scripts/push-game.mjs game.json --check          # validate only
 *   node scripts/push-game.mjs game.json --base https://card2game.pages.dev
 *   node scripts/push-game.mjs game.json --no-upload-assets   # keep local paths / data URLs as-is
 *
 * Local asset files (relative to the JSON file, or absolute paths) and large data: URLs in
 * asset fields (cover, backdrops, portraits, busts, idle/scene loops, SBS videos, 3DGS .splat/.spz,
 * audio) are uploaded to R2 via POST /api/assets and rewritten to hosted URLs before publishing.
 *
 * Accepts a bare GamePackage JSON or a .c2g.json save file ({ format: 'card2game-save-v1', game }).
 */
import { readFileSync, existsSync, statSync } from 'node:fs';
import { dirname, resolve, extname, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_BASE = 'https://card2game.pages.dev';
const MAX_BYTES = 1500000;
const SHELLS = new Set(['theater', 'adventure', 'raising']);

function usage(code = 0) {
  console.log(`Usage:
  node scripts/push-game.mjs <game.json> [--base URL] [--check] [--no-upload-assets]
  node scripts/push-game.mjs <game.json> --id <id> --token <editToken> [--base URL]
  node scripts/push-game.mjs --delete --id <id> --token <editToken> [--base URL]`);
  process.exit(code);
}

function parseArgs(argv) {
  const args = { file: null, id: null, token: null, base: DEFAULT_BASE, check: false, del: false, uploadAssets: true };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') usage(0);
    else if (a === '--id') args.id = argv[++i];
    else if (a === '--token') args.token = argv[++i];
    else if (a === '--base') args.base = argv[++i];
    else if (a === '--check') args.check = true;
    else if (a === '--no-upload-assets') args.uploadAssets = false;
    else if (a === '--delete') args.del = true;
    else if (!a.startsWith('--') && !args.file) args.file = a;
    else {
      console.error(`Unknown argument: ${a}`);
      usage(1);
    }
  }
  return args;
}

export function validateGame(game) {
  const errors = [];
  const warnings = [];
  if (!game || typeof game !== 'object' || Array.isArray(game)) {
    return { errors: ['Root must be a GamePackage JSON object'], warnings };
  }
  const str = (k) => typeof game[k] === 'string' && game[k].trim().length > 0;
  if (!str('title')) errors.push('title is required (non-empty string)');
  if (!str('characterName')) errors.push('characterName is required');
  if (!Array.isArray(game.locations) || game.locations.length === 0) {
    errors.push('locations must be a non-empty array');
  } else {
    const ids = new Set();
    game.locations.forEach((l, i) => {
      if (!l || typeof l !== 'object') errors.push(`locations[${i}] must be an object`);
      else {
        if (!l.id) errors.push(`locations[${i}].id is required`);
        if (!l.name) errors.push(`locations[${i}].name is required`);
        if (l.id) ids.add(l.id);
      }
    });
    if (game.currentLocationId && !ids.has(game.currentLocationId)) {
      warnings.push(`currentLocationId "${game.currentLocationId}" is not in locations; player starts at locations[0]`);
    }
  }
  if (game.shellMode && !SHELLS.has(game.shellMode)) warnings.push(`unknown shellMode "${game.shellMode}" (use theater | adventure | raising)`);
  if (game.cast != null && !Array.isArray(game.cast)) errors.push('cast must be an array');
  if (Array.isArray(game.cast)) {
    game.cast.forEach((c, i) => {
      if (c && c.idleLoopUrl && !['sbs', 'alpha', undefined].includes(c.idleKind)) {
        warnings.push(`cast[${i}].idleKind should be "sbs" or "alpha"`);
      }
    });
  }
  if (game.stats != null && !Array.isArray(game.stats)) errors.push('stats must be an array');
  if (game.choices != null && !Array.isArray(game.choices)) errors.push('choices must be an array');
  if (!Array.isArray(game.choices) || game.choices.length < 2) warnings.push('fewer than 2 opening choices');
  if (!str('systemPrompt')) warnings.push('systemPrompt is empty; the AI director will have weak guidance');
  if (!str('currentSpeech') && !str('currentNarration')) warnings.push('opening narration/speech is empty');
  return { errors, warnings };
}

function normalize(game) {
  const first = game.locations[0];
  const cast = Array.isArray(game.cast) ? game.cast : [];
  const main = cast[0] || {};
  return {
    id: game.id || `cli-${Date.now().toString(36)}`,
    subtitle: '',
    sourceLabel: 'Card2Game CLI',
    shellMode: 'theater',
    hudTheme: 'obsidian_gold',
    characterRole: '',
    worldSummary: '',
    speechStyle: '',
    systemPrompt: '',
    turn: 0,
    timeLabel: '序幕',
    objective: '推进故事',
    statusTags: [],
    inventory: [],
    choices: [],
    log: [],
    createdAt: Date.now(),
    ...game,
    cast,
    activeCastId: game.activeCastId || main.id || 'main',
    currentLocationId: game.currentLocationId || first.id,
    coverUrl: game.coverUrl || game.backdropUrl || first.backdropUrl || '',
    portraitUrl: game.portraitUrl || main.bustUrl || '',
    backdropUrl: game.backdropUrl || first.backdropUrl || '',
    currentSpeaker: game.currentSpeaker || game.characterName,
    currentNarration: game.currentNarration || '',
    currentSpeech: game.currentSpeech || '',
    stats: Array.isArray(game.stats) ? game.stats : [],
  };
}


// ---------------------------------------------------------------------------
// Local asset upload to R2 (POST /api/assets)
// ---------------------------------------------------------------------------
const ASSET_MIME = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.gif': 'image/gif', '.avif': 'image/avif', '.mp4': 'video/mp4', '.webm': 'video/webm',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4',
  '.spz': 'application/octet-stream', '.splat': 'application/octet-stream', '.ply': 'application/octet-stream',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream', '.json': 'application/json',
};
const MIME_EXT = Object.fromEntries(Object.entries(ASSET_MIME).map(([e, m]) => [m, e]));
const DATA_URL_UPLOAD_MIN = 16 * 1024; // upload data: URLs larger than 16 KB
const MAX_ASSET_BYTES = 25 * 1024 * 1024;

function isAssetField(key) {
  if (typeof key !== 'string') return false;
  return /(url|src)$/i.test(key) || /^(audio|bgm|music|sfx|ambience|voice|sound)$/i.test(key);
}

function resolveLocalAsset(value, baseDir) {
  let p = value.trim();
  if (!p || /^(https?:|blob:|data:|\/\/)/i.test(p)) return null;
  if (/^file:\/\//i.test(p)) {
    try { p = fileURLToPath(p); } catch { return null; }
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(p) && !/^[a-zA-Z]:[\\/]/.test(p)) return null; // other schemes
  const ext = extname(p.split(/[?#]/)[0]).toLowerCase();
  if (!ASSET_MIME[ext] || ext === '.json') {
    // .json is ambiguous (could be another game file); only upload media/3D files by path
    if (ext !== '.json') return null;
  }
  p = p.split(/[?#]/)[0];
  try { p = decodeURIComponent(p); } catch { /* keep raw */ }
  const candidates = isAbsolute(p) ? [p] : [resolve(baseDir, p), resolve(baseDir, p.replace(/^\.\//, ''))];
  for (const c of candidates) {
    try {
      if (existsSync(c) && statSync(c).isFile()) return c;
    } catch { /* ignore */ }
  }
  return null;
}

function parseDataUrl(value) {
  const m = value.match(/^data:([^;,]+)?(;base64)?,(.*)$/s);
  if (!m) return null;
  const mime = (m[1] || 'application/octet-stream').toLowerCase();
  const buf = m[2] ? Buffer.from(m[3], 'base64') : Buffer.from(decodeURIComponent(m[3]), 'utf8');
  return { mime, buf };
}

/** Collect uploadable asset references: returns [{ set(url), kind, ... }] */
function collectAssets(node, baseDir, out, key = null) {
  if (Array.isArray(node)) {
    node.forEach((v, i) => {
      if (typeof v === 'string') maybeCollect(v, node, i, key, baseDir, out);
      else collectAssets(v, baseDir, out, key);
    });
    return;
  }
  if (!node || typeof node !== 'object') return;
  for (const [k, v] of Object.entries(node)) {
    if (typeof v === 'string') maybeCollect(v, node, k, k, baseDir, out);
    else collectAssets(v, baseDir, out, k);
  }
}

function maybeCollect(value, parent, idx, key, baseDir, out) {
  if (!isAssetField(key)) return;
  if (/^data:/i.test(value)) {
    if (Buffer.byteLength(value) < DATA_URL_UPLOAD_MIN) return;
    const parsed = parseDataUrl(value);
    if (!parsed) return;
    const ext = MIME_EXT[parsed.mime] || (parsed.mime === 'application/octet-stream' ? '.bin' : null);
    if (!ext) return;
    out.push({ parent, idx, kind: 'data', buf: parsed.buf, mime: ASSET_MIME[ext], filename: `embedded${ext}`, label: `${key} (data URL)` });
    return;
  }
  const local = resolveLocalAsset(value, baseDir);
  if (local) {
    const ext = extname(local).toLowerCase();
    out.push({ parent, idx, kind: 'file', path: local, mime: ASSET_MIME[ext], filename: local.split(/[\\/]/).pop(), label: `${key}: ${value}` });
  }
}

async function uploadAssets(game, jsonFile, base) {
  const baseDir = dirname(resolve(jsonFile));
  const refs = [];
  collectAssets(game, baseDir, refs);
  if (!refs.length) return { uploaded: 0, bytes: 0 };
  const cache = new Map();
  let uploaded = 0;
  let total = 0;
  const clientId = `cli-${Math.random().toString(36).slice(2, 10)}`;
  for (const ref of refs) {
    const buf = ref.kind === 'file' ? readFileSync(ref.path) : ref.buf;
    if (buf.byteLength > MAX_ASSET_BYTES) {
      throw new Error(`asset ${ref.label} is ${(buf.byteLength / 1048576).toFixed(1)} MB; the per-file limit is 25 MB`);
    }
    const cacheKey = ref.kind === 'file' ? `file:${ref.path}` : `data:${ref.idx}:${buf.byteLength}:${buf.subarray(0, 64).toString('hex')}`;
    let url = cache.get(cacheKey);
    if (!url) {
      const resp = await fetch(`${base}/api/assets`, {
        method: 'POST',
        headers: {
          'Content-Type': ref.mime || 'application/octet-stream',
          'X-Filename': encodeURIComponent(ref.filename),
          'X-Client-Id': clientId,
          ...(game.id ? { 'X-Game-Id': String(game.id).slice(0, 48) } : {}),
        },
        body: buf,
      });
      const text = await resp.text();
      let data = {};
      try { data = JSON.parse(text); } catch { /* keep */ }
      if (!resp.ok || !data.url) {
        throw new Error(`asset upload failed for ${ref.label}: HTTP ${resp.status} ${data.error || text.slice(0, 200)}`);
      }
      url = data.url;
      cache.set(cacheKey, url);
      uploaded++;
      total += buf.byteLength;
      console.log(`  ↑ ${ref.label} -> ${url} (${(buf.byteLength / 1024).toFixed(1)} KB)`);
    }
    ref.parent[ref.idx] = url;
  }
  return { uploaded, bytes: total };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const base = String(args.base || DEFAULT_BASE).replace(/\/+$/, '');
  if (args.del) {
    if (!(args.id && args.token)) {
      console.error('error: --delete requires both --id and --token');
      process.exit(1);
    }
    const resp = await fetch(`${base}/api/games/${encodeURIComponent(args.id)}`, {
      method: 'DELETE',
      headers: { 'X-Edit-Token': args.token },
    });
    const text = await resp.text();
    if (!resp.ok) {
      console.error(`error: server returned ${resp.status}: ${text.slice(0, 200)}`);
      process.exit(1);
    }
    console.log(`✓ deleted ${args.id}`);
    return;
  }
  if (!args.file) usage(1);
  let raw;
  try {
    raw = JSON.parse(readFileSync(args.file, 'utf8'));
  } catch (err) {
    console.error(`Cannot read JSON from ${args.file}: ${err.message}`);
    process.exit(1);
  }
  const game = raw && raw.game && typeof raw.game === 'object' ? raw.game : raw;
  const { errors, warnings } = validateGame(game);
  for (const w of warnings) console.warn(`warning: ${w}`);
  if (errors.length) {
    for (const e of errors) console.error(`error: ${e}`);
    process.exit(1);
  }
  const normalized = normalize(game);
  if (args.check) {
    const refs = [];
    collectAssets(normalized, dirname(resolve(args.file)), refs);
    const payload = JSON.stringify(normalized);
    const bytes = Buffer.byteLength(payload);
    console.log(`✓ valid GamePackage "${game.title}" (${(bytes / 1024).toFixed(1)} KB)`);
    if (refs.length) console.log(`  ${refs.length} local/embedded asset(s) will be uploaded to R2 on publish`);
    else if (bytes > MAX_BYTES) {
      console.error(`error: package is ${(bytes / 1e6).toFixed(2)} MB; the limit is 1.5 MB.`);
      process.exit(1);
    }
    return;
  }
  if (args.uploadAssets) {
    try {
      const r = await uploadAssets(normalized, args.file, base);
      if (r.uploaded) console.log(`✓ uploaded ${r.uploaded} asset(s) to R2 (${(r.bytes / 1024).toFixed(1)} KB)`);
    } catch (err) {
      console.error(`error: ${err.message}`);
      process.exit(1);
    }
  }
  const payload = JSON.stringify(normalized);
  const bytes = Buffer.byteLength(payload);
  if (bytes > MAX_BYTES) {
    console.error(`error: package is ${(bytes / 1e6).toFixed(2)} MB; the limit is 1.5 MB. Use URLs for images/videos instead of embedding base64.`);
    process.exit(1);
  }
  console.log(`✓ valid GamePackage "${game.title}" (${(bytes / 1024).toFixed(1)} KB)`);

  const updating = Boolean(args.id || args.token);
  if (updating && !(args.id && args.token)) {
    console.error('error: updating requires both --id and --token');
    process.exit(1);
  }
  const url = updating ? `${base}/api/games/${encodeURIComponent(args.id)}` : `${base}/api/games`;
  const resp = await fetch(url, {
    method: updating ? 'PUT' : 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(updating ? { 'X-Edit-Token': args.token } : {}),
    },
    body: payload,
  });
  const text = await resp.text();
  let data = {};
  try {
    data = JSON.parse(text);
  } catch {
    // keep text
  }
  if (!resp.ok) {
    console.error(`error: server returned ${resp.status}: ${data.error || text.slice(0, 200)}`);
    process.exit(1);
  }
  if (updating) {
    console.log(`✓ updated ${args.id}`);
    console.log(`Play:   ${base}/?g=${encodeURIComponent(args.id)}`);
  } else {
    console.log(`✓ published`);
    console.log(`id:        ${data.id}`);
    console.log(`editToken: ${data.editToken}`);
    console.log(`Play:      ${base}/?g=${encodeURIComponent(data.id)}`);
    console.log(`Studio:    ${base}/?studio=${encodeURIComponent(data.id)}&token=${encodeURIComponent(data.editToken)}`);
    console.log(`Keep editToken safe: it is required to update this game later.`);
  }
}

main().catch((err) => {
  console.error(`error: ${err.message}`);
  process.exit(1);
});
