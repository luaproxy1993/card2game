var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// .wrangler/tmp/pages-Kn8Wq1/functionsWorker-0.8066045762743923.mjs
var __defProp2 = Object.defineProperty;
var __name2 = /* @__PURE__ */ __name((target, value) => __defProp2(target, "name", { value, configurable: true }), "__name");
var ALLOWED_MODELS = /* @__PURE__ */ new Set(["deepseek-chat", "deepseek-reasoner"]);
var ALLOWED_PIXVERSE_MODELS = /* @__PURE__ */ new Set(["v3.5", "v4.5", "v5"]);
var ALLOWED_PIXVERSE_QUALITIES = /* @__PURE__ */ new Set(["360p", "540p", "720p"]);
var ALLOWED_ASPECT_RATIOS = /* @__PURE__ */ new Set(["16:9", "9:16", "1:1", "3:4", "4:3"]);
var DAILY_PUBLISH_LIMIT = 20;
var MAX_GAME_BYTES = 15e5;
var MAX_UPLOAD_IMAGE_BYTES = 8 * 1024 * 1024;
function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, HEAD, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Edit-Token, X-Client-Id, X-C2G-Source, X-C2G-Game-Id, X-Filename, X-Game-Id, X-Asset-Token, Range",
    "Access-Control-Expose-Headers": "X-C2G-DeepSeek-Remaining, X-C2G-PixVerse-Remaining, Content-Range, Accept-Ranges, Content-Length, ETag",
    "Access-Control-Max-Age": "86400"
  };
}
__name(corsHeaders, "corsHeaders");
__name2(corsHeaders, "corsHeaders");
function jsonResponse(body, status, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...corsHeaders(),
      ...extraHeaders
    }
  });
}
__name(jsonResponse, "jsonResponse");
__name2(jsonResponse, "jsonResponse");
function randomCode(len = 8) {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < len; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}
__name(randomCode, "randomCode");
__name2(randomCode, "randomCode");
async function checkAndIncrementQuota(request, env, bucket, limit) {
  const ip = request.headers.get("CF-Connecting-IP") || request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() || "unknown";
  const day = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
  const key = `quota:${bucket}:${day}:${ip}`;
  if (env.RATE_LIMIT_KV) {
    const raw = await env.RATE_LIMIT_KV.get(key);
    const count2 = raw ? parseInt(raw, 10) || 0 : 0;
    if (count2 >= limit) return { allowed: false, count: count2, limit };
    await env.RATE_LIMIT_KV.put(key, String(count2 + 1), { expirationTtl: 86400 });
    return { allowed: true, count: count2 + 1, limit };
  }
  const cache = caches.default;
  const cacheKey = new Request(`https://quota.card2game.internal/${encodeURIComponent(key)}`);
  const cached = await cache.match(cacheKey);
  const count = cached ? parseInt(await cached.text(), 10) || 0 : 0;
  if (count >= limit) return { allowed: false, count, limit };
  await cache.put(
    cacheKey,
    new Response(String(count + 1), { headers: { "Cache-Control": "max-age=86400" } })
  );
  return { allowed: true, count: count + 1, limit };
}
__name(checkAndIncrementQuota, "checkAndIncrementQuota");
__name2(checkAndIncrementQuota, "checkAndIncrementQuota");
var LEDGER_PREFIX = "ledger:v1:";
var GLOBAL_CAP_PREFIX = "global_cap:v1:";
var ATTR_PREFIX = "attr:v1:";
var DEFAULT_DEEPSEEK_BUDGET_CNY = 5;
var DEFAULT_PIXVERSE_BUDGET_USD = 5;
var DEFAULT_GLOBAL_DAILY_DEEPSEEK_CNY = 50;
var DEFAULT_GLOBAL_DAILY_PIXVERSE_USD = 25;
var RECENT_LIMIT = 25;
var MAX_ATTR_GAMES = 200;
var DS_CACHE_HIT_CNY_PER_M = 0.5;
var DS_CACHE_MISS_CNY_PER_M = 2;
var DS_OUTPUT_CNY_PER_M = 8;
var PIXVERSE_VIDEO_USD = 0.25;
var PIXVERSE_IMAGE_USD = 0.05;
var GLOBAL_CAP_MESSAGE = "\u4ECA\u65E5\u5168\u7AD9\u514D\u8D39\u4F53\u9A8C\u989D\u5EA6\u5DF2\u8FBE\u5B89\u5168\u4E0A\u9650\uFF0C\u8BF7\u660E\u5929\u518D\u8BD5\uFF0C\u6216\u586B\u5165\u81EA\u5DF1\u7684 API Key / \u4F7F\u7528\u672C\u5730 CLI\u3002";
function roundMoney(n, digits = 6) {
  const f = 10 ** digits;
  return Math.round((Number(n) || 0) * f) / f;
}
__name(roundMoney, "roundMoney");
__name2(roundMoney, "roundMoney");
function envNumber(env, name, fallback) {
  const v = Number(env?.[name]);
  return Number.isFinite(v) && v >= 0 && env?.[name] !== void 0 && env?.[name] !== "" ? v : fallback;
}
__name(envNumber, "envNumber");
__name2(envNumber, "envNumber");
function clientIp(request) {
  return request.headers.get("CF-Connecting-IP") || request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() || "unknown";
}
__name(clientIp, "clientIp");
__name2(clientIp, "clientIp");
function visitorKey(request) {
  const raw = (request.headers.get("X-Client-Id") || "").trim();
  if (/^[a-zA-Z0-9_-]{8,64}$/.test(raw)) return "c_" + raw;
  return "ip_" + clientIp(request).replace(/[^a-zA-Z0-9_.-]/g, "_").slice(0, 64);
}
__name(visitorKey, "visitorKey");
__name2(visitorKey, "visitorKey");
function sanitizeTag(raw, maxLen, fallback = "") {
  const cleaned = String(raw || "").trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, maxLen);
  return cleaned || fallback;
}
__name(sanitizeTag, "sanitizeTag");
__name2(sanitizeTag, "sanitizeTag");
function extractAttribution(request, payload) {
  const rawSource = payload?.source ?? payload?.channel ?? request.headers.get("X-C2G-Source") ?? "web";
  const rawGame = payload?.gameId ?? payload?.work ?? request.headers.get("X-C2G-Game-Id") ?? "";
  return {
    source: sanitizeTag(rawSource, 32, "web"),
    gameId: sanitizeTag(rawGame, 64, "")
  };
}
__name(extractAttribution, "extractAttribution");
__name2(extractAttribution, "extractAttribution");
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
    updatedAt: Date.now()
  };
}
__name(freshLedger, "freshLedger");
__name2(freshLedger, "freshLedger");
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
__name(loadLedger, "loadLedger");
__name2(loadLedger, "loadLedger");
async function saveLedger(env, key, ledger) {
  if (!env.GAMES_KV) return;
  ledger.updatedAt = Date.now();
  await env.GAMES_KV.put(LEDGER_PREFIX + key, JSON.stringify(ledger));
}
__name(saveLedger, "saveLedger");
__name2(saveLedger, "saveLedger");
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
      completionTokens: Number(ledger.completionTokens) || 0
    },
    pixverse: {
      budgetUsd: pxBudget,
      spentUsd: roundMoney(pxSpent),
      remainingUsd: roundMoney(Math.max(0, pxBudget - pxSpent)),
      calls: Number(ledger.pixverseCalls) || 0
    },
    recent: Array.isArray(ledger.recent) ? ledger.recent : []
  };
}
__name(publicLedger, "publicLedger");
__name2(publicLedger, "publicLedger");
function globalDay() {
  return (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
}
__name(globalDay, "globalDay");
__name2(globalDay, "globalDay");
async function loadGlobalCap(env) {
  const key = GLOBAL_CAP_PREFIX + globalDay();
  if (!env.GAMES_KV) return { key, cap: { deepseekCny: 0, pixverseUsd: 0 } };
  const raw = await env.GAMES_KV.get(key);
  let cap = { deepseekCny: 0, pixverseUsd: 0 };
  if (raw) {
    try {
      cap = { ...cap, ...JSON.parse(raw) };
    } catch {
    }
  }
  return { key, cap };
}
__name(loadGlobalCap, "loadGlobalCap");
__name2(loadGlobalCap, "loadGlobalCap");
async function addGlobalSpend(env, service, amount) {
  if (!env.GAMES_KV) return;
  const { key, cap } = await loadGlobalCap(env);
  if (service === "deepseek") cap.deepseekCny = roundMoney((Number(cap.deepseekCny) || 0) + amount);
  else cap.pixverseUsd = roundMoney((Number(cap.pixverseUsd) || 0) + amount);
  cap.updatedAt = Date.now();
  await env.GAMES_KV.put(key, JSON.stringify(cap), { expirationTtl: 3 * 86400 });
}
__name(addGlobalSpend, "addGlobalSpend");
__name2(addGlobalSpend, "addGlobalSpend");
async function globalCapReached(env, service) {
  const { cap } = await loadGlobalCap(env);
  if (service === "deepseek") {
    return (Number(cap.deepseekCny) || 0) >= envNumber(env, "GLOBAL_DAILY_DEEPSEEK_CNY", DEFAULT_GLOBAL_DAILY_DEEPSEEK_CNY);
  }
  return (Number(cap.pixverseUsd) || 0) >= envNumber(env, "GLOBAL_DAILY_PIXVERSE_USD", DEFAULT_GLOBAL_DAILY_PIXVERSE_USD);
}
__name(globalCapReached, "globalCapReached");
__name2(globalCapReached, "globalCapReached");
function freshAttrBucket() {
  return {
    updatedAt: Date.now(),
    totals: { deepseekCalls: 0, deepseekCny: 0, pixverseCalls: 0, pixverseUsd: 0 },
    bySource: {},
    byGame: {}
  };
}
__name(freshAttrBucket, "freshAttrBucket");
__name2(freshAttrBucket, "freshAttrBucket");
async function loadAttrBucket(env, key) {
  if (!env.GAMES_KV) return freshAttrBucket();
  const raw = await env.GAMES_KV.get(key);
  if (!raw) return freshAttrBucket();
  try {
    const parsed = JSON.parse(raw);
    return {
      ...freshAttrBucket(),
      ...parsed,
      totals: { ...freshAttrBucket().totals, ...parsed.totals || {} },
      bySource: parsed.bySource && typeof parsed.bySource === "object" ? parsed.bySource : {},
      byGame: parsed.byGame && typeof parsed.byGame === "object" ? parsed.byGame : {}
    };
  } catch {
    return freshAttrBucket();
  }
}
__name(loadAttrBucket, "loadAttrBucket");
__name2(loadAttrBucket, "loadAttrBucket");
function applyAttrDelta(bucket, { service, source, gameId, costCny = 0, costUsd = 0 }) {
  const src = source || "web";
  if (!bucket.bySource[src]) {
    bucket.bySource[src] = { deepseekCalls: 0, deepseekCny: 0, pixverseCalls: 0, pixverseUsd: 0 };
  }
  if (service === "deepseek") {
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
        lastSeenAt: Date.now()
      };
    }
    const g = bucket.byGame[gameId];
    g.source = src;
    g.lastSeenAt = Date.now();
    if (service === "deepseek") {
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
__name(applyAttrDelta, "applyAttrDelta");
__name2(applyAttrDelta, "applyAttrDelta");
async function recordAttribution(env, delta) {
  if (!env.GAMES_KV) return;
  const dayKey = ATTR_PREFIX + globalDay();
  const totalKey = ATTR_PREFIX + "total";
  const [dayBucket, totalBucket] = await Promise.all([
    loadAttrBucket(env, dayKey),
    loadAttrBucket(env, totalKey)
  ]);
  applyAttrDelta(dayBucket, delta);
  applyAttrDelta(totalBucket, delta);
  await Promise.all([
    env.GAMES_KV.put(dayKey, JSON.stringify(dayBucket), { expirationTtl: 90 * 86400 }),
    env.GAMES_KV.put(totalKey, JSON.stringify(totalBucket))
  ]);
}
__name(recordAttribution, "recordAttribution");
__name2(recordAttribution, "recordAttribution");
function globalCapResponse() {
  return jsonResponse({ error: "GLOBAL_DAILY_CAP_REACHED", message: GLOBAL_CAP_MESSAGE }, 503);
}
__name(globalCapResponse, "globalCapResponse");
__name2(globalCapResponse, "globalCapResponse");
function quotaExhaustedResponse(service, ledger) {
  return jsonResponse({ error: "FREE_QUOTA_EXHAUSTED", service, ledger: publicLedger(ledger) }, 402);
}
__name(quotaExhaustedResponse, "quotaExhaustedResponse");
__name2(quotaExhaustedResponse, "quotaExhaustedResponse");
function remainingHeaders(ledger) {
  const pub = publicLedger(ledger);
  return {
    "X-C2G-DeepSeek-Remaining": pub.deepseek.remainingCny.toFixed(4),
    "X-C2G-PixVerse-Remaining": pub.pixverse.remainingUsd.toFixed(4)
  };
}
__name(remainingHeaders, "remainingHeaders");
__name2(remainingHeaders, "remainingHeaders");
function computeDeepseekCost(usage, messages, maxTokens) {
  if (usage && typeof usage === "object" && (usage.prompt_tokens != null || usage.completion_tokens != null)) {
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
    const costCny2 = (hit * DS_CACHE_HIT_CNY_PER_M + miss * DS_CACHE_MISS_CNY_PER_M + completion * DS_OUTPUT_CNY_PER_M) / 1e6;
    return { costCny: roundMoney(costCny2, 8), promptTokens: prompt, completionTokens: completion, estimated: false };
  }
  const chars = JSON.stringify(messages || []).length;
  const promptTokens = Math.ceil(chars / 1.6);
  const completionTokens = Math.max(0, Number(maxTokens) || 900);
  const costCny = (promptTokens * DS_CACHE_MISS_CNY_PER_M + completionTokens * DS_OUTPUT_CNY_PER_M) / 1e6;
  return { costCny: roundMoney(costCny, 8), promptTokens, completionTokens, estimated: true };
}
__name(computeDeepseekCost, "computeDeepseekCost");
__name2(computeDeepseekCost, "computeDeepseekCost");
function pushRecent(ledger, entry) {
  const recent = Array.isArray(ledger.recent) ? ledger.recent : [];
  ledger.recent = [entry, ...recent].slice(0, RECENT_LIMIT);
}
__name(pushRecent, "pushRecent");
__name2(pushRecent, "pushRecent");
function pixverseStatusText(code) {
  const n = Number(code);
  if (n === 1) return "completed";
  if (n === 5) return "generating";
  if (n === 7) return "moderated";
  if (n === 8) return "failed";
  return "unknown";
}
__name(pixverseStatusText, "pixverseStatusText");
__name2(pixverseStatusText, "pixverseStatusText");
function decodeBase64Image(input) {
  const str = String(input || "").trim();
  const dataUrlMatch = str.match(/^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i);
  const mime = dataUrlMatch ? dataUrlMatch[1].toLowerCase() : "image/png";
  const b64 = dataUrlMatch ? dataUrlMatch[2] : str;
  const binary = atob(b64);
  if (binary.length > MAX_UPLOAD_IMAGE_BYTES) {
    throw new Error("Image exceeds 8 MB limit");
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const ext = mime.includes("jpeg") || mime.includes("jpg") ? "jpg" : mime.includes("webp") ? "webp" : "png";
  return { bytes, mime, ext };
}
__name(decodeBase64Image, "decodeBase64Image");
__name2(decodeBase64Image, "decodeBase64Image");
async function uploadImageToPixverse(env, { imageBase64, imageUrl }) {
  let bytes;
  let mime = "image/png";
  let ext = "png";
  if (imageBase64) {
    const decoded = decodeBase64Image(imageBase64);
    bytes = decoded.bytes;
    mime = decoded.mime;
    ext = decoded.ext;
  } else if (imageUrl) {
    const imgResp = await fetch(imageUrl);
    if (!imgResp.ok) throw new Error(`Failed to fetch image_url (${imgResp.status})`);
    const buf = await imgResp.arrayBuffer();
    if (buf.byteLength > MAX_UPLOAD_IMAGE_BYTES) throw new Error("image_url exceeds 8 MB limit");
    bytes = new Uint8Array(buf);
    mime = (imgResp.headers.get("content-type") || "image/png").split(";")[0].trim();
    ext = mime.includes("jpeg") || mime.includes("jpg") ? "jpg" : mime.includes("webp") ? "webp" : "png";
  } else {
    return null;
  }
  const form = new FormData();
  form.append("image", new Blob([bytes], { type: mime }), `frame.${ext}`);
  const up = await fetch("https://app-api.pixverse.ai/openapi/v2/image/upload", {
    method: "POST",
    headers: {
      "API-KEY": env.PIXVERSE_API_KEY,
      "Ai-trace-id": crypto.randomUUID()
    },
    body: form
  });
  const text = await up.text();
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`PixVerse image upload failed (${up.status})`);
  }
  const imgId = parsed?.Resp?.img_id;
  if (!up.ok || !imgId || parsed?.ErrCode != null && Number(parsed.ErrCode) !== 0) {
    throw new Error(parsed?.ErrMsg || `PixVerse image upload failed (${up.status})`);
  }
  return imgId;
}
__name(uploadImageToPixverse, "uploadImageToPixverse");
__name2(uploadImageToPixverse, "uploadImageToPixverse");
var MAX_ASSET_BYTES = 25 * 1024 * 1024;
var DAILY_ASSET_UPLOAD_COUNT = 300;
var DAILY_ASSET_UPLOAD_BYTES = 1024 * 1024 * 1024;
var ASSET_MIME_BY_EXT = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
  mp4: "video/mp4",
  webm: "video/webm",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  ogg: "audio/ogg",
  m4a: "audio/mp4",
  spz: "application/octet-stream",
  splat: "application/octet-stream",
  ply: "application/octet-stream",
  glb: "model/gltf-binary",
  gltf: "model/gltf+json",
  bin: "application/octet-stream",
  json: "application/json"
};
var ASSET_EXT_BY_MIME = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/wave": "wav",
  "audio/ogg": "ogg",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "model/gltf-binary": "glb",
  "model/gltf+json": "gltf",
  "application/json": "json"
};
var ASSET_KEY_RE = /^assets\/[a-z0-9_-]{1,48}\/[a-f0-9]{32}\.[a-z0-9]{2,5}$/;
function safeAssetSegment(value) {
  const s = String(value || "").toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
  return s || "";
}
__name(safeAssetSegment, "safeAssetSegment");
__name2(safeAssetSegment, "safeAssetSegment");
function extOfName(name) {
  const m = String(name || "").toLowerCase().match(/\.([a-z0-9]{2,5})(?:[?#].*)?$/);
  return m ? m[1] : "";
}
__name(extOfName, "extOfName");
__name2(extOfName, "extOfName");
function safeDecode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
__name(safeDecode, "safeDecode");
__name2(safeDecode, "safeDecode");
async function sha256Hex(buf) {
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
__name(sha256Hex, "sha256Hex");
__name2(sha256Hex, "sha256Hex");
async function checkAssetQuota(request, env, bytes) {
  if (!env.GAMES_KV) return { allowed: true };
  const day = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
  const key = `assetquota:${day}:${clientIp(request)}`;
  let cur = { count: 0, bytes: 0 };
  try {
    const raw = await env.GAMES_KV.get(key);
    if (raw) cur = { ...cur, ...JSON.parse(raw) };
  } catch {
  }
  if (cur.count + 1 > DAILY_ASSET_UPLOAD_COUNT || cur.bytes + bytes > DAILY_ASSET_UPLOAD_BYTES) {
    return { allowed: false, ...cur };
  }
  const next = { count: cur.count + 1, bytes: cur.bytes + bytes };
  await env.GAMES_KV.put(key, JSON.stringify(next), { expirationTtl: 172800 });
  return { allowed: true, ...next };
}
__name(checkAssetQuota, "checkAssetQuota");
__name2(checkAssetQuota, "checkAssetQuota");
async function handleAssetUpload(request, env, url) {
  if (!env.ASSETS_R2) return jsonResponse({ error: "ASSETS_R2 bucket not bound" }, 503);
  const declared = Number(request.headers.get("Content-Length") || 0);
  if (declared > MAX_ASSET_BYTES + 64 * 1024) {
    return jsonResponse({ error: "\u6587\u4EF6\u8D85\u8FC7 25 MB \u9650\u5236" }, 413);
  }
  const reqType = (request.headers.get("Content-Type") || "").toLowerCase();
  let buf;
  let filename = request.headers.get("X-Filename") || "";
  let fileType = "";
  let gameId = request.headers.get("X-Game-Id") || request.headers.get("X-C2G-Game-Id") || "";
  let clientId = request.headers.get("X-Client-Id") || "";
  try {
    if (reqType.includes("multipart/form-data")) {
      const form = await request.formData();
      const file = form.get("file");
      if (!file || typeof file === "string") return jsonResponse({ error: 'multipart field "file" is required' }, 400);
      buf = await file.arrayBuffer();
      filename = filename || file.name || "";
      fileType = file.type || "";
      gameId = gameId || String(form.get("gameId") || "");
      clientId = clientId || String(form.get("clientId") || "");
    } else {
      buf = await request.arrayBuffer();
      fileType = reqType.split(";")[0].trim();
    }
  } catch {
    return jsonResponse({ error: "Could not read upload body" }, 400);
  }
  filename = safeDecode(filename);
  const bytes = buf.byteLength;
  if (!bytes) return jsonResponse({ error: "Empty upload" }, 400);
  if (bytes > MAX_ASSET_BYTES) return jsonResponse({ error: "\u6587\u4EF6\u8D85\u8FC7 25 MB \u9650\u5236" }, 413);
  let ext = extOfName(filename);
  if (!ext && fileType) ext = ASSET_EXT_BY_MIME[fileType] || "";
  if (!ext || !ASSET_MIME_BY_EXT[ext]) {
    return jsonResponse(
      {
        error: "Unsupported asset type. Allowed: " + Object.keys(ASSET_MIME_BY_EXT).join(", "),
        hint: "Send X-Filename (or multipart file name) so the extension can be detected."
      },
      415
    );
  }
  const contentType = ASSET_MIME_BY_EXT[ext];
  const quota = await checkAssetQuota(request, env, bytes);
  if (!quota.allowed) {
    return jsonResponse({ error: "\u4ECA\u65E5\u7D20\u6750\u4E0A\u4F20\u6B21\u6570\u6216\u603B\u91CF\u5DF2\u8FBE\u4E0A\u9650\uFF0C\u8BF7\u660E\u5929\u518D\u8BD5\u3002" }, 429);
  }
  const owner = safeAssetSegment(gameId) || safeAssetSegment(clientId) || "shared";
  const hash = (await sha256Hex(buf)).slice(0, 32);
  const key = `assets/${owner}/${hash}.${ext}`;
  const metaKey = `assetmeta:${key}`;
  let deleteToken = "";
  const existing = await env.ASSETS_R2.head(key);
  if (env.GAMES_KV) {
    const metaRaw = await env.GAMES_KV.get(metaKey);
    if (metaRaw) {
      try {
        deleteToken = JSON.parse(metaRaw).deleteToken || "";
      } catch {
        deleteToken = "";
      }
    }
  }
  if (!deleteToken) deleteToken = randomCode(24);
  if (!existing) {
    await env.ASSETS_R2.put(key, buf, {
      httpMetadata: { contentType, cacheControl: "public, max-age=31536000, immutable" },
      customMetadata: { uploadedAt: String(Date.now()) }
    });
  }
  if (env.GAMES_KV) {
    await env.GAMES_KV.put(metaKey, JSON.stringify({ deleteToken, bytes, contentType, createdAt: Date.now() }));
  }
  return jsonResponse(
    {
      ok: true,
      key,
      url: `${url.origin}/api/assets/${key}`,
      bytes,
      contentType,
      deduplicated: Boolean(existing),
      deleteToken
    },
    existing ? 200 : 201
  );
}
__name(handleAssetUpload, "handleAssetUpload");
__name2(handleAssetUpload, "handleAssetUpload");
function parseByteRange(header, size) {
  const m = String(header || "").trim().match(/^bytes=(\d*)-(\d*)$/);
  if (!m || m[1] === "" && m[2] === "") return null;
  if (m[1] === "") {
    const suffix = parseInt(m[2], 10);
    if (!suffix) return "unsatisfiable";
    const length = Math.min(suffix, size);
    return { offset: size - length, length };
  }
  const start = parseInt(m[1], 10);
  if (start >= size) return "unsatisfiable";
  let end = m[2] === "" ? size - 1 : Math.min(parseInt(m[2], 10), size - 1);
  if (end < start) return "unsatisfiable";
  return { offset: start, length: end - start + 1 };
}
__name(parseByteRange, "parseByteRange");
__name2(parseByteRange, "parseByteRange");
async function handleAssetRead(request, env, key) {
  if (!env.ASSETS_R2) return jsonResponse({ error: "ASSETS_R2 bucket not bound" }, 503);
  if (!ASSET_KEY_RE.test(key)) return jsonResponse({ error: "Invalid asset key" }, 400);
  const isHead = request.method === "HEAD";
  const rangeHeader = request.headers.get("Range");
  const head = await env.ASSETS_R2.head(key);
  if (!head) return jsonResponse({ error: "Asset not found" }, 404);
  const headers = new Headers();
  head.writeHttpMetadata(headers);
  if (!headers.get("Content-Type")) headers.set("Content-Type", ASSET_MIME_BY_EXT[extOfName(key)] || "application/octet-stream");
  headers.set("Cache-Control", "public, max-age=31536000, immutable");
  headers.set("Access-Control-Allow-Origin", "*");
  headers.set("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
  headers.set("Access-Control-Allow-Headers", "Range, Content-Type");
  headers.set("Access-Control-Expose-Headers", "Content-Range, Accept-Ranges, Content-Length, ETag");
  headers.set("Accept-Ranges", "bytes");
  headers.set("ETag", head.httpEtag);
  headers.set("X-Content-Type-Options", "nosniff");
  let range = null;
  if (rangeHeader) {
    range = parseByteRange(rangeHeader, head.size);
    if (range === "unsatisfiable") {
      headers.set("Content-Range", `bytes */${head.size}`);
      return new Response(null, { status: 416, headers });
    }
  }
  if (isHead) {
    if (range) {
      headers.set("Content-Range", `bytes ${range.offset}-${range.offset + range.length - 1}/${head.size}`);
      headers.set("Content-Length", String(range.length));
      return new Response(null, { status: 206, headers });
    }
    headers.set("Content-Length", String(head.size));
    return new Response(null, { status: 200, headers });
  }
  const obj = range ? await env.ASSETS_R2.get(key, { range: { offset: range.offset, length: range.length } }) : await env.ASSETS_R2.get(key);
  if (!obj) return jsonResponse({ error: "Asset not found" }, 404);
  if (range) {
    headers.set("Content-Range", `bytes ${range.offset}-${range.offset + range.length - 1}/${head.size}`);
    headers.set("Content-Length", String(range.length));
    return new Response(obj.body, { status: 206, headers });
  }
  headers.set("Content-Length", String(head.size));
  return new Response(obj.body, { status: 200, headers });
}
__name(handleAssetRead, "handleAssetRead");
__name2(handleAssetRead, "handleAssetRead");
async function handleAssetDelete(request, env, key) {
  if (!env.ASSETS_R2) return jsonResponse({ error: "ASSETS_R2 bucket not bound" }, 503);
  if (!ASSET_KEY_RE.test(key)) return jsonResponse({ error: "Invalid asset key" }, 400);
  const token = request.headers.get("X-Asset-Token") || "";
  const metaKey = `assetmeta:${key}`;
  const metaRaw = env.GAMES_KV ? await env.GAMES_KV.get(metaKey) : null;
  let stored = "";
  try {
    stored = metaRaw ? JSON.parse(metaRaw).deleteToken || "" : "";
  } catch {
    stored = "";
  }
  if (!stored || !token || token !== stored) {
    return jsonResponse({ error: "Invalid or missing X-Asset-Token" }, 403);
  }
  await env.ASSETS_R2.delete(key);
  await env.GAMES_KV.delete(metaKey);
  return jsonResponse({ ok: true, key, deleted: true }, 200);
}
__name(handleAssetDelete, "handleAssetDelete");
__name2(handleAssetDelete, "handleAssetDelete");
async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders() });
  }
  if ((url.pathname === "/" || url.pathname === "/api/health") && request.method === "GET") {
    return jsonResponse(
      {
        ok: true,
        service: "card2game-sponsor-proxy",
        kv: Boolean(env.GAMES_KV),
        r2: Boolean(env.ASSETS_R2),
        deepseek: Boolean(env.DEEPSEEK_API_KEY),
        pixverse: Boolean(env.PIXVERSE_API_KEY)
      },
      200
    );
  }
  if (url.pathname === "/api/assets" && request.method === "POST") {
    return handleAssetUpload(request, env, url);
  }
  if (url.pathname === "/api/assets" && request.method !== "OPTIONS") {
    return jsonResponse({ error: "Use POST /api/assets to upload" }, 405);
  }
  const assetMatch = url.pathname.match(/^\/api\/assets\/(.+)$/);
  if (assetMatch) {
    const key = safeDecode(assetMatch[1]).replace(/^\/+/, "");
    if (request.method === "GET" || request.method === "HEAD") return handleAssetRead(request, env, key);
    if (request.method === "DELETE") return handleAssetDelete(request, env, key);
    return jsonResponse({ error: "Method not allowed" }, 405);
  }
  if (url.pathname === "/api/stats" && request.method === "GET") {
    const reqDay = (url.searchParams.get("day") || "").trim();
    const day = /^\d{4}-\d{2}-\d{2}$/.test(reqDay) ? reqDay : globalDay();
    const [dayStats, totalStats, capInfo] = await Promise.all([
      loadAttrBucket(env, ATTR_PREFIX + day),
      loadAttrBucket(env, ATTR_PREFIX + "total"),
      loadGlobalCap(env)
    ]);
    return jsonResponse(
      {
        day,
        today: dayStats,
        total: totalStats,
        globalDailyCap: {
          day: globalDay(),
          deepseekCny: capInfo.cap.deepseekCny || 0,
          deepseekLimitCny: envNumber(env, "GLOBAL_DAILY_DEEPSEEK_CNY", DEFAULT_GLOBAL_DAILY_DEEPSEEK_CNY),
          pixverseUsd: capInfo.cap.pixverseUsd || 0,
          pixverseLimitUsd: envNumber(env, "GLOBAL_DAILY_PIXVERSE_USD", DEFAULT_GLOBAL_DAILY_PIXVERSE_USD)
        }
      },
      200,
      { "Cache-Control": "no-store" }
    );
  }
  if (url.pathname === "/api/games" && request.method === "POST") {
    if (!env.GAMES_KV) {
      return jsonResponse({ error: "GAMES_KV namespace not bound on worker" }, 503);
    }
    const quota = await checkAndIncrementQuota(request, env, "publish", DAILY_PUBLISH_LIMIT);
    if (!quota.allowed) {
      return jsonResponse({ error: "\u4ECA\u65E5\u53D1\u5E03\u77ED\u94FE\u6B21\u6570\u5DF2\u8FBE\u4E0A\u9650\uFF0C\u8BF7\u660E\u5929\u518D\u8BD5\u3002" }, 429);
    }
    const text = await request.text();
    if (text.length > MAX_GAME_BYTES) {
      return jsonResponse({ error: "\u6E38\u620F\u5305\u8D85\u8FC7 1.5 MB \u9650\u5236\uFF0C\u8BF7\u538B\u7F29\u7ACB\u7ED8\u540E\u518D\u53D1\u5E03\u3002" }, 413);
    }
    let game;
    try {
      game = JSON.parse(text);
    } catch {
      return jsonResponse({ error: "Invalid JSON body" }, 400);
    }
    if (!game || typeof game !== "object" || !game.title) {
      return jsonResponse({ error: "Missing required game.title" }, 400);
    }
    const id = randomCode(8);
    const editToken = randomCode(24);
    const record = {
      id,
      editToken,
      updatedAt: Date.now(),
      game: { ...game, id }
    };
    await env.GAMES_KV.put(`game:${id}`, JSON.stringify(record));
    return jsonResponse({ id, editToken }, 201);
  }
  const gameMatch = url.pathname.match(/^\/api\/games\/([a-z0-9_-]{4,24})$/i);
  if (gameMatch) {
    if (!env.GAMES_KV) {
      return jsonResponse({ error: "GAMES_KV namespace not bound on worker" }, 503);
    }
    const id = gameMatch[1];
    const raw = await env.GAMES_KV.get(`game:${id}`);
    if (!raw) {
      return jsonResponse({ error: "Game not found" }, 404);
    }
    const record = JSON.parse(raw);
    if (request.method === "GET") {
      return jsonResponse({ id: record.id, updatedAt: record.updatedAt, game: record.game }, 200);
    }
    if (request.method === "PUT") {
      const token = request.headers.get("X-Edit-Token") || "";
      if (!token || token !== record.editToken) {
        return jsonResponse({ error: "Invalid or missing X-Edit-Token" }, 403);
      }
      const text = await request.text();
      if (text.length > MAX_GAME_BYTES) {
        return jsonResponse({ error: "\u6E38\u620F\u5305\u8D85\u8FC7 1.5 MB \u9650\u5236" }, 413);
      }
      let nextGame;
      try {
        nextGame = JSON.parse(text);
      } catch {
        return jsonResponse({ error: "Invalid JSON body" }, 400);
      }
      const updated = {
        ...record,
        updatedAt: Date.now(),
        game: { ...nextGame, id }
      };
      await env.GAMES_KV.put(`game:${id}`, JSON.stringify(updated));
      return jsonResponse({ id, updatedAt: updated.updatedAt, ok: true }, 200);
    }
    if (request.method === "DELETE") {
      const token = request.headers.get("X-Edit-Token") || "";
      if (!token || token !== record.editToken) {
        return jsonResponse({ error: "Invalid or missing X-Edit-Token" }, 403);
      }
      await env.GAMES_KV.delete(`game:${id}`);
      return jsonResponse({ id, deleted: true }, 200);
    }
    return jsonResponse({ error: "Method not allowed" }, 405);
  }
  const pvStatusMatch = url.pathname.match(/^\/api\/pixverse\/(?:status|result)\/([a-zA-Z0-9_-]{4,64})$/);
  if (pvStatusMatch && request.method === "GET") {
    if (!env.PIXVERSE_API_KEY) {
      return jsonResponse({ error: "PIXVERSE_API_KEY not configured on worker" }, 503);
    }
    const videoId = pvStatusMatch[1];
    const upstream = await fetch(`https://app-api.pixverse.ai/openapi/v2/video/result/${encodeURIComponent(videoId)}`, {
      method: "GET",
      headers: {
        "API-KEY": env.PIXVERSE_API_KEY,
        "Ai-trace-id": crypto.randomUUID()
      }
    });
    const text = await upstream.text();
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      return new Response(text, {
        status: upstream.status,
        headers: { "Content-Type": "application/json; charset=utf-8", ...corsHeaders() }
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
        video_url: resp.url || ""
      },
      upstream.status,
      { "Cache-Control": "no-store" }
    );
  }
  if (url.pathname === "/api/usage" && request.method === "GET") {
    const ledger = await loadLedger(env, visitorKey(request));
    return new Response(JSON.stringify(publicLedger(ledger)), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        ...remainingHeaders(ledger),
        ...corsHeaders()
      }
    });
  }
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }
  if (url.pathname === "/api/chat") {
    if (!env.DEEPSEEK_API_KEY) {
      return jsonResponse({ error: "DEEPSEEK_API_KEY not configured on worker" }, 503);
    }
    const vKey = visitorKey(request);
    const ledger = await loadLedger(env, vKey);
    if (publicLedger(ledger).deepseek.remainingCny <= 0) {
      return quotaExhaustedResponse("deepseek", ledger);
    }
    if (await globalCapReached(env, "deepseek")) {
      return globalCapResponse();
    }
    let payload;
    try {
      payload = await request.json();
    } catch {
      return jsonResponse({ error: "Invalid JSON body" }, 400);
    }
    const attr = extractAttribution(request, payload);
    const model = ALLOWED_MODELS.has(payload.model) ? payload.model : "deepseek-chat";
    const maxTokens = Math.min(Math.max(128, Number(payload.max_tokens) || 900), 1200);
    const messages = Array.isArray(payload.messages) ? payload.messages.slice(-16) : [];
    if (messages.length === 0) {
      return jsonResponse({ error: "messages is required" }, 400);
    }
    const upstream = await fetch("https://api.deepseek.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.DEEPSEEK_API_KEY}`
      },
      body: JSON.stringify({
        model,
        messages,
        max_tokens: maxTokens,
        temperature: typeof payload.temperature === "number" ? payload.temperature : 0.8
      })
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
        service: "deepseek",
        model,
        source: attr.source,
        ...attr.gameId ? { gameId: attr.gameId } : {},
        promptTokens: cost.promptTokens,
        completionTokens: cost.completionTokens,
        costCny: cost.costCny,
        ...cost.estimated ? { estimated: true } : {}
      });
      await saveLedger(env, vKey, billed);
      await addGlobalSpend(env, "deepseek", cost.costCny);
      await recordAttribution(env, {
        service: "deepseek",
        source: attr.source,
        gameId: attr.gameId,
        costCny: cost.costCny
      });
    }
    return new Response(bodyText, {
      status: upstream.status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        ...remainingHeaders(billed),
        ...corsHeaders()
      }
    });
  }
  if (url.pathname === "/api/pixverse") {
    if (!env.PIXVERSE_API_KEY) {
      return jsonResponse({ error: "PIXVERSE_API_KEY not configured on worker" }, 503);
    }
    const vKey = visitorKey(request);
    const ledger = await loadLedger(env, vKey);
    if (publicLedger(ledger).pixverse.remainingUsd <= 0) {
      return quotaExhaustedResponse("pixverse", ledger);
    }
    if (await globalCapReached(env, "pixverse")) {
      return globalCapResponse();
    }
    let payload;
    try {
      payload = await request.json();
    } catch {
      return jsonResponse({ error: "Invalid JSON body" }, 400);
    }
    const attr = extractAttribution(request, payload);
    const prompt = String(payload.prompt || "").trim().slice(0, 800);
    if (!prompt) {
      return jsonResponse({ error: "prompt is required" }, 400);
    }
    const model = ALLOWED_PIXVERSE_MODELS.has(payload.model) ? payload.model : "v4.5";
    const quality = ALLOWED_PIXVERSE_QUALITIES.has(payload.quality) ? payload.quality : "540p";
    const duration = Number(payload.duration) === 8 ? 8 : 5;
    const aspectRatio = ALLOWED_ASPECT_RATIOS.has(payload.aspect_ratio) ? payload.aspect_ratio : "16:9";
    let imgId = payload.img_id || null;
    if (!imgId && (payload.image_base64 || payload.image_url)) {
      try {
        imgId = await uploadImageToPixverse(env, {
          imageBase64: payload.image_base64,
          imageUrl: payload.image_url
        });
      } catch (err) {
        return jsonResponse({ error: err.message || "Image upload failed" }, 400);
      }
    }
    const isI2V = Boolean(imgId);
    const endpoint = isI2V ? "https://app-api.pixverse.ai/openapi/v2/video/img/generate" : env.PIXVERSE_ENDPOINT || "https://app-api.pixverse.ai/openapi/v2/video/text/generate";
    const upstreamBody = isI2V ? {
      img_id: Number(imgId) || imgId,
      prompt,
      duration,
      model,
      quality,
      motion_mode: payload.motion_mode === "fast" ? "fast" : "normal"
    } : {
      prompt,
      aspect_ratio: aspectRatio,
      duration,
      model,
      quality
    };
    const upstream = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "API-KEY": env.PIXVERSE_API_KEY,
        "Ai-trace-id": crypto.randomUUID()
      },
      body: JSON.stringify(upstreamBody)
    });
    const bodyText = await upstream.text();
    let billed = ledger;
    let submitted = upstream.ok;
    let parsedResp = null;
    if (submitted) {
      try {
        parsedResp = JSON.parse(bodyText);
        if (parsedResp && typeof parsedResp === "object" && parsedResp.ErrCode != null && Number(parsedResp.ErrCode) !== 0) {
          submitted = false;
        }
      } catch {
      }
    }
    if (submitted) {
      const kindRaw = String(payload.kind || payload.type || payload.mode || "").toLowerCase();
      const isImage = kindRaw === "image" || kindRaw === "img" || kindRaw === "picture";
      const unitCost = isImage ? PIXVERSE_IMAGE_USD : PIXVERSE_VIDEO_USD;
      billed = await loadLedger(env, vKey);
      billed.pixverseSpentUsd = roundMoney((Number(billed.pixverseSpentUsd) || 0) + unitCost);
      billed.pixverseCalls = (Number(billed.pixverseCalls) || 0) + 1;
      pushRecent(billed, {
        ts: Date.now(),
        service: "pixverse",
        kind: isImage ? "image" : isI2V ? "i2v" : "t2v",
        source: attr.source,
        ...attr.gameId ? { gameId: attr.gameId } : {},
        costUsd: unitCost
      });
      await saveLedger(env, vKey, billed);
      await addGlobalSpend(env, "pixverse", unitCost);
      await recordAttribution(env, {
        service: "pixverse",
        source: attr.source,
        gameId: attr.gameId,
        costUsd: unitCost
      });
    }
    return new Response(bodyText, {
      status: upstream.status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        ...remainingHeaders(billed),
        ...corsHeaders()
      }
    });
  }
  return jsonResponse({ error: "Not found" }, 404);
}
__name(onRequest, "onRequest");
__name2(onRequest, "onRequest");
var routes = [
  {
    routePath: "/api/:path*",
    mountPath: "/api",
    method: "",
    middlewares: [],
    modules: [onRequest]
  }
];
function lexer(str) {
  var tokens = [];
  var i = 0;
  while (i < str.length) {
    var char = str[i];
    if (char === "*" || char === "+" || char === "?") {
      tokens.push({ type: "MODIFIER", index: i, value: str[i++] });
      continue;
    }
    if (char === "\\") {
      tokens.push({ type: "ESCAPED_CHAR", index: i++, value: str[i++] });
      continue;
    }
    if (char === "{") {
      tokens.push({ type: "OPEN", index: i, value: str[i++] });
      continue;
    }
    if (char === "}") {
      tokens.push({ type: "CLOSE", index: i, value: str[i++] });
      continue;
    }
    if (char === ":") {
      var name = "";
      var j = i + 1;
      while (j < str.length) {
        var code = str.charCodeAt(j);
        if (
          // `0-9`
          code >= 48 && code <= 57 || // `A-Z`
          code >= 65 && code <= 90 || // `a-z`
          code >= 97 && code <= 122 || // `_`
          code === 95
        ) {
          name += str[j++];
          continue;
        }
        break;
      }
      if (!name)
        throw new TypeError("Missing parameter name at ".concat(i));
      tokens.push({ type: "NAME", index: i, value: name });
      i = j;
      continue;
    }
    if (char === "(") {
      var count = 1;
      var pattern = "";
      var j = i + 1;
      if (str[j] === "?") {
        throw new TypeError('Pattern cannot start with "?" at '.concat(j));
      }
      while (j < str.length) {
        if (str[j] === "\\") {
          pattern += str[j++] + str[j++];
          continue;
        }
        if (str[j] === ")") {
          count--;
          if (count === 0) {
            j++;
            break;
          }
        } else if (str[j] === "(") {
          count++;
          if (str[j + 1] !== "?") {
            throw new TypeError("Capturing groups are not allowed at ".concat(j));
          }
        }
        pattern += str[j++];
      }
      if (count)
        throw new TypeError("Unbalanced pattern at ".concat(i));
      if (!pattern)
        throw new TypeError("Missing pattern at ".concat(i));
      tokens.push({ type: "PATTERN", index: i, value: pattern });
      i = j;
      continue;
    }
    tokens.push({ type: "CHAR", index: i, value: str[i++] });
  }
  tokens.push({ type: "END", index: i, value: "" });
  return tokens;
}
__name(lexer, "lexer");
__name2(lexer, "lexer");
function parse(str, options) {
  if (options === void 0) {
    options = {};
  }
  var tokens = lexer(str);
  var _a = options.prefixes, prefixes = _a === void 0 ? "./" : _a, _b = options.delimiter, delimiter = _b === void 0 ? "/#?" : _b;
  var result = [];
  var key = 0;
  var i = 0;
  var path = "";
  var tryConsume = /* @__PURE__ */ __name2(function(type) {
    if (i < tokens.length && tokens[i].type === type)
      return tokens[i++].value;
  }, "tryConsume");
  var mustConsume = /* @__PURE__ */ __name2(function(type) {
    var value2 = tryConsume(type);
    if (value2 !== void 0)
      return value2;
    var _a2 = tokens[i], nextType = _a2.type, index = _a2.index;
    throw new TypeError("Unexpected ".concat(nextType, " at ").concat(index, ", expected ").concat(type));
  }, "mustConsume");
  var consumeText = /* @__PURE__ */ __name2(function() {
    var result2 = "";
    var value2;
    while (value2 = tryConsume("CHAR") || tryConsume("ESCAPED_CHAR")) {
      result2 += value2;
    }
    return result2;
  }, "consumeText");
  var isSafe = /* @__PURE__ */ __name2(function(value2) {
    for (var _i = 0, delimiter_1 = delimiter; _i < delimiter_1.length; _i++) {
      var char2 = delimiter_1[_i];
      if (value2.indexOf(char2) > -1)
        return true;
    }
    return false;
  }, "isSafe");
  var safePattern = /* @__PURE__ */ __name2(function(prefix2) {
    var prev = result[result.length - 1];
    var prevText = prefix2 || (prev && typeof prev === "string" ? prev : "");
    if (prev && !prevText) {
      throw new TypeError('Must have text between two parameters, missing text after "'.concat(prev.name, '"'));
    }
    if (!prevText || isSafe(prevText))
      return "[^".concat(escapeString(delimiter), "]+?");
    return "(?:(?!".concat(escapeString(prevText), ")[^").concat(escapeString(delimiter), "])+?");
  }, "safePattern");
  while (i < tokens.length) {
    var char = tryConsume("CHAR");
    var name = tryConsume("NAME");
    var pattern = tryConsume("PATTERN");
    if (name || pattern) {
      var prefix = char || "";
      if (prefixes.indexOf(prefix) === -1) {
        path += prefix;
        prefix = "";
      }
      if (path) {
        result.push(path);
        path = "";
      }
      result.push({
        name: name || key++,
        prefix,
        suffix: "",
        pattern: pattern || safePattern(prefix),
        modifier: tryConsume("MODIFIER") || ""
      });
      continue;
    }
    var value = char || tryConsume("ESCAPED_CHAR");
    if (value) {
      path += value;
      continue;
    }
    if (path) {
      result.push(path);
      path = "";
    }
    var open = tryConsume("OPEN");
    if (open) {
      var prefix = consumeText();
      var name_1 = tryConsume("NAME") || "";
      var pattern_1 = tryConsume("PATTERN") || "";
      var suffix = consumeText();
      mustConsume("CLOSE");
      result.push({
        name: name_1 || (pattern_1 ? key++ : ""),
        pattern: name_1 && !pattern_1 ? safePattern(prefix) : pattern_1,
        prefix,
        suffix,
        modifier: tryConsume("MODIFIER") || ""
      });
      continue;
    }
    mustConsume("END");
  }
  return result;
}
__name(parse, "parse");
__name2(parse, "parse");
function match(str, options) {
  var keys = [];
  var re = pathToRegexp(str, keys, options);
  return regexpToFunction(re, keys, options);
}
__name(match, "match");
__name2(match, "match");
function regexpToFunction(re, keys, options) {
  if (options === void 0) {
    options = {};
  }
  var _a = options.decode, decode = _a === void 0 ? function(x) {
    return x;
  } : _a;
  return function(pathname) {
    var m = re.exec(pathname);
    if (!m)
      return false;
    var path = m[0], index = m.index;
    var params = /* @__PURE__ */ Object.create(null);
    var _loop_1 = /* @__PURE__ */ __name2(function(i2) {
      if (m[i2] === void 0)
        return "continue";
      var key = keys[i2 - 1];
      if (key.modifier === "*" || key.modifier === "+") {
        params[key.name] = m[i2].split(key.prefix + key.suffix).map(function(value) {
          return decode(value, key);
        });
      } else {
        params[key.name] = decode(m[i2], key);
      }
    }, "_loop_1");
    for (var i = 1; i < m.length; i++) {
      _loop_1(i);
    }
    return { path, index, params };
  };
}
__name(regexpToFunction, "regexpToFunction");
__name2(regexpToFunction, "regexpToFunction");
function escapeString(str) {
  return str.replace(/([.+*?=^!:${}()[\]|/\\])/g, "\\$1");
}
__name(escapeString, "escapeString");
__name2(escapeString, "escapeString");
function flags(options) {
  return options && options.sensitive ? "" : "i";
}
__name(flags, "flags");
__name2(flags, "flags");
function regexpToRegexp(path, keys) {
  if (!keys)
    return path;
  var groupsRegex = /\((?:\?<(.*?)>)?(?!\?)/g;
  var index = 0;
  var execResult = groupsRegex.exec(path.source);
  while (execResult) {
    keys.push({
      // Use parenthesized substring match if available, index otherwise
      name: execResult[1] || index++,
      prefix: "",
      suffix: "",
      modifier: "",
      pattern: ""
    });
    execResult = groupsRegex.exec(path.source);
  }
  return path;
}
__name(regexpToRegexp, "regexpToRegexp");
__name2(regexpToRegexp, "regexpToRegexp");
function arrayToRegexp(paths, keys, options) {
  var parts = paths.map(function(path) {
    return pathToRegexp(path, keys, options).source;
  });
  return new RegExp("(?:".concat(parts.join("|"), ")"), flags(options));
}
__name(arrayToRegexp, "arrayToRegexp");
__name2(arrayToRegexp, "arrayToRegexp");
function stringToRegexp(path, keys, options) {
  return tokensToRegexp(parse(path, options), keys, options);
}
__name(stringToRegexp, "stringToRegexp");
__name2(stringToRegexp, "stringToRegexp");
function tokensToRegexp(tokens, keys, options) {
  if (options === void 0) {
    options = {};
  }
  var _a = options.strict, strict = _a === void 0 ? false : _a, _b = options.start, start = _b === void 0 ? true : _b, _c = options.end, end = _c === void 0 ? true : _c, _d = options.encode, encode = _d === void 0 ? function(x) {
    return x;
  } : _d, _e = options.delimiter, delimiter = _e === void 0 ? "/#?" : _e, _f = options.endsWith, endsWith = _f === void 0 ? "" : _f;
  var endsWithRe = "[".concat(escapeString(endsWith), "]|$");
  var delimiterRe = "[".concat(escapeString(delimiter), "]");
  var route = start ? "^" : "";
  for (var _i = 0, tokens_1 = tokens; _i < tokens_1.length; _i++) {
    var token = tokens_1[_i];
    if (typeof token === "string") {
      route += escapeString(encode(token));
    } else {
      var prefix = escapeString(encode(token.prefix));
      var suffix = escapeString(encode(token.suffix));
      if (token.pattern) {
        if (keys)
          keys.push(token);
        if (prefix || suffix) {
          if (token.modifier === "+" || token.modifier === "*") {
            var mod = token.modifier === "*" ? "?" : "";
            route += "(?:".concat(prefix, "((?:").concat(token.pattern, ")(?:").concat(suffix).concat(prefix, "(?:").concat(token.pattern, "))*)").concat(suffix, ")").concat(mod);
          } else {
            route += "(?:".concat(prefix, "(").concat(token.pattern, ")").concat(suffix, ")").concat(token.modifier);
          }
        } else {
          if (token.modifier === "+" || token.modifier === "*") {
            throw new TypeError('Can not repeat "'.concat(token.name, '" without a prefix and suffix'));
          }
          route += "(".concat(token.pattern, ")").concat(token.modifier);
        }
      } else {
        route += "(?:".concat(prefix).concat(suffix, ")").concat(token.modifier);
      }
    }
  }
  if (end) {
    if (!strict)
      route += "".concat(delimiterRe, "?");
    route += !options.endsWith ? "$" : "(?=".concat(endsWithRe, ")");
  } else {
    var endToken = tokens[tokens.length - 1];
    var isEndDelimited = typeof endToken === "string" ? delimiterRe.indexOf(endToken[endToken.length - 1]) > -1 : endToken === void 0;
    if (!strict) {
      route += "(?:".concat(delimiterRe, "(?=").concat(endsWithRe, "))?");
    }
    if (!isEndDelimited) {
      route += "(?=".concat(delimiterRe, "|").concat(endsWithRe, ")");
    }
  }
  return new RegExp(route, flags(options));
}
__name(tokensToRegexp, "tokensToRegexp");
__name2(tokensToRegexp, "tokensToRegexp");
function pathToRegexp(path, keys, options) {
  if (path instanceof RegExp)
    return regexpToRegexp(path, keys);
  if (Array.isArray(path))
    return arrayToRegexp(path, keys, options);
  return stringToRegexp(path, keys, options);
}
__name(pathToRegexp, "pathToRegexp");
__name2(pathToRegexp, "pathToRegexp");
var escapeRegex = /[.+?^${}()|[\]\\]/g;
function getOriginalPathPrefix(requestPath, normalizedPrefix) {
  let end = 0;
  for (let index = 0; index < normalizedPrefix.length; index++) {
    end++;
    if (normalizedPrefix[index] === "/") {
      while (requestPath[end] === "/") {
        end++;
      }
    }
  }
  return requestPath.slice(0, end);
}
__name(getOriginalPathPrefix, "getOriginalPathPrefix");
__name2(getOriginalPathPrefix, "getOriginalPathPrefix");
function* executeRequest(request) {
  const requestPath = new URL(request.url).pathname;
  const normalizedRequestPath = requestPath.replace(/\/+/g, "/");
  for (const route of [...routes].reverse()) {
    if (route.method && route.method !== request.method) {
      continue;
    }
    const routeMatcher = match(route.routePath.replace(escapeRegex, "\\$&"), {
      end: false
    });
    const mountMatcher = match(route.mountPath.replace(escapeRegex, "\\$&"), {
      end: false
    });
    const matchResult = routeMatcher(requestPath) || routeMatcher(normalizedRequestPath);
    const originalMountMatch = mountMatcher(requestPath);
    const mountMatchResult = originalMountMatch || mountMatcher(normalizedRequestPath);
    if (matchResult && mountMatchResult) {
      const path = originalMountMatch ? originalMountMatch.path : getOriginalPathPrefix(requestPath, mountMatchResult.path);
      for (const handler of route.middlewares.flat()) {
        yield {
          handler,
          params: matchResult.params,
          path
        };
      }
    }
  }
  for (const route of routes) {
    if (route.method && route.method !== request.method) {
      continue;
    }
    const routeMatcher = match(route.routePath.replace(escapeRegex, "\\$&"), {
      end: true
    });
    const mountMatcher = match(route.mountPath.replace(escapeRegex, "\\$&"), {
      end: false
    });
    const matchResult = routeMatcher(requestPath);
    const mountMatchResult = mountMatcher(requestPath);
    if (matchResult && mountMatchResult && route.modules.length) {
      for (const handler of route.modules.flat()) {
        yield {
          handler,
          params: matchResult.params,
          path: matchResult.path
        };
      }
      break;
    }
  }
}
__name(executeRequest, "executeRequest");
__name2(executeRequest, "executeRequest");
var pages_template_worker_default = {
  async fetch(originalRequest, env, workerContext) {
    let request = originalRequest;
    const handlerIterator = executeRequest(request);
    let data = {};
    let isFailOpen = false;
    const next = /* @__PURE__ */ __name2(async (input, init) => {
      if (input !== void 0) {
        let url = input;
        if (typeof input === "string") {
          url = new URL(input, request.url).toString();
        }
        request = new Request(url, init);
      }
      const result = handlerIterator.next();
      if (result.done === false) {
        const { handler, params, path } = result.value;
        const context = {
          request: new Request(request.clone()),
          functionPath: path,
          next,
          params,
          get data() {
            return data;
          },
          set data(value) {
            if (typeof value !== "object" || value === null) {
              throw new Error("context.data must be an object");
            }
            data = value;
          },
          env,
          waitUntil: workerContext.waitUntil.bind(workerContext),
          passThroughOnException: /* @__PURE__ */ __name2(() => {
            isFailOpen = true;
          }, "passThroughOnException")
        };
        const response = await handler(context);
        if (!(response instanceof Response)) {
          throw new Error("Your Pages function should return a Response");
        }
        return cloneResponse(response);
      } else if ("ASSETS") {
        const response = await env["ASSETS"].fetch(request);
        return cloneResponse(response);
      } else {
        const response = await fetch(request);
        return cloneResponse(response);
      }
    }, "next");
    try {
      return await next();
    } catch (error) {
      if (isFailOpen) {
        const response = await env["ASSETS"].fetch(request);
        return cloneResponse(response);
      }
      throw error;
    }
  }
};
var cloneResponse = /* @__PURE__ */ __name2((response) => (
  // https://fetch.spec.whatwg.org/#null-body-status
  new Response(
    [101, 204, 205, 304].includes(response.status) ? null : response.body,
    response
  )
), "cloneResponse");
var drainBody = /* @__PURE__ */ __name2(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } finally {
    try {
      if (request.body !== null && !request.bodyUsed) {
        const reader = request.body.getReader();
        while (!(await reader.read()).done) {
        }
      }
    } catch (e) {
      console.error("Failed to drain the unused request body.", e);
    }
  }
}, "drainBody");
var middleware_ensure_req_body_drained_default = drainBody;
function reduceError(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError(e.cause)
  };
}
__name(reduceError, "reduceError");
__name2(reduceError, "reduceError");
var jsonError = /* @__PURE__ */ __name2(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } catch (e) {
    const error = reduceError(e);
    const body = JSON.stringify(error);
    const headers = {
      "Content-Type": "application/json",
      "MF-Experimental-Error-Stack": "true"
    };
    const encoded = encodeURIComponent(body);
    if (encoded.length <= 8192) {
      headers["MF-Experimental-Error-Stack-Payload"] = encoded;
    }
    return new Response(body, { status: 500, headers });
  }
}, "jsonError");
var middleware_miniflare3_json_error_default = jsonError;
var __INTERNAL_WRANGLER_MIDDLEWARE__ = [
  middleware_ensure_req_body_drained_default,
  middleware_miniflare3_json_error_default
];
var middleware_insertion_facade_default = pages_template_worker_default;
var __facade_middleware__ = [];
function __facade_register__(...args) {
  __facade_middleware__.push(...args.flat());
}
__name(__facade_register__, "__facade_register__");
__name2(__facade_register__, "__facade_register__");
function __facade_invokeChain__(request, env, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env, ctx, middlewareCtx);
}
__name(__facade_invokeChain__, "__facade_invokeChain__");
__name2(__facade_invokeChain__, "__facade_invokeChain__");
function __facade_invoke__(request, env, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__(request, env, ctx, dispatch, [
    ...__facade_middleware__,
    finalMiddleware
  ]);
}
__name(__facade_invoke__, "__facade_invoke__");
__name2(__facade_invoke__, "__facade_invoke__");
var __Facade_ScheduledController__ = class ___Facade_ScheduledController__ {
  static {
    __name(this, "___Facade_ScheduledController__");
  }
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  scheduledTime;
  cron;
  static {
    __name2(this, "__Facade_ScheduledController__");
  }
  #noRetry;
  noRetry() {
    if (!(this instanceof ___Facade_ScheduledController__)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
};
function wrapExportedHandler(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  const fetchDispatcher = /* @__PURE__ */ __name2(function(request, env, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env, ctx) {
      const dispatcher = /* @__PURE__ */ __name2(function(type, init) {
        if (type === "scheduled" && worker.scheduled !== void 0) {
          const controller = new __Facade_ScheduledController__(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__(request, env, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler, "wrapExportedHandler");
__name2(wrapExportedHandler, "wrapExportedHandler");
function wrapWorkerEntrypoint(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  return class extends klass {
    #fetchDispatcher = /* @__PURE__ */ __name2((request, env, ctx) => {
      this.env = env;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    }, "#fetchDispatcher");
    #dispatcher = /* @__PURE__ */ __name2((type, init) => {
      if (type === "scheduled" && super.scheduled !== void 0) {
        const controller = new __Facade_ScheduledController__(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    }, "#dispatcher");
    fetch(request) {
      return __facade_invoke__(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
__name2(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY;
if (typeof middleware_insertion_facade_default === "object") {
  WRAPPED_ENTRY = wrapExportedHandler(middleware_insertion_facade_default);
} else if (typeof middleware_insertion_facade_default === "function") {
  WRAPPED_ENTRY = wrapWorkerEntrypoint(middleware_insertion_facade_default);
}
var middleware_loader_entry_default = WRAPPED_ENTRY;

// ../../home/box/.npm/_npx/32026684e21afda6/node_modules/wrangler/templates/middleware/middleware-ensure-req-body-drained.ts
var drainBody2 = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } finally {
    try {
      if (request.body !== null && !request.bodyUsed) {
        const reader = request.body.getReader();
        while (!(await reader.read()).done) {
        }
      }
    } catch (e) {
      console.error("Failed to drain the unused request body.", e);
    }
  }
}, "drainBody");
var middleware_ensure_req_body_drained_default2 = drainBody2;

// ../../home/box/.npm/_npx/32026684e21afda6/node_modules/wrangler/templates/middleware/middleware-miniflare3-json-error.ts
function reduceError2(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError2(e.cause)
  };
}
__name(reduceError2, "reduceError");
var jsonError2 = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } catch (e) {
    const error = reduceError2(e);
    const body = JSON.stringify(error);
    const headers = {
      "Content-Type": "application/json",
      "MF-Experimental-Error-Stack": "true"
    };
    const encoded = encodeURIComponent(body);
    if (encoded.length <= 8192) {
      headers["MF-Experimental-Error-Stack-Payload"] = encoded;
    }
    return new Response(body, { status: 500, headers });
  }
}, "jsonError");
var middleware_miniflare3_json_error_default2 = jsonError2;

// .wrangler/tmp/bundle-Hy0DBR/middleware-insertion-facade.js
var __INTERNAL_WRANGLER_MIDDLEWARE__2 = [
  middleware_ensure_req_body_drained_default2,
  middleware_miniflare3_json_error_default2
];
var middleware_insertion_facade_default2 = middleware_loader_entry_default;

// ../../home/box/.npm/_npx/32026684e21afda6/node_modules/wrangler/templates/middleware/common.ts
var __facade_middleware__2 = [];
function __facade_register__2(...args) {
  __facade_middleware__2.push(...args.flat());
}
__name(__facade_register__2, "__facade_register__");
function __facade_invokeChain__2(request, env, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__2(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env, ctx, middlewareCtx);
}
__name(__facade_invokeChain__2, "__facade_invokeChain__");
function __facade_invoke__2(request, env, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__2(request, env, ctx, dispatch, [
    ...__facade_middleware__2,
    finalMiddleware
  ]);
}
__name(__facade_invoke__2, "__facade_invoke__");

// .wrangler/tmp/bundle-Hy0DBR/middleware-loader.entry.ts
var __Facade_ScheduledController__2 = class ___Facade_ScheduledController__2 {
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  scheduledTime;
  cron;
  static {
    __name(this, "__Facade_ScheduledController__");
  }
  #noRetry;
  noRetry() {
    if (!(this instanceof ___Facade_ScheduledController__2)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
};
function wrapExportedHandler2(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__2 === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__2.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__2) {
    __facade_register__2(middleware);
  }
  const fetchDispatcher = /* @__PURE__ */ __name(function(request, env, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env, ctx) {
      const dispatcher = /* @__PURE__ */ __name(function(type, init) {
        if (type === "scheduled" && worker.scheduled !== void 0) {
          const controller = new __Facade_ScheduledController__2(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__2(request, env, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler2, "wrapExportedHandler");
function wrapWorkerEntrypoint2(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__2 === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__2.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__2) {
    __facade_register__2(middleware);
  }
  return class extends klass {
    #fetchDispatcher = /* @__PURE__ */ __name((request, env, ctx) => {
      this.env = env;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    }, "#fetchDispatcher");
    #dispatcher = /* @__PURE__ */ __name((type, init) => {
      if (type === "scheduled" && super.scheduled !== void 0) {
        const controller = new __Facade_ScheduledController__2(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    }, "#dispatcher");
    fetch(request) {
      return __facade_invoke__2(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint2, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY2;
if (typeof middleware_insertion_facade_default2 === "object") {
  WRAPPED_ENTRY2 = wrapExportedHandler2(middleware_insertion_facade_default2);
} else if (typeof middleware_insertion_facade_default2 === "function") {
  WRAPPED_ENTRY2 = wrapWorkerEntrypoint2(middleware_insertion_facade_default2);
}
var middleware_loader_entry_default2 = WRAPPED_ENTRY2;
export {
  __INTERNAL_WRANGLER_MIDDLEWARE__2 as __INTERNAL_WRANGLER_MIDDLEWARE__,
  middleware_loader_entry_default2 as default
};
//# sourceMappingURL=functionsWorker-0.8066045762743923.js.map
