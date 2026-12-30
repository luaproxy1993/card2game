#!/usr/bin/env node
/**
 * Card2Game push CLI (zero dependencies, Node 18+).
 *
 *   node scripts/push-game.mjs game.json
 *   node scripts/push-game.mjs game.json --id <id> --token <editToken>
 *   node scripts/push-game.mjs --delete --id <id> --token <editToken>
 *   node scripts/push-game.mjs game.json --check          # validate only
 *   node scripts/push-game.mjs game.json --base https://card2game.pages.dev
 *
 * Accepts a bare GamePackage JSON or a .c2g.json save file ({ format: 'card2game-save-v1', game }).
 */
import { readFileSync } from 'node:fs';

const DEFAULT_BASE = 'https://card2game.pages.dev';
const MAX_BYTES = 1500000;
const SHELLS = new Set(['theater', 'adventure', 'raising']);

function usage(code = 0) {
  console.log(`Usage:
  node scripts/push-game.mjs <game.json> [--base URL] [--check]
  node scripts/push-game.mjs <game.json> --id <id> --token <editToken> [--base URL]
  node scripts/push-game.mjs --delete --id <id> --token <editToken> [--base URL]`);
  process.exit(code);
}

function parseArgs(argv) {
  const args = { file: null, id: null, token: null, base: DEFAULT_BASE, check: false, del: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') usage(0);
    else if (a === '--id') args.id = argv[++i];
    else if (a === '--token') args.token = argv[++i];
    else if (a === '--base') args.base = argv[++i];
    else if (a === '--check') args.check = true;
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
  const payload = JSON.stringify(normalize(game));
  const bytes = Buffer.byteLength(payload);
  if (bytes > MAX_BYTES) {
    console.error(`error: package is ${(bytes / 1e6).toFixed(2)} MB; the limit is 1.5 MB. Use URLs for images/videos instead of embedding base64.`);
    process.exit(1);
  }
  console.log(`✓ valid GamePackage "${game.title}" (${(bytes / 1024).toFixed(1)} KB)`);
  if (args.check) return;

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
