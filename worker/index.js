/**
 * Card2Game Sponsor Proxy + Short-Link Store ("宴请四方"安全代理 + 短链持久化)
 * - POST /api/chat        -> DeepSeek /v1/chat/completions (per-IP daily cap)
 * - POST /api/pixverse    -> PixVerse visual generation (per-IP daily cap)
 * - POST /api/games       -> Publish GamePackage to GAMES_KV, returns { id, editToken }
 * - GET  /api/games/:id   -> Fetch public GamePackage JSON (strips editToken)
 * - PUT  /api/games/:id   -> Update GamePackage JSON (verifies X-Edit-Token)
 */

const ALLOWED_MODELS = new Set(['deepseek-chat', 'deepseek-reasoner']);
const DAILY_CHAT_LIMIT = 60;
const DAILY_PIXVERSE_LIMIT = 3;
const DAILY_PUBLISH_LIMIT = 20;
const MAX_GAME_BYTES = 1500000; // 1.5 MB

function isAllowedOrigin(origin) {
  if (!origin) return false;
  if (origin === 'https://luaproxy1993.github.io') return true;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return true;
  return false;
}

function corsHeaders(origin) {
  return {
    'Access-Control-Allow-Origin': isAllowedOrigin(origin)
      ? origin
      : 'https://luaproxy1993.github.io',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Edit-Token',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function jsonResponse(body, status, origin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders(origin),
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

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      if (origin && !isAllowedOrigin(origin)) {
        return new Response('Forbidden origin', { status: 403 });
      }
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    if (origin && !isAllowedOrigin(origin)) {
      return jsonResponse({ error: 'Origin not allowed' }, 403, origin);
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
        200,
        origin
      );
    }

    // --- Short-link Game Store: POST /api/games ---
    if (url.pathname === '/api/games' && request.method === 'POST') {
      if (!env.GAMES_KV) {
        return jsonResponse({ error: 'GAMES_KV namespace not bound on worker' }, 503, origin);
      }
      const quota = await checkAndIncrementQuota(request, env, 'publish', DAILY_PUBLISH_LIMIT);
      if (!quota.allowed) {
        return jsonResponse({ error: '今日发布短链次数已达上限，请明天再试。' }, 429, origin);
      }
      const text = await request.text();
      if (text.length > MAX_GAME_BYTES) {
        return jsonResponse({ error: '游戏包超过 1.5 MB 限制，请压缩立绘后再发布。' }, 413, origin);
      }
      let game;
      try {
        game = JSON.parse(text);
      } catch {
        return jsonResponse({ error: 'Invalid JSON body' }, 400, origin);
      }
      if (!game || typeof game !== 'object' || !game.title) {
        return jsonResponse({ error: 'Missing required game.title' }, 400, origin);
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
      return jsonResponse({ id, editToken }, 201, origin);
    }

    // --- Short-link Game Store: GET / PUT /api/games/:id ---
    const gameMatch = url.pathname.match(/^\/api\/games\/([a-z0-9_-]{4,24})$/i);
    if (gameMatch) {
      if (!env.GAMES_KV) {
        return jsonResponse({ error: 'GAMES_KV namespace not bound on worker' }, 503, origin);
      }
      const id = gameMatch[1];
      const raw = await env.GAMES_KV.get(`game:${id}`);
      if (!raw) {
        return jsonResponse({ error: 'Game not found' }, 404, origin);
      }
      const record = JSON.parse(raw);

      if (request.method === 'GET') {
        return jsonResponse({ id: record.id, updatedAt: record.updatedAt, game: record.game }, 200, origin);
      }

      if (request.method === 'PUT') {
        const token = request.headers.get('X-Edit-Token') || '';
        if (!token || token !== record.editToken) {
          return jsonResponse({ error: 'Invalid or missing X-Edit-Token' }, 403, origin);
        }
        const text = await request.text();
        if (text.length > MAX_GAME_BYTES) {
          return jsonResponse({ error: '游戏包超过 1.5 MB 限制' }, 413, origin);
        }
        let nextGame;
        try {
          nextGame = JSON.parse(text);
        } catch {
          return jsonResponse({ error: 'Invalid JSON body' }, 400, origin);
        }
        const updated = {
          ...record,
          updatedAt: Date.now(),
          game: { ...nextGame, id },
        };
        await env.GAMES_KV.put(`game:${id}`, JSON.stringify(updated));
        return jsonResponse({ id, updatedAt: updated.updatedAt, ok: true }, 200, origin);
      }

      return jsonResponse({ error: 'Method not allowed' }, 405, origin);
    }

    if (request.method !== 'POST') {
      return jsonResponse({ error: 'Method not allowed' }, 405, origin);
    }

    // --- DeepSeek Chat Proxy ---
    if (url.pathname === '/api/chat') {
      if (!env.DEEPSEEK_API_KEY) {
        return jsonResponse({ error: 'DEEPSEEK_API_KEY not configured on worker' }, 503, origin);
      }
      const quota = await checkAndIncrementQuota(request, env, 'chat', DAILY_CHAT_LIMIT);
      if (!quota.allowed) {
        return jsonResponse(
          { error: `今日免费请客额度（${quota.limit} 次/IP）已用完，可在「API 设置」填入自己的 Key 继续畅玩。` },
          429,
          origin
        );
      }
      let payload;
      try {
        payload = await request.json();
      } catch {
        return jsonResponse({ error: 'Invalid JSON body' }, 400, origin);
      }
      const model = ALLOWED_MODELS.has(payload.model) ? payload.model : 'deepseek-chat';
      const maxTokens = Math.min(Math.max(128, Number(payload.max_tokens) || 900), 1200);
      const messages = Array.isArray(payload.messages) ? payload.messages.slice(-16) : [];
      if (messages.length === 0) {
        return jsonResponse({ error: 'messages is required' }, 400, origin);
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
      return new Response(bodyText, {
        status: upstream.status,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'X-Sponsor-Quota-Remaining': String(Math.max(0, quota.limit - quota.count)),
          ...corsHeaders(origin),
        },
      });
    }

    // --- PixVerse Visual Proxy ---
    if (url.pathname === '/api/pixverse') {
      if (!env.PIXVERSE_API_KEY) {
        return jsonResponse({ error: 'PIXVERSE_API_KEY not configured on worker' }, 503, origin);
      }
      const quota = await checkAndIncrementQuota(request, env, 'pixverse', DAILY_PIXVERSE_LIMIT);
      if (!quota.allowed) {
        return jsonResponse(
          { error: `今日免费动态画面额度（${quota.limit} 次/IP）已用完，明天再试或自行部署代理。` },
          429,
          origin
        );
      }
      let payload;
      try {
        payload = await request.json();
      } catch {
        return jsonResponse({ error: 'Invalid JSON body' }, 400, origin);
      }
      const prompt = String(payload.prompt || '').trim().slice(0, 600);
      if (!prompt) {
        return jsonResponse({ error: 'prompt is required' }, 400, origin);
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
      return new Response(bodyText, {
        status: upstream.status,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          ...corsHeaders(origin),
        },
      });
    }

    return jsonResponse({ error: 'Not found' }, 404, origin);
  },
};
