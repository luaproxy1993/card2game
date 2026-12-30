#!/usr/bin/env node
/**
 * Card2Game PixVerse CLI (zero dependencies, Node 18+).
 *
 * Defaults to the Card2Game Cloudflare Sponsor Proxy (https://card2game.pages.dev/api/pixverse),
 * giving external Code Agents and creators free sponsored PixVerse quota ($5/visitor) with
 * channel/work attribution, and cleanly falling back to BYOK (PIXVERSE_API_KEY) or static assets
 * when free quota is exhausted (HTTP 402 / 503).
 *
 * Examples:
 *   node scripts/gen-pixverse.mjs --prompt "Subtle gentle breathing, rain outside window" --source cli --game my-game-01 --out loop.mp4
 *   node scripts/gen-pixverse.mjs --image portrait.webp --prompt "Gentle blink and calm breath" --source red-skill --game my-game-01 --out idle.mp4
 *   node scripts/gen-pixverse.mjs --poll <videoId> --out loop.mp4
 *   node scripts/gen-pixverse.mjs --usage
 *   node scripts/gen-pixverse.mjs --stats
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { homedir } from 'node:os';
import { randomBytes, randomUUID } from 'node:crypto';

const DEFAULT_BASE = 'https://card2game.pages.dev';
const PIXVERSE_API = 'https://app-api.pixverse.ai/openapi/v2';

function usage(code = 0) {
  console.log(`Usage:
  node scripts/gen-pixverse.mjs --prompt "<text>" [options]
  node scripts/gen-pixverse.mjs --poll <videoId> [--out file.mp4] [--base URL]
  node scripts/gen-pixverse.mjs --usage [--base URL]
  node scripts/gen-pixverse.mjs --stats [--day YYYY-MM-DD] [--base URL]

Options:
  --prompt <text>         Prompt for video generation (required unless --poll/--usage/--stats)
  --image <path|url>      Optional local image or https URL for image-to-video (i2v)
  --loop                  Seamless idle loop: first + last keyframe = the same --image (transition)
  --aspect <ratio>        16:9 | 9:16 | 1:1 | 3:4 | 4:3 (default: 16:9)
  --duration <sec>        5 | 8 (default: 5)
  --quality <q>           360p | 540p | 720p (default: 540p)
  --model <m>             v3.5 | v4.5 | v5 (default: v4.5)
  --source <channel>      Attribution channel, e.g. cli | red-skill | web (default: cli)
  --game <id>             Attribution work/game ID (default: standalone)
  --out <file.mp4>        Download finished video to local path
  --no-wait               Return immediately after submitting job (prints video_id)
  --byok                  Skip sponsor proxy and use local PIXVERSE_API_KEY directly
  --no-byok-fallback      Do not fall back to PIXVERSE_API_KEY on 402/503
  --allow-static-fallback Exit 0 with JSON fallback hint when quota is exhausted and no BYOK key
  --client-id <id>        Override persistent anonymous X-Client-Id
  --base <url>            Sponsor proxy base URL (default: https://card2game.pages.dev)
  --json                  Output machine-readable JSON`);
  process.exit(code);
}

function parseArgs(argv) {
  const args = {
    prompt: '',
    image: '',
    aspect: '16:9',
    duration: 5,
    quality: '540p',
    model: 'v4.5',
    source: 'cli',
    loop: false,
    game: 'standalone',
    out: '',
    noWait: false,
    poll: '',
    usageOnly: false,
    statsOnly: false,
    day: '',
    byok: false,
    byokFallback: true,
    allowStaticFallback: false,
    clientId: process.env.C2G_CLIENT_ID || '',
    base: process.env.C2G_BASE_URL || DEFAULT_BASE,
    json: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') usage(0);
    else if (a === '--prompt') args.prompt = argv[++i] || '';
    else if (a === '--image') args.image = argv[++i] || '';
    else if (a === '--loop') args.loop = true;
    else if (a === '--aspect') args.aspect = argv[++i] || '16:9';
    else if (a === '--duration') args.duration = Number(argv[++i]) === 8 ? 8 : 5;
    else if (a === '--quality') args.quality = argv[++i] || '540p';
    else if (a === '--model') args.model = argv[++i] || 'v4.5';
    else if (a === '--source' || a === '--channel') args.source = argv[++i] || 'cli';
    else if (a === '--game' || a === '--work') args.game = argv[++i] || 'standalone';
    else if (a === '--out') args.out = argv[++i] || '';
    else if (a === '--no-wait') args.noWait = true;
    else if (a === '--poll') args.poll = argv[++i] || '';
    else if (a === '--usage') args.usageOnly = true;
    else if (a === '--stats') args.statsOnly = true;
    else if (a === '--day') args.day = argv[++i] || '';
    else if (a === '--byok') args.byok = true;
    else if (a === '--no-byok-fallback') args.byokFallback = false;
    else if (a === '--allow-static-fallback') args.allowStaticFallback = true;
    else if (a === '--client-id') args.clientId = argv[++i] || '';
    else if (a === '--base') args.base = argv[++i] || DEFAULT_BASE;
    else if (a === '--json') args.json = true;
    else {
      console.error(`Unknown argument: ${a}`);
      usage(1);
    }
  }
  return args;
}

function getOrCreateClientId(override) {
  if (override && /^[a-zA-Z0-9_-]{8,64}$/.test(override)) return override;
  const cfgPath = join(homedir(), '.config', 'card2game', 'client-id');
  try {
    if (existsSync(cfgPath)) {
      const existing = readFileSync(cfgPath, 'utf8').trim();
      if (/^[a-zA-Z0-9_-]{8,64}$/.test(existing)) return existing;
    }
    mkdirSync(dirname(cfgPath), { recursive: true });
    const fresh = 'cli_' + randomBytes(12).toString('hex');
    writeFileSync(cfgPath, fresh + '\n', 'utf8');
    return fresh;
  } catch {
    return 'cli_' + randomBytes(12).toString('hex');
  }
}

function mimeForPath(filePath) {
  const ext = extname(filePath).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  return 'image/png';
}

function readImageInput(imageArg) {
  if (!imageArg) return null;
  if (/^https?:\/\//i.test(imageArg)) return { image_url: imageArg };
  const buf = readFileSync(imageArg);
  const mime = mimeForPath(imageArg);
  return {
    image_base64: `data:${mime};base64,${buf.toString('base64')}`,
    buffer: buf,
    mime,
    ext: extname(imageArg).replace(/^\./, '') || 'png',
  };
}

async function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function downloadFile(url, outPath) {
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`Download failed (${resp.status})`);
  const buf = Buffer.from(await resp.arrayBuffer());
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, buf);
  return buf.length;
}

async function submitViaSponsorProxy(base, clientId, args, imgInput) {
  const body = {
    prompt: args.prompt,
    aspect_ratio: args.aspect,
    duration: args.duration,
    quality: args.quality,
    model: args.model,
    source: args.source,
    gameId: args.game,
    ...(imgInput?.image_base64 ? { image_base64: imgInput.image_base64 } : {}),
    ...(imgInput?.image_url ? { image_url: imgInput.image_url } : {}),
    ...(args.loop ? { loop: true, mode: 'transition' } : {}),
  };
  const resp = await fetch(`${base}/api/pixverse`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Client-Id': clientId,
      'X-C2G-Source': args.source,
      'X-C2G-Game-Id': args.game,
    },
    body: JSON.stringify(body),
  });
  const text = await resp.text();
  let data = {};
  try { data = JSON.parse(text); } catch { data = { raw: text }; }
  return {
    status: resp.status,
    ok: resp.ok,
    data,
    remainingUsd: resp.headers.get('X-C2G-PixVerse-Remaining'),
  };
}

async function submitViaByok(apiKey, args, imgInput) {
  let imgId = null;
  if (imgInput) {
    let buf = imgInput.buffer;
    let mime = imgInput.mime || 'image/png';
    let ext = imgInput.ext || 'png';
    if (!buf && imgInput.image_url) {
      const r = await fetch(imgInput.image_url);
      if (!r.ok) throw new Error(`Failed to fetch image_url (${r.status})`);
      buf = Buffer.from(await r.arrayBuffer());
      mime = (r.headers.get('content-type') || 'image/png').split(';')[0].trim();
      ext = mime.includes('jpeg') ? 'jpg' : mime.includes('webp') ? 'webp' : 'png';
    }
    const form = new FormData();
    form.append('image', new Blob([buf], { type: mime }), `frame.${ext}`);
    const up = await fetch(`${PIXVERSE_API}/image/upload`, {
      method: 'POST',
      headers: { 'API-KEY': apiKey, 'Ai-trace-id': randomUUID() },
      body: form,
    });
    const upData = await up.json();
    imgId = upData?.Resp?.img_id;
    if (!up.ok || !imgId || (upData?.ErrCode != null && Number(upData.ErrCode) !== 0)) {
      throw new Error(upData?.ErrMsg || `BYOK image upload failed (${up.status})`);
    }
  }
  const isLoop = Boolean(imgId) && Boolean(args.loop);
  const endpoint = isLoop
    ? `${PIXVERSE_API}/video/transition/generate`
    : imgId ? `${PIXVERSE_API}/video/img/generate` : `${PIXVERSE_API}/video/text/generate`;
  const payload = isLoop
    ? { first_frame_img: Number(imgId) || imgId, last_frame_img: Number(imgId) || imgId, prompt: args.prompt, duration: args.duration, model: ['v5', 'v6', 'pixverse-c1'].includes(args.model) ? args.model : 'v6', quality: args.quality, generate_audio_switch: false }
    : imgId
    ? { img_id: Number(imgId) || imgId, prompt: args.prompt, duration: args.duration, model: args.model, quality: args.quality, motion_mode: 'normal' }
    : { prompt: args.prompt, aspect_ratio: args.aspect, duration: args.duration, model: args.model, quality: args.quality };
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'API-KEY': apiKey, 'Ai-trace-id': randomUUID() },
    body: JSON.stringify(payload),
  });
  const data = await resp.json().catch(() => ({}));
  return { status: resp.status, ok: resp.ok, data };
}

async function pollStatus(base, videoId, useByok, apiKey) {
  for (let i = 0; i < 60; i++) {
    const resp = useByok
      ? await fetch(`${PIXVERSE_API}/video/result/${encodeURIComponent(videoId)}`, {
          headers: { 'API-KEY': apiKey, 'Ai-trace-id': randomUUID() },
        })
      : await fetch(`${base}/api/pixverse/status/${encodeURIComponent(videoId)}`);
    const data = await resp.json().catch(() => ({}));
    const status = data?.status ?? data?.Resp?.status;
    const videoUrl = data?.video_url || data?.Resp?.url || '';
    if (Number(status) === 1 && videoUrl) return { ok: true, status: 1, statusText: 'completed', videoId, videoUrl };
    if (Number(status) === 7 || Number(status) === 8) {
      return {
        ok: false,
        status: Number(status),
        statusText: Number(status) === 7 ? 'moderated' : 'failed',
        videoId,
        error: data?.ErrMsg || `PixVerse job ended with status ${status}`,
      };
    }
    await sleep(4000);
  }
  return { ok: false, status: 5, statusText: 'timeout', videoId, error: 'Polling timed out after 4 minutes' };
}

function output(args, obj, humanLines) {
  if (args.json) console.log(JSON.stringify(obj, null, 2));
  else for (const line of humanLines) console.log(line);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const base = String(args.base || DEFAULT_BASE).replace(/\/+$/, '');
  const clientId = getOrCreateClientId(args.clientId);

  if (args.usageOnly) {
    const resp = await fetch(`${base}/api/usage`, { headers: { 'X-Client-Id': clientId } });
    const data = await resp.json();
    output(args, { clientId, ...data }, [
      `Client ID: ${clientId}`,
      `PixVerse:  $${data.pixverse?.remainingUsd ?? '?'} remaining / $${data.pixverse?.budgetUsd ?? '?'} (${data.pixverse?.calls ?? 0} calls)`,
      `DeepSeek:  ¥${data.deepseek?.remainingCny ?? '?'} remaining / ¥${data.deepseek?.budgetCny ?? '?'} (${data.deepseek?.calls ?? 0} calls)`,
    ]);
    return;
  }

  if (args.statsOnly) {
    const qs = args.day ? `?day=${encodeURIComponent(args.day)}` : '';
    const resp = await fetch(`${base}/api/stats${qs}`);
    const data = await resp.json();
    output(args, data, [
      `Attribution stats (${data.day}):`,
      `Today PixVerse: ${data.today?.totals?.pixverseCalls ?? 0} calls ($${data.today?.totals?.pixverseUsd ?? 0})`,
      `Total PixVerse: ${data.total?.totals?.pixverseCalls ?? 0} calls ($${data.total?.totals?.pixverseUsd ?? 0})`,
      `By source (total): ${JSON.stringify(data.total?.bySource || {})}`,
      `By game (total):   ${JSON.stringify(data.total?.byGame || {})}`,
    ]);
    return;
  }

  if (args.poll) {
    const useByok = args.byok && Boolean(process.env.PIXVERSE_API_KEY);
    const res = await pollStatus(base, args.poll, useByok, process.env.PIXVERSE_API_KEY || '');
    if (!res.ok) {
      output(args, res, [`error: ${res.error}`]);
      process.exit(1);
    }
    let bytes = 0;
    if (args.out) bytes = await downloadFile(res.videoUrl, args.out);
    output(args, { ...res, ...(args.out ? { out: args.out, bytes } : {}) }, [
      `✓ video ready: ${res.videoUrl}`,
      ...(args.out ? [`✓ saved to ${args.out} (${(bytes / 1024).toFixed(1)} KB)`] : []),
    ]);
    return;
  }

  if (!args.prompt) {
    console.error('error: --prompt is required (or use --poll / --usage / --stats)');
    usage(1);
  }

  const imgInput = readImageInput(args.image);
  const byokKey = process.env.PIXVERSE_API_KEY || '';
  let usedMode = args.byok ? 'byok' : 'sponsor-proxy';
  let submitRes;

  if (args.byok) {
    if (!byokKey) {
      console.error('error: --byok requires PIXVERSE_API_KEY in environment');
      process.exit(1);
    }
    submitRes = await submitViaByok(byokKey, args, imgInput);
  } else {
    submitRes = await submitViaSponsorProxy(base, clientId, args, imgInput);
    if (submitRes.status === 402 || submitRes.status === 503) {
      const reason = submitRes.data?.error || `HTTP_${submitRes.status}`;
      if (args.byokFallback && byokKey) {
        if (!args.json) console.warn(`Sponsor quota unavailable (${reason}); falling back to local PIXVERSE_API_KEY...`);
        usedMode = 'byok-fallback';
        submitRes = await submitViaByok(byokKey, args, imgInput);
      } else {
        const fallbackPayload = {
          ok: false,
          fallback: 'static',
          reason,
          message: 'Sponsor PixVerse quota reached. Set PIXVERSE_API_KEY to continue with BYOK, or keep static WebP portraits/backdrops.',
        };
        output(args, fallbackPayload, [`notice: ${fallbackPayload.message} (${reason})`]);
        process.exit(args.allowStaticFallback ? 0 : 2);
      }
    }
  }

  const videoId = submitRes.data?.Resp?.video_id ?? submitRes.data?.video_id;
  if (!submitRes.ok || !videoId || (submitRes.data?.ErrCode != null && Number(submitRes.data.ErrCode) !== 0)) {
    const errMsg = submitRes.data?.ErrMsg || submitRes.data?.error || `HTTP ${submitRes.status}`;
    output(args, { ok: false, mode: usedMode, status: submitRes.status, error: errMsg }, [`error: ${errMsg}`]);
    process.exit(1);
  }

  if (args.noWait) {
    output(
      args,
      { ok: true, mode: usedMode, videoId, source: args.source, gameId: args.game, remainingUsd: submitRes.remainingUsd },
      [
        `✓ submitted via ${usedMode} (source=${args.source}, game=${args.game})`,
        `video_id: ${videoId}`,
        ...(submitRes.remainingUsd != null ? [`remaining: $${submitRes.remainingUsd}`] : []),
        `Poll: node scripts/gen-pixverse.mjs --poll ${videoId}`,
      ]
    );
    return;
  }

  if (!args.json) console.log(`✓ submitted ${videoId} via ${usedMode}, waiting for render...`);
  const pollRes = await pollStatus(base, String(videoId), usedMode !== 'sponsor-proxy', byokKey);
  if (!pollRes.ok) {
    output(args, { ...pollRes, mode: usedMode }, [`error: ${pollRes.error}`]);
    process.exit(1);
  }
  let bytes = 0;
  if (args.out) bytes = await downloadFile(pollRes.videoUrl, args.out);
  output(
    args,
    {
      ...pollRes,
      mode: usedMode,
      source: args.source,
      gameId: args.game,
      ...(submitRes.remainingUsd != null ? { remainingUsd: submitRes.remainingUsd } : {}),
      ...(args.out ? { out: args.out, bytes } : {}),
    },
    [
      `✓ video ready: ${pollRes.videoUrl}`,
      ...(args.out ? [`✓ saved to ${args.out} (${(bytes / 1024).toFixed(1)} KB)`] : []),
    ]
  );
}

main().catch((err) => {
  console.error(`error: ${err.message}`);
  process.exit(1);
});
