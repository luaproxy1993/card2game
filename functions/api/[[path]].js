/**
 * Cloudflare Pages Functions port of worker/index.js (same routes, wildcard CORS).
 */
/**
 * Card2Game Sponsor Proxy + Short-Link Store ("宴请四方"安全代理 + 短链持久化)
 * - POST /api/chat        -> DeepSeek /v1/chat/completions (real-usage ledger, ¥5/visitor)
 * - POST /api/pixverse    -> PixVerse visual generation (real-usage ledger, $5/visitor)
 * - GET  /api/usage       -> Visitor real-usage ledger
 * - POST /api/games       -> Publish GamePackage to GAMES_KV, returns { id, editToken }
 * - GET  /api/games/:id   -> Fetch public GamePackage JSON (strips editToken)
 * - PUT  /api/games/:id   -> Update GamePackage JSON (verifies X-Edit-Token)
 */

const ALLOWED_MODELS = new Set(['deepseek-chat', 'deepseek-reasoner']);
const DAILY_PUBLISH_LIMIT = 20;
const MAX_GAME_BYTES = 1500000; // 1.5 MB

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Edit-Token, X-Client-Id',
    'Access-Control-Expose-Headers': 'X-C2G-DeepSeek-Remaining, X-C2G-PixVerse-Remaining',
    'Access-Control-Max-Age': '86400',
  };
}

function jsonResponse(body, status) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders(),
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
    await env.RATE_LIMIT_KV.put(key, String(count + 1), { expirationTtl: 86400 });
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
const DEFAULT_DEEPSEEK_BUDGET_CNY = 5.0;
const DEFAULT_PIXVERSE_BUDGET_USD = 5.0;
const DEFAULT_GLOBAL_DAILY_DEEPSEEK_CNY = 50;
const DEFAULT_GLOBAL_DAILY_PIXVERSE_USD = 25;
const RECENT_LIMIT = 25;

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
  await env.GAMES_KV.put(LEDGER_PREFIX + key, JSON.stringify(ledger));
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
  await env.GAMES_KV.put(key, JSON.stringify(cap), { expirationTtl: 3 * 86400 });
}

async function globalCapReached(env, service) {
  const { cap } = await loadGlobalCap(env);
  if (service === 'deepseek') {
    return (Number(cap.deepseekCny) || 0) >= envNumber(env, 'GLOBAL_DAILY_DEEPSEEK_CNY', DEFAULT_GLOBAL_DAILY_DEEPSEEK_CNY);
  }
  return (Number(cap.pixverseUsd) || 0) >= envNumber(env, 'GLOBAL_DAILY_PIXVERSE_USD', DEFAULT_GLOBAL_DAILY_PIXVERSE_USD);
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
  // Fallback estimate when usage is missing: ~1.6 chars per token for mixed CN/EN input.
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
          deepseek: Boolean(env.DEEPSEEK_API_KEY),
          pixverse: Boolean(env.PIXVERSE_API_KEY),
        },
        200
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
      await env.GAMES_KV.put(`game:${id}`, JSON.stringify(record));
      return jsonResponse({ id, editToken }, 201);
    }

    // --- Short-link Game Store: GET / PUT /api/games/:id ---
    const gameMatch = url.pathname.match(/^\/api\/games\/([a-z0-9_-]{4,24})$/i);
    if (gameMatch) {
      if (!env.GAMES_KV) {
        return jsonResponse({ error: 'GAMES_KV namespace not bound on worker' }, 503);
      }
      const id = gameMatch[1];
      const raw = await env.GAMES_KV.get(`game:${id}`);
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
        await env.GAMES_KV.put(`game:${id}`, JSON.stringify(updated));
        return jsonResponse({ id, updatedAt: updated.updatedAt, ok: true }, 200);
      }

      return jsonResponse({ error: 'Method not allowed' }, 405);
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
      const model = ALLOWED_MODELS.has(payload.model) ? payload.model : 'deepseek-chat';
      const maxTokens = Math.min(Math.max(128, Number(payload.max_tokens) || 900), 1200);
      const messages = Array.isArray(payload.messages) ? payload.messages.slice(-16) : [];
      if (messages.length === 0) {
        return jsonResponse({ error: 'messages is required' }, 400);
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
        // Re-read to reduce lost updates from concurrent calls by the same visitor.
        billed = await loadLedger(env, vKey);
        billed.deepseekSpentCny = roundMoney((Number(billed.deepseekSpentCny) || 0) + cost.costCny, 8);
        billed.deepseekCalls = (Number(billed.deepseekCalls) || 0) + 1;
        billed.promptTokens = (Number(billed.promptTokens) || 0) + cost.promptTokens;
        billed.completionTokens = (Number(billed.completionTokens) || 0) + cost.completionTokens;
        pushRecent(billed, {
          ts: Date.now(),
          service: 'deepseek',
          model,
          promptTokens: cost.promptTokens,
          completionTokens: cost.completionTokens,
          costCny: cost.costCny,
          ...(cost.estimated ? { estimated: true } : {}),
        });
        await saveLedger(env, vKey, billed);
        await addGlobalSpend(env, 'deepseek', cost.costCny);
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

    // --- PixVerse Visual Proxy ---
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
      const prompt = String(payload.prompt || '').trim().slice(0, 600);
      if (!prompt) {
        return jsonResponse({ error: 'prompt is required' }, 400);
      }
      const endpoint =
        env.PIXVERSE_ENDPOINT || 'https://app-api.pixverse.ai/openapi/v2/video/text/generate';
      const upstream = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'API-KEY': env.PIXVERSE_API_KEY,
          'Ai-trace-id': crypto.randomUUID(),
        },
        body: JSON.stringify({
          prompt,
          aspect_ratio: payload.aspect_ratio || '16:9',
          duration: Number(payload.duration) === 8 ? 8 : 5,
          model: 'v4.5',
          quality: '540p',
        }),
      });
      const bodyText = await upstream.text();
      let billed = ledger;
      let submitted = upstream.ok;
      if (submitted) {
        try {
          const parsed = JSON.parse(bodyText);
          if (parsed && typeof parsed === 'object' && parsed.ErrCode != null && Number(parsed.ErrCode) !== 0) {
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
          kind: isImage ? 'image' : 'video',
          costUsd: unitCost,
        });
        await saveLedger(env, vKey, billed);
        await addGlobalSpend(env, 'pixverse', unitCost);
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
