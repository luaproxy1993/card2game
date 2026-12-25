/**
 * Card2Game Sponsor Proxy ("宴请四方"安全代理)
 * - Proxies POST /api/chat -> DeepSeek /v1/chat/completions
 * - Proxies POST /api/pixverse -> PixVerse visual generation API
 * - Keeps DEEPSEEK_API_KEY and PIXVERSE_API_KEY strictly in Cloudflare Secrets
 * - Locks CORS to https://luaproxy1993.github.io and http://localhost:*
 * - Enforces model allowlist, max_tokens <= 1200, and per-IP daily caps
 */

const ALLOWED_MODELS = new Set(['deepseek-chat', 'deepseek-reasoner']);
const DAILY_CHAT_LIMIT = 60;
const DAILY_PIXVERSE_LIMIT = 3;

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
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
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

// Per-IP daily rate limiter using Cloudflare KV if bound, otherwise Cache API fallback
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

  // Fallback: Cloudflare Cache API (zero extra bindings required)
  const cache = caches.default;
  const cacheKey = new Request(`https://quota.card2game.internal/${encodeURIComponent(key)}`);
  const cached = await cache.match(cacheKey);
  const count = cached ? parseInt(await cached.text(), 10) || 0 : 0;
  if (count >= limit) return { allowed: false, count, limit };
  await cache.put(
    cacheKey,
    new Response(String(count + 1), {
      headers: { 'Cache-Control': 'max-age=86400' },
    })
  );
  return { allowed: true, count: count + 1, limit };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      if (!isAllowedOrigin(origin)) {
        return new Response('Forbidden origin', { status: 403 });
      }
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    if (origin && !isAllowedOrigin(origin)) {
      return jsonResponse({ error: 'Origin not allowed' }, 403, origin);
    }

    if (request.method !== 'POST') {
      return jsonResponse({ error: 'Method not allowed' }, 405, origin);
    }

    if (url.pathname === '/api/chat') {
      if (!env.DEEPSEEK_API_KEY) {
        return jsonResponse({ error: 'DEEPSEEK_API_KEY not configured on worker' }, 503, origin);
      }

      const quota = await checkAndIncrementQuota(request, env, 'chat', DAILY_CHAT_LIMIT);
      if (!quota.allowed) {
        return jsonResponse(
          {
            error: `今日免费请客额度（${quota.limit} 次/IP）已用完，可在「API 设置」填入自己的 Key 继续畅玩。`,
          },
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

    if (url.pathname === '/api/pixverse') {
      if (!env.PIXVERSE_API_KEY) {
        return jsonResponse({ error: 'PIXVERSE_API_KEY not configured on worker' }, 503, origin);
      }

      const quota = await checkAndIncrementQuota(request, env, 'pixverse', DAILY_PIXVERSE_LIMIT);
      if (!quota.allowed) {
        return jsonResponse(
          {
            error: `今日免费动态画面额度（${quota.limit} 次/IP）已用完，明天再试或自行部署代理。`,
          },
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
