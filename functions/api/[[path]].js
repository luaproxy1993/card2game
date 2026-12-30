/**
 * Card2Game Standalone Sponsor Proxy + Short-Link Store
 * Deployed on Cloudflare Pages Functions (https://card2game.pages.dev)
 *
 * Routes:
 * - GET    /api/health                  -> Service & binding health check
 * - POST   /api/chat                    -> DeepSeek /v1/chat/completions (real-usage ledger, ¥5/visitor)
 * - POST   /api/pixverse                -> PixVerse t2v / i2v / loop (first+last same frame transition) generation (real-usage ledger, $5/visitor + attribution)
 * - GET    /api/pixverse/status/:id     -> PixVerse video task status & result URL (no extra charge)
 * - GET    /api/usage                   -> Visitor real-usage ledger
 * - GET    /api/stats                   -> Aggregated attribution stats (by source/channel & by gameId/work)
 * - POST   /api/games                   -> Publish GamePackage to GAMES_KV, returns { id, editToken }
 * - GET    /api/games/:id               -> Fetch public GamePackage JSON (strips editToken)
 * - PUT    /api/games/:id               -> Update GamePackage JSON (verifies X-Edit-Token)
 * - DELETE /api/games/:id               -> Delete GamePackage JSON (verifies X-Edit-Token)
 * - POST   /api/assets                  -> Upload image / video / audio / 3DGS file to R2 (ASSETS_R2), returns public URL + deleteToken
 * - GET    /api/assets/<key...>         -> Stream asset from R2 (immutable cache, CORS, HTTP Range for iOS <video>)
 * - HEAD   /api/assets/<key...>         -> Asset metadata
 * - DELETE /api/assets/<key...>         -> Delete asset (verifies X-Asset-Token returned at upload)
 */

const ALLOWED_MODELS = new Set(['deepseek-chat', 'deepseek-reasoner']);
const ALLOWED_PIXVERSE_MODELS = new Set(['v3.5', 'v4.5', 'v5', 'v6']);
const ALLOWED_PIXVERSE_TRANSITION_MODELS = new Set(['v5', 'v6', 'pixverse-c1']);
const ALLOWED_PIXVERSE_QUALITIES = new Set(['360p', '540p', '720p']);
const ALLOWED_ASPECT_RATIOS = new Set(['16:9', '9:16', '1:1', '3:4', '4:3']);
const DAILY_PUBLISH_LIMIT = 20;
const MAX_GAME_BYTES = 1500000; // 1.5 MB
const MAX_UPLOAD_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Edit-Token, X-Client-Id, X-C2G-Source, X-C2G-Game-Id, X-Filename, X-Game-Id, X-Asset-Token, Range',
    'Access-Control-Expose-Headers': 'X-C2G-DeepSeek-Remaining, X-C2G-PixVerse-Remaining, Content-Range, Accept-Ranges, Content-Length, ETag',
    'Access-Control-Max-Age': '86400',
  };
}

function jsonResponse(body, status, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders(),
      ...extraHeaders,
    },
  });
}

function randomCode(len = 8) {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < len; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

async function checkAndIncrementQuota(request, env, bucket, limit) {
  const ip =
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    'unknown';
  const day = new Date().toISOString().slice(0, 10);
  const key = `quota:${bucket}:${day}:${ip}`;

  if (env.RATE_LIMIT_KV) {
    const raw = await env.RATE_LIMIT_KV.get(key);
    const count = raw ? parseInt(raw, 10) || 0 : 0;
    if (count >= limit) return { allowed: false, count, limit };
    try { await env.RATE_LIMIT_KV.put(key, String(count + 1), { expirationTtl: 86400 }); } catch { /* KV cap */ }
    return { allowed: true, count: count + 1, limit };
  }

  const cache = caches.default;
  const cacheKey = new Request(`https://quota.card2game.internal/${encodeURIComponent(key)}`);
  const cached = await cache.match(cacheKey);
  const count = cached ? parseInt(await cached.text(), 10) || 0 : 0;
  if (count >= limit) return { allowed: false, count, limit };
  await cache.put(
    cacheKey,
    new Response(String(count + 1), { headers: { 'Cache-Control': 'max-age=86400' } })
  );
  return { allowed: true, count: count + 1, limit };
}

// ---------------------------------------------------------------------------
// Real-usage ledger (no login): visitor identified silently by X-Client-Id, IP fallback.
// Each visitor gets ¥5.00 DeepSeek + $5.00 PixVerse of sponsored usage, billed by real usage.
// A silent global daily safety cap protects the sponsor budget.
// ---------------------------------------------------------------------------
const LEDGER_PREFIX = 'ledger:v1:';
const GLOBAL_CAP_PREFIX = 'global_cap:v1:';
const ATTR_PREFIX = 'attr:v1:';
const DEFAULT_DEEPSEEK_BUDGET_CNY = 5.0;
const DEFAULT_PIXVERSE_BUDGET_USD = 5.0;
const DEFAULT_GLOBAL_DAILY_DEEPSEEK_CNY = 50;
const DEFAULT_GLOBAL_DAILY_PIXVERSE_USD = 25;
const RECENT_LIMIT = 25;
const MAX_ATTR_GAMES = 200;

// DeepSeek V3 list prices (CNY per 1M tokens)
const DS_CACHE_HIT_CNY_PER_M = 0.5;
const DS_CACHE_MISS_CNY_PER_M = 2.0;
const DS_OUTPUT_CNY_PER_M = 8.0;

const PIXVERSE_VIDEO_USD = 0.25;
const PIXVERSE_IMAGE_USD = 0.05;

const GLOBAL_CAP_MESSAGE =
  '今日全站免费体验额度已达安全上限，请明天再试，或填入自己的 API Key / 使用本地 CLI。';

function roundMoney(n, digits = 6) {
  const f = 10 ** digits;
  return Math.round((Number(n) || 0) * f) / f;
}

function envNumber(env, name, fallback) {
  const v = Number(env?.[name]);
  return Number.isFinite(v) && v >= 0 && env?.[name] !== undefined && env?.[name] !== '' ? v : fallback;
}

function clientIp(request) {
  return (
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    'unknown'
  );
}

function visitorKey(request) {
  const raw = (request.headers.get('X-Client-Id') || '').trim();
  if (/^[a-zA-Z0-9_-]{8,64}$/.test(raw)) return 'c_' + raw;
  return 'ip_' + clientIp(request).replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 64);
}

function sanitizeTag(raw, maxLen, fallback = '') {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLen);
  return cleaned || fallback;
}

function extractAttribution(request, payload) {
  const rawSource =
    payload?.source ??
    payload?.channel ??
    request.headers.get('X-C2G-Source') ??
    'web';
  const rawGame =
    payload?.gameId ??
    payload?.work ??
    request.headers.get('X-C2G-Game-Id') ??
    '';
  return {
    source: sanitizeTag(rawSource, 32, 'web'),
    gameId: sanitizeTag(rawGame, 64, ''),
  };
}

function freshLedger() {
  return {
    deepseekBudgetCny: DEFAULT_DEEPSEEK_BUDGET_CNY,
    pixverseBudgetUsd: DEFAULT_PIXVERSE_BUDGET_USD,
    deepseekSpentCny: 0,
    pixverseSpentUsd: 0,
    deepseekCalls: 0,
    pixverseCalls: 0,
    promptTokens: 0,
    completionTokens: 0,
    recent: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

async function loadLedger(env, key) {
  if (!env.GAMES_KV) return freshLedger();
  const raw = await env.GAMES_KV.get(LEDGER_PREFIX + key);
  if (!raw) return freshLedger();
  try {
    return { ...freshLedger(), ...JSON.parse(raw) };
  } catch {
    return freshLedger();
  }
}

async function saveLedger(env, key, ledger) {
  if (!env.GAMES_KV) return;
  ledger.updatedAt = Date.now();
  try { await env.GAMES_KV.put(LEDGER_PREFIX + key, JSON.stringify(ledger)); } catch { /* KV daily write cap */ }
}

function publicLedger(ledger) {
  const dsBudget = Number(ledger.deepseekBudgetCny ?? DEFAULT_DEEPSEEK_BUDGET_CNY);
  const pxBudget = Number(ledger.pixverseBudgetUsd ?? DEFAULT_PIXVERSE_BUDGET_USD);
  const dsSpent = Number(ledger.deepseekSpentCny) || 0;
  const pxSpent = Number(ledger.pixverseSpentUsd) || 0;
  return {
    deepseek: {
      budgetCny: dsBudget,
      spentCny: roundMoney(dsSpent),
      remainingCny: roundMoney(Math.max(0, dsBudget - dsSpent)),
      calls: Number(ledger.deepseekCalls) || 0,
      promptTokens: Number(ledger.promptTokens) || 0,
      completionTokens: Number(ledger.completionTokens) || 0,
    },
    pixverse: {
      budgetUsd: pxBudget,
      spentUsd: roundMoney(pxSpent),
      remainingUsd: roundMoney(Math.max(0, pxBudget - pxSpent)),
      calls: Number(ledger.pixverseCalls) || 0,
    },
    recent: Array.isArray(ledger.recent) ? ledger.recent : [],
  };
}

function globalDay() {
  return new Date().toISOString().slice(0, 10);
}

async function loadGlobalCap(env) {
  const key = GLOBAL_CAP_PREFIX + globalDay();
  if (!env.GAMES_KV) return { key, cap: { deepseekCny: 0, pixverseUsd: 0 } };
  const raw = await env.GAMES_KV.get(key);
  let cap = { deepseekCny: 0, pixverseUsd: 0 };
  if (raw) {
    try {
      cap = { ...cap, ...JSON.parse(raw) };
    } catch {
      // reset malformed record
    }
  }
  return { key, cap };
}

async function addGlobalSpend(env, service, amount) {
  if (!env.GAMES_KV) return;
  const { key, cap } = await loadGlobalCap(env);
  if (service === 'deepseek') cap.deepseekCny = roundMoney((Number(cap.deepseekCny) || 0) + amount);
  else cap.pixverseUsd = roundMoney((Number(cap.pixverseUsd) || 0) + amount);
  cap.updatedAt = Date.now();
  try { await env.GAMES_KV.put(key, JSON.stringify(cap), { expirationTtl: 3 * 86400 }); } catch { /* KV daily write cap */ }
}

async function globalCapReached(env, service) {
  const { cap } = await loadGlobalCap(env);
  if (service === 'deepseek') {
    return (Number(cap.deepseekCny) || 0) >= envNumber(env, 'GLOBAL_DAILY_DEEPSEEK_CNY', DEFAULT_GLOBAL_DAILY_DEEPSEEK_CNY);
  }
  return (Number(cap.pixverseUsd) || 0) >= envNumber(env, 'GLOBAL_DAILY_PIXVERSE_USD', DEFAULT_GLOBAL_DAILY_PIXVERSE_USD);
}

function freshAttrBucket() {
  return {
    updatedAt: Date.now(),
    totals: { deepseekCalls: 0, deepseekCny: 0, pixverseCalls: 0, pixverseUsd: 0 },
    bySource: {},
    byGame: {},
  };
}

async function loadAttrBucket(env, key) {
  if (!env.GAMES_KV) return freshAttrBucket();
  const raw = await env.GAMES_KV.get(key);
  if (!raw) return freshAttrBucket();
  try {
    const parsed = JSON.parse(raw);
    return {
      ...freshAttrBucket(),
      ...parsed,
      totals: { ...freshAttrBucket().totals, ...(parsed.totals || {}) },
      bySource: parsed.bySource && typeof parsed.bySource === 'object' ? parsed.bySource : {},
      byGame: parsed.byGame && typeof parsed.byGame === 'object' ? parsed.byGame : {},
    };
  } catch {
    return freshAttrBucket();
  }
}

function applyAttrDelta(bucket, { service, source, gameId, costCny = 0, costUsd = 0 }) {
  const src = source || 'web';
  if (!bucket.bySource[src]) {
    bucket.bySource[src] = { deepseekCalls: 0, deepseekCny: 0, pixverseCalls: 0, pixverseUsd: 0 };
  }
  if (service === 'deepseek') {
    bucket.totals.deepseekCalls += 1;
    bucket.totals.deepseekCny = roundMoney(bucket.totals.deepseekCny + costCny, 6);
    bucket.bySource[src].deepseekCalls += 1;
    bucket.bySource[src].deepseekCny = roundMoney(bucket.bySource[src].deepseekCny + costCny, 6);
  } else {
    bucket.totals.pixverseCalls += 1;
    bucket.totals.pixverseUsd = roundMoney(bucket.totals.pixverseUsd + costUsd, 6);
    bucket.bySource[src].pixverseCalls += 1;
    bucket.bySource[src].pixverseUsd = roundMoney(bucket.bySource[src].pixverseUsd + costUsd, 6);
  }

  if (gameId) {
    if (!bucket.byGame[gameId]) {
      bucket.byGame[gameId] = {
        source: src,
        deepseekCalls: 0,
        deepseekCny: 0,
        pixverseCalls: 0,
        pixverseUsd: 0,
        lastSeenAt: Date.now(),
      };
    }
    const g = bucket.byGame[gameId];
    g.source = src;
    g.lastSeenAt = Date.now();
    if (service === 'deepseek') {
      g.deepseekCalls += 1;
      g.deepseekCny = roundMoney(g.deepseekCny + costCny, 6);
    } else {
      g.pixverseCalls += 1;
      g.pixverseUsd = roundMoney(g.pixverseUsd + costUsd, 6);
    }
    const keys = Object.keys(bucket.byGame);
    if (keys.length > MAX_ATTR_GAMES) {
      keys.sort((a, b) => (bucket.byGame[b].lastSeenAt || 0) - (bucket.byGame[a].lastSeenAt || 0));
      for (const drop of keys.slice(MAX_ATTR_GAMES)) delete bucket.byGame[drop];
    }
  }
  bucket.updatedAt = Date.now();
}

async function recordAttribution(env, delta) {
  if (!env.GAMES_KV) return;
  const dayKey = ATTR_PREFIX + globalDay();
  const totalKey = ATTR_PREFIX + 'total';
  const [dayBucket, totalBucket] = await Promise.all([
    loadAttrBucket(env, dayKey),
    loadAttrBucket(env, totalKey),
  ]);
  applyAttrDelta(dayBucket, delta);
  applyAttrDelta(totalBucket, delta);
  try {
    await Promise.all([
      env.GAMES_KV.put(dayKey, JSON.stringify(dayBucket), { expirationTtl: 90 * 86400 }),
      env.GAMES_KV.put(totalKey, JSON.stringify(totalBucket)),
    ]);
  } catch { /* KV daily write cap */ }
}

function globalCapResponse() {
  return jsonResponse({ error: 'GLOBAL_DAILY_CAP_REACHED', message: GLOBAL_CAP_MESSAGE }, 503);
}

function quotaExhaustedResponse(service, ledger) {
  return jsonResponse({ error: 'FREE_QUOTA_EXHAUSTED', service, ledger: publicLedger(ledger) }, 402);
}

function remainingHeaders(ledger) {
  const pub = publicLedger(ledger);
  return {
    'X-C2G-DeepSeek-Remaining': pub.deepseek.remainingCny.toFixed(4),
    'X-C2G-PixVerse-Remaining': pub.pixverse.remainingUsd.toFixed(4),
  };
}

function computeDeepseekCost(usage, messages, maxTokens) {
  if (usage && typeof usage === 'object' && (usage.prompt_tokens != null || usage.completion_tokens != null)) {
    const prompt = Math.max(0, Number(usage.prompt_tokens) || 0);
    const completion = Math.max(0, Number(usage.completion_tokens) || 0);
    let hit = Math.max(0, Number(usage.prompt_cache_hit_tokens) || 0);
    let miss;
    if (usage.prompt_cache_miss_tokens != null) {
      miss = Math.max(0, Number(usage.prompt_cache_miss_tokens) || 0);
    } else {
      hit = Math.min(hit, prompt);
      miss = Math.max(0, prompt - hit);
    }
    const costCny =
      (hit * DS_CACHE_HIT_CNY_PER_M + miss * DS_CACHE_MISS_CNY_PER_M + completion * DS_OUTPUT_CNY_PER_M) / 1e6;
    return { costCny: roundMoney(costCny, 8), promptTokens: prompt, completionTokens: completion, estimated: false };
  }
  const chars = JSON.stringify(messages || []).length;
  const promptTokens = Math.ceil(chars / 1.6);
  const completionTokens = Math.max(0, Number(maxTokens) || 900);
  const costCny = (promptTokens * DS_CACHE_MISS_CNY_PER_M + completionTokens * DS_OUTPUT_CNY_PER_M) / 1e6;
  return { costCny: roundMoney(costCny, 8), promptTokens, completionTokens, estimated: true };
}

function pushRecent(ledger, entry) {
  const recent = Array.isArray(ledger.recent) ? ledger.recent : [];
  ledger.recent = [entry, ...recent].slice(0, RECENT_LIMIT);
}

function pixverseStatusText(code) {
  const n = Number(code);
  if (n === 1) return 'completed';
  if (n === 5) return 'generating';
  if (n === 7) return 'moderated';
  if (n === 8) return 'failed';
  return 'unknown';
}

function decodeBase64Image(input) {
  const str = String(input || '').trim();
  const dataUrlMatch = str.match(/^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i);
  const mime = dataUrlMatch ? dataUrlMatch[1].toLowerCase() : 'image/png';
  const b64 = dataUrlMatch ? dataUrlMatch[2] : str;
  const binary = atob(b64);
  if (binary.length < 512) {
    throw new Error('Image payload is too small or blank');
  }
  if (binary.length > MAX_UPLOAD_IMAGE_BYTES) {
    throw new Error('Image exceeds 8 MB limit');
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const isJpg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isWebp = bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46;
  if (!isPng && !isJpg && !isWebp) {
    throw new Error('Unsupported or corrupt image binary');
  }
  const ext = mime.includes('jpeg') || mime.includes('jpg') ? 'jpg' : mime.includes('webp') ? 'webp' : 'png';
  return { bytes, mime, ext };
}

async function uploadImageToPixverse(env, { imageBase64, imageUrl }) {
  let bytes;
  let mime = 'image/png';
  let ext = 'png';

  if (imageBase64) {
    const decoded = decodeBase64Image(imageBase64);
    bytes = decoded.bytes;
    mime = decoded.mime;
    ext = decoded.ext;
  } else if (imageUrl) {
    const imgResp = await fetch(imageUrl);
    if (!imgResp.ok) throw new Error(`Failed to fetch image_url (${imgResp.status})`);
    const buf = await imgResp.arrayBuffer();
    if (buf.byteLength > MAX_UPLOAD_IMAGE_BYTES) throw new Error('image_url exceeds 8 MB limit');
    bytes = new Uint8Array(buf);
    mime = (imgResp.headers.get('content-type') || 'image/png').split(';')[0].trim();
    ext = mime.includes('jpeg') || mime.includes('jpg') ? 'jpg' : mime.includes('webp') ? 'webp' : 'png';
  } else {
    return null;
  }

  if (!bytes || bytes.byteLength < 1024) {
    throw new Error('Source portrait image is empty or corrupted');
  }
  const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const isJpg = bytes[0] === 0xff && bytes[1] === 0xd8;
  const isWebp = bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46;
  if (!isPng && !isJpg && !isWebp) {
    throw new Error('Source portrait is not a valid PNG/JPEG/WebP image');
  }
  const form = new FormData();
  form.append('image', new Blob([bytes], { type: mime }), `frame.${ext}`);
  const up = await fetch('https://app-api.pixverse.ai/openapi/v2/image/upload', {
    method: 'POST',
    headers: {
      'API-KEY': env.PIXVERSE_API_KEY,
      'Ai-trace-id': crypto.randomUUID(),
    },
    body: form,
  });
  const text = await up.text();
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`PixVerse image upload failed (${up.status})`);
  }
  const imgId = parsed?.Resp?.img_id;
  if (!up.ok || !imgId || (parsed?.ErrCode != null && Number(parsed.ErrCode) !== 0)) {
    throw new Error(parsed?.ErrMsg || `PixVerse image upload failed (${up.status})`);
  }
  return imgId;
}


// ---------------------------------------------------------------------------
// R2 asset hosting (portraits, SBS idle loops, scene videos, audio, 3DGS .splat/.spz/.ply)
// ---------------------------------------------------------------------------
const MAX_ASSET_BYTES = 25 * 1024 * 1024; // 25 MB per file
const DAILY_ASSET_UPLOAD_COUNT = 300; // per IP per day
const DAILY_ASSET_UPLOAD_BYTES = 1024 * 1024 * 1024; // 1 GB per IP per day
const ASSET_MIME_BY_EXT = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  spz: 'application/octet-stream',
  splat: 'application/octet-stream',
  ply: 'application/octet-stream',
  glb: 'model/gltf-binary',
  gltf: 'model/gltf+json',
  bin: 'application/octet-stream',
  json: 'application/json',
};
const ASSET_EXT_BY_MIME = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/wave': 'wav',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'model/gltf-binary': 'glb',
  'model/gltf+json': 'gltf',
  'application/json': 'json',
};
const ASSET_KEY_RE = /^assets\/[a-z0-9_-]{1,48}\/[a-f0-9]{32}\.[a-z0-9]{2,5}$/;

function safeAssetSegment(value) {
  const s = String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return s || '';
}

function extOfName(name) {
  const m = String(name || '').toLowerCase().match(/\.([a-z0-9]{2,5})(?:[?#].*)?$/);
  return m ? m[1] : '';
}

function safeDecode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

async function sha256Hex(buf) {
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function checkAssetQuota(request, env, bytes) {
  if (!env.GAMES_KV) return { allowed: true };
  const day = new Date().toISOString().slice(0, 10);
  const key = `assetquota:${day}:${clientIp(request)}`;
  let cur = { count: 0, bytes: 0 };
  try {
    const raw = await env.GAMES_KV.get(key);
    if (raw) cur = { ...cur, ...JSON.parse(raw) };
  } catch {
    // treat as empty
  }
  if (cur.count + 1 > DAILY_ASSET_UPLOAD_COUNT || cur.bytes + bytes > DAILY_ASSET_UPLOAD_BYTES) {
    return { allowed: false, ...cur };
  }
  const next = { count: cur.count + 1, bytes: cur.bytes + bytes };
  try { await env.GAMES_KV.put(key, JSON.stringify(next), { expirationTtl: 172800 }); } catch { /* KV daily write cap */ }
  return { allowed: true, ...next };
}

async function handleAssetUpload(request, env, url) {
  if (!env.ASSETS_R2) return jsonResponse({ error: 'ASSETS_R2 bucket not bound' }, 503);
  const declared = Number(request.headers.get('Content-Length') || 0);
  if (declared > MAX_ASSET_BYTES + 64 * 1024) {
    return jsonResponse({ error: '文件超过 25 MB 限制' }, 413);
  }
  const reqType = (request.headers.get('Content-Type') || '').toLowerCase();
  let buf;
  let filename = request.headers.get('X-Filename') || '';
  let fileType = '';
  let gameId = request.headers.get('X-Game-Id') || request.headers.get('X-C2G-Game-Id') || '';
  let clientId = request.headers.get('X-Client-Id') || '';
  try {
    if (reqType.includes('multipart/form-data')) {
      const form = await request.formData();
      const file = form.get('file');
      if (!file || typeof file === 'string') return jsonResponse({ error: 'multipart field "file" is required' }, 400);
      buf = await file.arrayBuffer();
      filename = filename || file.name || '';
      fileType = file.type || '';
      gameId = gameId || String(form.get('gameId') || '');
      clientId = clientId || String(form.get('clientId') || '');
    } else {
      buf = await request.arrayBuffer();
      fileType = reqType.split(';')[0].trim();
    }
  } catch {
    return jsonResponse({ error: 'Could not read upload body' }, 400);
  }
  filename = safeDecode(filename);
  const bytes = buf.byteLength;
  if (!bytes) return jsonResponse({ error: 'Empty upload' }, 400);
  if (bytes > MAX_ASSET_BYTES) return jsonResponse({ error: '文件超过 25 MB 限制' }, 413);

  let ext = extOfName(filename);
  if (!ext && fileType) ext = ASSET_EXT_BY_MIME[fileType] || '';
  if (!ext || !ASSET_MIME_BY_EXT[ext]) {
    return jsonResponse(
      {
        error: 'Unsupported asset type. Allowed: ' + Object.keys(ASSET_MIME_BY_EXT).join(', '),
        hint: 'Send X-Filename (or multipart file name) so the extension can be detected.',
      },
      415
    );
  }
  // Always serve with the canonical type for the extension (never text/html etc.).
  const contentType = ASSET_MIME_BY_EXT[ext];

  const quota = await checkAssetQuota(request, env, bytes);
  if (!quota.allowed) {
    return jsonResponse({ error: '今日素材上传次数或总量已达上限，请明天再试。' }, 429);
  }

  const owner = safeAssetSegment(gameId) || safeAssetSegment(clientId) || 'shared';
  const hash = (await sha256Hex(buf)).slice(0, 32);
  const key = `assets/${owner}/${hash}.${ext}`;
  const metaKey = `assetmeta:${key}`;

  let deleteToken = '';
  const existing = await env.ASSETS_R2.head(key);
  if (env.GAMES_KV) {
    const metaRaw = await env.GAMES_KV.get(metaKey);
    if (metaRaw) {
      try {
        deleteToken = JSON.parse(metaRaw).deleteToken || '';
      } catch {
        deleteToken = '';
      }
    }
  }
  if (!deleteToken) deleteToken = randomCode(24);
  if (!existing) {
    await env.ASSETS_R2.put(key, buf, {
      httpMetadata: { contentType, cacheControl: 'public, max-age=31536000, immutable' },
      customMetadata: { uploadedAt: String(Date.now()) },
    });
  }
  if (env.GAMES_KV) {
    try { await env.GAMES_KV.put(metaKey, JSON.stringify({ deleteToken, bytes, contentType, createdAt: Date.now() })); } catch { /* KV daily write cap */ }
  }
  return jsonResponse(
    {
      ok: true,
      key,
      url: `${url.origin}/api/assets/${key}`,
      bytes,
      contentType,
      deduplicated: Boolean(existing),
      deleteToken,
    },
    existing ? 200 : 201
  );
}

function parseByteRange(header, size) {
  // returns { offset, length } | 'unsatisfiable' | null (ignore)
  const m = String(header || '').trim().match(/^bytes=(\d*)-(\d*)$/);
  if (!m || (m[1] === '' && m[2] === '')) return null;
  if (m[1] === '') {
    const suffix = parseInt(m[2], 10);
    if (!suffix) return 'unsatisfiable';
    const length = Math.min(suffix, size);
    return { offset: size - length, length };
  }
  const start = parseInt(m[1], 10);
  if (start >= size) return 'unsatisfiable';
  let end = m[2] === '' ? size - 1 : Math.min(parseInt(m[2], 10), size - 1);
  if (end < start) return 'unsatisfiable';
  return { offset: start, length: end - start + 1 };
}

async function handleAssetRead(request, env, key) {
  if (!env.ASSETS_R2) return jsonResponse({ error: 'ASSETS_R2 bucket not bound' }, 503);
  if (!ASSET_KEY_RE.test(key)) return jsonResponse({ error: 'Invalid asset key' }, 400);
  const isHead = request.method === 'HEAD';
  const rangeHeader = request.headers.get('Range');

  const head = await env.ASSETS_R2.head(key);
  if (!head) return jsonResponse({ error: 'Asset not found' }, 404);

  const headers = new Headers();
  head.writeHttpMetadata(headers);
  if (!headers.get('Content-Type')) headers.set('Content-Type', ASSET_MIME_BY_EXT[extOfName(key)] || 'application/octet-stream');
  headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  headers.set('Access-Control-Allow-Origin', '*');
  headers.set('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  headers.set('Access-Control-Allow-Headers', 'Range, Content-Type');
  headers.set('Access-Control-Expose-Headers', 'Content-Range, Accept-Ranges, Content-Length, ETag');
  headers.set('Accept-Ranges', 'bytes');
  headers.set('ETag', head.httpEtag);
  headers.set('X-Content-Type-Options', 'nosniff');

  let range = null;
  if (rangeHeader) {
    range = parseByteRange(rangeHeader, head.size);
    if (range === 'unsatisfiable') {
      headers.set('Content-Range', `bytes */${head.size}`);
      return new Response(null, { status: 416, headers });
    }
  }

  if (isHead) {
    if (range) {
      headers.set('Content-Range', `bytes ${range.offset}-${range.offset + range.length - 1}/${head.size}`);
      headers.set('Content-Length', String(range.length));
      return new Response(null, { status: 206, headers });
    }
    headers.set('Content-Length', String(head.size));
    return new Response(null, { status: 200, headers });
  }

  const obj = range
    ? await env.ASSETS_R2.get(key, { range: { offset: range.offset, length: range.length } })
    : await env.ASSETS_R2.get(key);
  if (!obj) return jsonResponse({ error: 'Asset not found' }, 404);
  if (range) {
    headers.set('Content-Range', `bytes ${range.offset}-${range.offset + range.length - 1}/${head.size}`);
    headers.set('Content-Length', String(range.length));
    return new Response(obj.body, { status: 206, headers });
  }
  headers.set('Content-Length', String(head.size));
  return new Response(obj.body, { status: 200, headers });
}

async function handleAssetDelete(request, env, key) {
  if (!env.ASSETS_R2) return jsonResponse({ error: 'ASSETS_R2 bucket not bound' }, 503);
  if (!ASSET_KEY_RE.test(key)) return jsonResponse({ error: 'Invalid asset key' }, 400);
  const token = request.headers.get('X-Asset-Token') || '';
  const metaKey = `assetmeta:${key}`;
  const metaRaw = env.GAMES_KV ? await env.GAMES_KV.get(metaKey) : null;
  let stored = '';
  try {
    stored = metaRaw ? JSON.parse(metaRaw).deleteToken || '' : '';
  } catch {
    stored = '';
  }
  if (!stored || !token || token !== stored) {
    return jsonResponse({ error: 'Invalid or missing X-Asset-Token' }, 403);
  }
  await env.ASSETS_R2.delete(key);
  await env.GAMES_KV.delete(metaKey);
  return jsonResponse({ ok: true, key, deleted: true }, 200);
}

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders() });
  }

  // --- Health check ---
  if ((url.pathname === '/' || url.pathname === '/api/health') && request.method === 'GET') {
    return jsonResponse(
      {
        ok: true,
        service: 'card2game-sponsor-proxy',
        kv: Boolean(env.GAMES_KV),
        r2: Boolean(env.ASSETS_R2),
        deepseek: Boolean(env.DEEPSEEK_API_KEY),
        pixverse: Boolean(env.PIXVERSE_API_KEY),
      },
      200
    );
  }

  // --- R2 Assets ---
  if (url.pathname === '/api/assets' && request.method === 'POST') {
    return handleAssetUpload(request, env, url);
  }
  if (url.pathname === '/api/assets' && request.method !== 'OPTIONS') {
    return jsonResponse({ error: 'Use POST /api/assets to upload' }, 405);
  }
  // --- Re-host PixVerse media URL into R2: POST /api/assets/import-url ---
  if (url.pathname === '/api/assets/import-url' && request.method === 'POST') {
    if (!env.ASSETS_R2) {
      return jsonResponse({ error: 'ASSETS_R2 bucket not configured on worker' }, 503);
    }
    let payload;
    try {
      payload = await request.json();
    } catch {
      return jsonResponse({ error: 'Invalid JSON body' }, 400);
    }
    const sourceUrlStr = String(payload.url || '').trim();
    if (!sourceUrlStr) return jsonResponse({ error: 'url is required' }, 400);
    let parsedUrl;
    try {
      parsedUrl = new URL(sourceUrlStr);
    } catch {
      return jsonResponse({ error: 'Invalid url' }, 400);
    }
    const host = parsedUrl.hostname.toLowerCase();
    const allowedHost =
      parsedUrl.protocol === 'https:' &&
      (host === 'pixverse.ai' ||
        host.endsWith('.pixverse.ai') ||
        host.endsWith('.pixversecdn.com') ||
        host.endsWith('.aliyuncs.com'));
    if (!allowedHost) {
      return jsonResponse({ error: 'Only PixVerse media HTTPS URLs may be imported' }, 403);
    }
    let upstream;
    try {
      upstream = await fetch(sourceUrlStr, { method: 'GET' });
    } catch {
      return jsonResponse({ error: 'Failed to fetch upstream media' }, 502);
    }
    if (!upstream.ok) {
      return jsonResponse({ error: `Upstream media returned HTTP ${upstream.status}` }, 502);
    }
    const buf = await upstream.arrayBuffer();
    const bytes = buf.byteLength;
    if (!bytes) return jsonResponse({ error: 'Empty upstream media' }, 502);
    if (bytes > MAX_ASSET_BYTES) return jsonResponse({ error: 'Upstream media exceeds 25 MB limit' }, 413);

    const upstreamType = (upstream.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const hintedName = safeDecode(String(payload.filename || parsedUrl.pathname.split('/').pop() || ''));
    let ext = extOfName(hintedName);
    if (!ext && upstreamType) ext = ASSET_EXT_BY_MIME[upstreamType] || '';
    if (!ext) ext = 'mp4';
    if (!ASSET_MIME_BY_EXT[ext]) ext = 'mp4';
    const contentType = ASSET_MIME_BY_EXT[ext];

    const quota = await checkAssetQuota(request, env, bytes);
    if (!quota.allowed) {
      return jsonResponse({ error: '今日素材上传次数或总量已达上限，请明天再试。' }, 429);
    }

    const owner = safeAssetSegment(String(payload.gameId || '')) || 'pixverse';
    const hash = (await sha256Hex(buf)).slice(0, 32);
    const key = `assets/${owner}/${hash}.${ext}`;
    const existing = await env.ASSETS_R2.head(key);
    if (!existing) {
      await env.ASSETS_R2.put(key, buf, {
        httpMetadata: { contentType, cacheControl: 'public, max-age=31536000, immutable' },
        customMetadata: { uploadedAt: String(Date.now()), importedFrom: host },
      });
    }
    return jsonResponse(
      {
        ok: true,
        key,
        url: `${url.origin}/api/assets/${key}`,
        bytes,
        contentType,
        deduplicated: Boolean(existing),
      },
      existing ? 200 : 201
    );
  }

  const assetMatch = url.pathname.match(/^\/api\/assets\/(.+)$/);
  if (assetMatch) {
    const key = safeDecode(assetMatch[1]).replace(/^\/+/, '');
    if (request.method === 'GET' || request.method === 'HEAD') return handleAssetRead(request, env, key);
    if (request.method === 'DELETE') return handleAssetDelete(request, env, key);
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  // --- Attribution Stats: GET /api/stats ---
  if (url.pathname === '/api/stats' && request.method === 'GET') {
    const reqDay = (url.searchParams.get('day') || '').trim();
    const day = /^\d{4}-\d{2}-\d{2}$/.test(reqDay) ? reqDay : globalDay();
    const [dayStats, totalStats, capInfo] = await Promise.all([
      loadAttrBucket(env, ATTR_PREFIX + day),
      loadAttrBucket(env, ATTR_PREFIX + 'total'),
      loadGlobalCap(env),
    ]);
    return jsonResponse(
      {
        day,
        today: dayStats,
        total: totalStats,
        globalDailyCap: {
          day: globalDay(),
          deepseekCny: capInfo.cap.deepseekCny || 0,
          deepseekLimitCny: envNumber(env, 'GLOBAL_DAILY_DEEPSEEK_CNY', DEFAULT_GLOBAL_DAILY_DEEPSEEK_CNY),
          pixverseUsd: capInfo.cap.pixverseUsd || 0,
          pixverseLimitUsd: envNumber(env, 'GLOBAL_DAILY_PIXVERSE_USD', DEFAULT_GLOBAL_DAILY_PIXVERSE_USD),
        },
      },
      200,
      { 'Cache-Control': 'no-store' }
    );
  }

  // --- Short-link Game Store: POST /api/games ---
  if (url.pathname === '/api/games' && request.method === 'POST') {
    if (!env.GAMES_KV) {
      return jsonResponse({ error: 'GAMES_KV namespace not bound on worker' }, 503);
    }
    const quota = await checkAndIncrementQuota(request, env, 'publish', DAILY_PUBLISH_LIMIT);
    if (!quota.allowed) {
      return jsonResponse({ error: '今日发布短链次数已达上限，请明天再试。' }, 429);
    }
    const text = await request.text();
    if (text.length > MAX_GAME_BYTES) {
      return jsonResponse({ error: '游戏包超过 1.5 MB 限制，请压缩立绘后再发布。' }, 413);
    }
    let game;
    try {
      game = JSON.parse(text);
    } catch {
      return jsonResponse({ error: 'Invalid JSON body' }, 400);
    }
    if (!game || typeof game !== 'object' || !game.title) {
      return jsonResponse({ error: 'Missing required game.title' }, 400);
    }
    const id = randomCode(8);
    const editToken = randomCode(24);
    const record = {
      id,
      editToken,
      updatedAt: Date.now(),
      game: { ...game, id },
    };
    const serialized = JSON.stringify(record);
    let stored = false;
    if (env.GAMES_KV) {
      try { await env.GAMES_KV.put(`game:${id}`, serialized); stored = true; } catch { /* KV daily write cap */ }
    }
    if (env.ASSETS_R2) {
      try {
        await env.ASSETS_R2.put(`_games/${id}.json`, serialized, { httpMetadata: { contentType: 'application/json; charset=utf-8' } });
        stored = true;
      } catch { /* ignore */ }
    }
    if (!stored) return jsonResponse({ error: 'Unable to store game package' }, 503);
    return jsonResponse({ id, editToken }, 201);
  }

  // --- Short-link Game Store: GET / PUT / DELETE /api/games/:id ---
  const gameMatch = url.pathname.match(/^\/api\/games\/([a-z0-9_-]{4,24})$/i);
  if (gameMatch) {
    if (!env.GAMES_KV) {
      return jsonResponse({ error: 'GAMES_KV namespace not bound on worker' }, 503);
    }
    const id = gameMatch[1];
    let raw = env.GAMES_KV ? await env.GAMES_KV.get(`game:${id}`).catch(() => null) : null;
    if (!raw && env.ASSETS_R2) {
      const obj = await env.ASSETS_R2.get(`_games/${id}.json`).catch(() => null);
      if (obj) raw = await obj.text();
    }
    if (!raw) {
      return jsonResponse({ error: 'Game not found' }, 404);
    }
    const record = JSON.parse(raw);

    if (request.method === 'GET') {
      return jsonResponse({ id: record.id, updatedAt: record.updatedAt, game: record.game }, 200);
    }

    if (request.method === 'PUT') {
      const token = request.headers.get('X-Edit-Token') || '';
      if (!token || token !== record.editToken) {
        return jsonResponse({ error: 'Invalid or missing X-Edit-Token' }, 403);
      }
      const text = await request.text();
      if (text.length > MAX_GAME_BYTES) {
        return jsonResponse({ error: '游戏包超过 1.5 MB 限制' }, 413);
      }
      let nextGame;
      try {
        nextGame = JSON.parse(text);
      } catch {
        return jsonResponse({ error: 'Invalid JSON body' }, 400);
      }
      const updated = {
        ...record,
        updatedAt: Date.now(),
        game: { ...nextGame, id },
      };
      const serialized = JSON.stringify(updated);
      if (env.GAMES_KV) {
        try { await env.GAMES_KV.put(`game:${id}`, serialized); } catch { /* KV daily write cap */ }
      }
      if (env.ASSETS_R2) {
        try { await env.ASSETS_R2.put(`_games/${id}.json`, serialized, { httpMetadata: { contentType: 'application/json; charset=utf-8' } }); } catch { /* ignore */ }
      }
      return jsonResponse({ id, updatedAt: updated.updatedAt, ok: true }, 200);
    }

    if (request.method === 'DELETE') {
      const token = request.headers.get('X-Edit-Token') || '';
      if (!token || token !== record.editToken) {
        return jsonResponse({ error: 'Invalid or missing X-Edit-Token' }, 403);
      }
      if (env.GAMES_KV) { try { await env.GAMES_KV.delete(`game:${id}`); } catch {} }
      if (env.ASSETS_R2) { try { await env.ASSETS_R2.delete(`_games/${id}.json`); } catch {} }
      return jsonResponse({ id, deleted: true }, 200);
    }

    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  // --- PixVerse Task Status Proxy: GET /api/pixverse/status/:videoId ---
  const pvStatusMatch = url.pathname.match(/^\/api\/pixverse\/(?:status|result)\/([a-zA-Z0-9_-]{4,64})$/);
  if (pvStatusMatch && request.method === 'GET') {
    if (!env.PIXVERSE_API_KEY) {
      return jsonResponse({ error: 'PIXVERSE_API_KEY not configured on worker' }, 503);
    }
    const videoId = pvStatusMatch[1];
    const upstream = await fetch(`https://app-api.pixverse.ai/openapi/v2/video/result/${encodeURIComponent(videoId)}`, {
      method: 'GET',
      headers: {
        'API-KEY': env.PIXVERSE_API_KEY,
        'Ai-trace-id': crypto.randomUUID(),
      },
    });
    const text = await upstream.text();
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      return new Response(text, {
        status: upstream.status,
        headers: { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders() },
      });
    }
    const resp = parsed?.Resp || {};
    const statusCode = resp.status ?? null;
    return jsonResponse(
      {
        ...parsed,
        video_id: resp.id ?? videoId,
        status: statusCode,
        statusText: pixverseStatusText(statusCode),
        video_url: resp.url || '',
      },
      upstream.status,
      { 'Cache-Control': 'no-store' }
    );
  }

  // --- Real-usage ledger: GET /api/usage ---
  if (url.pathname === '/api/usage' && request.method === 'GET') {
    const ledger = await loadLedger(env, visitorKey(request));
    return new Response(JSON.stringify(publicLedger(ledger)), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        ...remainingHeaders(ledger),
        ...corsHeaders(),
      },
    });
  }

  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  // --- DeepSeek Chat Proxy ---
  if (url.pathname === '/api/chat') {
    if (!env.DEEPSEEK_API_KEY) {
      return jsonResponse({ error: 'DEEPSEEK_API_KEY not configured on worker' }, 503);
    }
    const vKey = visitorKey(request);
    const ledger = await loadLedger(env, vKey);
    if (publicLedger(ledger).deepseek.remainingCny <= 0) {
      return quotaExhaustedResponse('deepseek', ledger);
    }
    if (await globalCapReached(env, 'deepseek')) {
      return globalCapResponse();
    }
    let payload;
    try {
      payload = await request.json();
    } catch {
      return jsonResponse({ error: 'Invalid JSON body' }, 400);
    }
    const attr = extractAttribution(request, payload);
    const model = ALLOWED_MODELS.has(payload.model) ? payload.model : 'deepseek-chat';
    const maxTokens = Math.min(Math.max(128, Number(payload.max_tokens) || 900), 6000);
    let messages = Array.isArray(payload.messages) ? payload.messages.slice(-16) : [];
    if (messages.length === 0) {
      return jsonResponse({ error: 'messages is required' }, 400);
    }
    const jsonMode = payload.response_format?.type === 'json_object';
    if (jsonMode && !messages.some((m) => typeof m?.content === 'string' && /JSON/i.test(m.content))) {
      messages = [
        { role: 'system', content: '只输出一个合法的 JSON 对象。 / Return only one valid JSON object.' },
        ...messages,
      ];
    }
    const upstream = await fetch('https://api.deepseek.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.DEEPSEEK_API_KEY}`,
      },
      body: JSON.stringify({
        model,
        messages,
        max_tokens: maxTokens,
        temperature: typeof payload.temperature === 'number' ? payload.temperature : 0.8,
        ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
      }),
    });
    const bodyText = await upstream.text();
    let billed = ledger;
    if (upstream.ok) {
      let usage = null;
      try {
        usage = JSON.parse(bodyText)?.usage || null;
      } catch {
        usage = null;
      }
      const cost = computeDeepseekCost(usage, messages, maxTokens);
      billed = await loadLedger(env, vKey);
      billed.deepseekSpentCny = roundMoney((Number(billed.deepseekSpentCny) || 0) + cost.costCny, 8);
      billed.deepseekCalls = (Number(billed.deepseekCalls) || 0) + 1;
      billed.promptTokens = (Number(billed.promptTokens) || 0) + cost.promptTokens;
      billed.completionTokens = (Number(billed.completionTokens) || 0) + cost.completionTokens;
      pushRecent(billed, {
        ts: Date.now(),
        service: 'deepseek',
        model,
        source: attr.source,
        ...(attr.gameId ? { gameId: attr.gameId } : {}),
        promptTokens: cost.promptTokens,
        completionTokens: cost.completionTokens,
        costCny: cost.costCny,
        ...(cost.estimated ? { estimated: true } : {}),
      });
      await saveLedger(env, vKey, billed);
      await addGlobalSpend(env, 'deepseek', cost.costCny);
      await recordAttribution(env, {
        service: 'deepseek',
        source: attr.source,
        gameId: attr.gameId,
        costCny: cost.costCny,
      });
    }
    return new Response(bodyText, {
      status: upstream.status,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        ...remainingHeaders(billed),
        ...corsHeaders(),
      },
    });
  }

  // --- PixVerse Visual Proxy (t2v + i2v + attribution) ---
  if (url.pathname === '/api/pixverse') {
    if (!env.PIXVERSE_API_KEY) {
      return jsonResponse({ error: 'PIXVERSE_API_KEY not configured on worker' }, 503);
    }
    const vKey = visitorKey(request);
    const ledger = await loadLedger(env, vKey);
    if (publicLedger(ledger).pixverse.remainingUsd <= 0) {
      return quotaExhaustedResponse('pixverse', ledger);
    }
    if (await globalCapReached(env, 'pixverse')) {
      return globalCapResponse();
    }
    let payload;
    try {
      payload = await request.json();
    } catch {
      return jsonResponse({ error: 'Invalid JSON body' }, 400);
    }
    const attr = extractAttribution(request, payload);
    const prompt = String(payload.prompt || '').trim().slice(0, 800);
    if (!prompt) {
      return jsonResponse({ error: 'prompt is required' }, 400);
    }

    const model = ALLOWED_PIXVERSE_MODELS.has(payload.model) ? payload.model : 'v4.5';
    const quality = ALLOWED_PIXVERSE_QUALITIES.has(payload.quality) ? payload.quality : '540p';
    const rawDur = Math.round(Number(payload.duration) || 5);
    const duration = model === 'v6' ? Math.min(Math.max(1, rawDur), 10) : rawDur === 8 ? 8 : 5;
    const aspectRatio = ALLOWED_ASPECT_RATIOS.has(payload.aspect_ratio) ? payload.aspect_ratio : '16:9';

    const modeRaw = String(payload.mode || '').toLowerCase();
    const isFusion = modeRaw === 'fusion';
    const toSafeImgId = (id) =>
      typeof id === 'number'
        ? id
        : /^\d+$/.test(String(id || '')) && Number.isSafeInteger(Number(id))
          ? Number(id)
          : id;

    let imgId = payload.img_id || null;
    let subjectImgId = payload.subject_img_id || null;
    let backgroundImgId = payload.background_img_id || null;

    if (isFusion) {
      const subB64 = payload.subject_image_base64 || payload.image_base64;
      const subUrl = payload.subject_image_url || payload.image_url;
      const bgB64 = payload.background_image_base64;
      const bgUrl = payload.background_image_url;
      if ((!subjectImgId && !subB64 && !subUrl) || (!backgroundImgId && !bgB64 && !bgUrl)) {
        return jsonResponse({ error: 'fusion requires both subject and background images' }, 400);
      }
      try {
        const [subRes, bgRes] = await Promise.all([
          subjectImgId
            ? Promise.resolve(subjectImgId)
            : uploadImageToPixverse(env, { imageBase64: subB64, imageUrl: subUrl }),
          backgroundImgId
            ? Promise.resolve(backgroundImgId)
            : uploadImageToPixverse(env, { imageBase64: bgB64, imageUrl: bgUrl }),
        ]);
        subjectImgId = subRes;
        backgroundImgId = bgRes;
      } catch (err) {
        return jsonResponse({ error: err.message || 'Fusion image upload failed' }, 400);
      }
    } else if (!imgId && (payload.image_base64 || payload.image_url)) {
      try {
        imgId = await uploadImageToPixverse(env, {
          imageBase64: payload.image_base64,
          imageUrl: payload.image_url,
        });
      } catch (err) {
        return jsonResponse({ error: err.message || 'Image upload failed' }, 400);
      }
    }

    const isI2V = !isFusion && Boolean(imgId);
    const wantsLoop =
      !isFusion &&
      (payload.loop === true ||
        payload.loop === 'true' ||
        modeRaw === 'transition' ||
        modeRaw === 'loop' ||
        Boolean(payload.last_frame_img));
    const requiresImage =
      wantsLoop || modeRaw === 'i2v' || modeRaw === 'idle' || modeRaw === 'image_to_video';
    const isLoop = wantsLoop && isI2V;
    if (requiresImage && !isI2V) {
      return jsonResponse({ error: 'idle/loop/i2v requires a valid source image (refusing t2v fallback)' }, 400);
    }
    const safeImgId = toSafeImgId(imgId);

    // Seamless idle loop: first and last keyframe are the SAME uploaded image,
    // so the clip starts and ends on the identical portrait (locked framing).
    const loopModel = ALLOWED_PIXVERSE_TRANSITION_MODELS.has(payload.model) ? payload.model : 'v6';
    const fusionModel = ALLOWED_PIXVERSE_MODELS.has(payload.model) && payload.model !== 'v3.5' ? payload.model : 'v6';
    const endpoint = isFusion
      ? 'https://app-api.pixverse.ai/openapi/v2/video/fusion/generate'
      : isLoop
        ? 'https://app-api.pixverse.ai/openapi/v2/video/transition/generate'
        : isI2V
          ? 'https://app-api.pixverse.ai/openapi/v2/video/img/generate'
          : env.PIXVERSE_ENDPOINT || 'https://app-api.pixverse.ai/openapi/v2/video/text/generate';

    const upstreamBody = isFusion
      ? {
          model: fusionModel,
          duration,
          quality,
          aspect_ratio: aspectRatio,
          prompt,
          image_references: [
            { type: 'subject', img_id: toSafeImgId(subjectImgId), ref_name: 'character' },
            { type: 'background', img_id: toSafeImgId(backgroundImgId), ref_name: 'scene' },
          ],
        }
      : isLoop
        ? {
            first_frame_img: safeImgId,
            last_frame_img: safeImgId,
            prompt,
            duration,
            model: loopModel,
            quality,
            generate_audio_switch: false,
          }
        : isI2V
          ? {
              img_id: safeImgId,
              prompt,
              duration,
              model,
              quality,
              motion_mode: payload.motion_mode === 'fast' ? 'fast' : 'normal',
            }
          : {
              prompt,
              aspect_ratio: aspectRatio,
              duration,
              model,
              quality,
            };

    const upstream = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'API-KEY': env.PIXVERSE_API_KEY,
        'Ai-trace-id': crypto.randomUUID(),
      },
      body: JSON.stringify(upstreamBody),
    });
    const bodyText = await upstream.text();
    let billed = ledger;
    let submitted = upstream.ok;
    let parsedResp = null;
    if (submitted) {
      try {
        parsedResp = JSON.parse(bodyText);
        if (parsedResp && typeof parsedResp === 'object' && parsedResp.ErrCode != null && Number(parsedResp.ErrCode) !== 0) {
          submitted = false;
        }
      } catch {
        // non-JSON 2xx: treat as submitted
      }
    }
    if (submitted) {
      const kindRaw = String(payload.kind || payload.type || payload.mode || '').toLowerCase();
      const isImage = kindRaw === 'image' || kindRaw === 'img' || kindRaw === 'picture';
      const unitCost = isImage ? PIXVERSE_IMAGE_USD : PIXVERSE_VIDEO_USD;
      billed = await loadLedger(env, vKey);
      billed.pixverseSpentUsd = roundMoney((Number(billed.pixverseSpentUsd) || 0) + unitCost);
      billed.pixverseCalls = (Number(billed.pixverseCalls) || 0) + 1;
      pushRecent(billed, {
        ts: Date.now(),
        service: 'pixverse',
        kind: isImage ? 'image' : isFusion ? 'fusion' : isLoop ? 'loop' : isI2V ? 'i2v' : 't2v',
        source: attr.source,
        ...(attr.gameId ? { gameId: attr.gameId } : {}),
        costUsd: unitCost,
      });
      await saveLedger(env, vKey, billed);
      await addGlobalSpend(env, 'pixverse', unitCost);
      await recordAttribution(env, {
        service: 'pixverse',
        source: attr.source,
        gameId: attr.gameId,
        costUsd: unitCost,
      });
    }
    return new Response(bodyText, {
      status: upstream.status,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        ...remainingHeaders(billed),
        ...corsHeaders(),
      },
    });
  }

  return jsonResponse({ error: 'Not found' }, 404);
}
