import type { ApiConfig, ComicPanel, GamePackage, LocationDef } from '../types';
import { inspectSponsorResponse, sponsorHeaders } from './usageLedger';

export class PixverseQuotaError extends Error {
  constructor(message = '作者请客 PixVerse 额度已用完') {
    super(message);
    this.name = 'PixverseQuotaError';
  }
}

export class BlankPortraitError extends Error {
  constructor(message = '提取到的立绘为空白或纯黑帧，已阻止发送给 PixVerse') {
    super(message);
    this.name = 'BlankPortraitError';
  }
}
import { resizeImageFileToDataUrl } from './pngCardParser';

export interface IdleLoopState {
  gameId: string;
  phase: 'idle' | 'art' | 'backdrop' | 'composite' | 'generating' | 'ready' | 'failed' | 'quota';
  message?: string;
  videoUrl?: string;
}

export interface ComicGenState {
  gameId: string;
  pendingActs: number[];
  completedActs: number[];
  failedActs: number[];
}

const activeJobs = new Map<string, Promise<string>>();
const activeArtJobs = new Map<string, Promise<{ imageUrl: string; visualPrompt: string }>>();
const activeComicPanelJobs = new Map<string, Promise<{ imageUrl: string; visualPrompt: string }>>();
const activeBackdropJobs = new Map<string, Promise<{ imageUrl: string; backdropPrompt: string }>>();
const activeFusionJobs = new Map<string, Promise<string>>();

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function canUsePixverse(apiConfig: ApiConfig): boolean {
  return apiConfig.mode === 'sponsor' && Boolean(apiConfig.sponsorProxyUrl.trim());
}

export function isKeyArtCandidate(game: GamePackage): boolean {
  if (game.sourceKind === 'showcase' || game.sourceKind === 'png') return false;
  if (game.portraitUrl && game.portraitUrl.trim()) return false;
  return Boolean(game.visualPrompt || game.title);
}

export function isIdleLoopCandidate(game: GamePackage): boolean {
  if (game.sourceKind === 'showcase') return false;
  if (game.pixverseVideoUrl) return false;
  if (!game.portraitUrl) return false;
  return true;
}

export function applyKeyArtToGame(
  game: GamePackage,
  imageUrl: string,
  visualPrompt?: string,
  clearVideo = false
): GamePackage {
  const nextCast = game.cast.map((m, idx) => (idx === 0 ? { ...m, bustUrl: imageUrl } : m));
  const nextLocations = game.locations.map((loc, idx) =>
    idx === 0 || !loc.backdropUrl ? { ...loc, backdropUrl: imageUrl } : loc
  );
  const nextComic = (game.comicIntro || []).map((panel) =>
    panel.imageGenerated ? panel : { ...panel, image: imageUrl }
  );
  return {
    ...game,
    portraitUrl: imageUrl,
    coverUrl: imageUrl,
    backdropUrl: imageUrl,
    cast: nextCast,
    locations: nextLocations,
    comicIntro: nextComic.length ? nextComic : game.comicIntro,
    ...(visualPrompt !== undefined ? { visualPrompt } : {}),
    ...(clearVideo ? { pixverseVideoUrl: undefined, pixverseVideoKind: undefined } : {}),
  };
}

/**
 * Locked-camera seamless idle loop prompt (used with PixVerse transition where
 * first_frame_img === last_frame_img).
 */
export function buildIdleLoopPrompt(_game: GamePackage): string {
  return [
    'Keep the exact same 2D anime / semi-realistic illustration art style, colors, lighting, framing, and composition from the reference image.',
    'Do NOT change into photorealistic or Western live-action style. Do NOT change faces, gender, hair, outfit, or background.',
    'Static locked-off tripod camera, zero zoom, zero pan, zero walking toward camera.',
    'Subtle seamless living idle loop: gentle ambient light shimmer, soft dust motes or breeze swaying hair/curtains/foliage, calm natural breathing and occasional gentle blink if a character is present.',
    'Start and end on the exact identical reference frame for a seamless loop.',
  ].join(' ');
}

export function buildKeyArtGenerationPrompt(rawVisualPrompt: string, game: GamePackage): string {
  const base = (rawVisualPrompt || game.visualPrompt || '').trim() ||
    `Vertical 9:16 atmospheric 2D anime illustration of ${game.title}, ${game.locations[0]?.name || 'story scene'}, warm cinematic lighting, rich cultural details`;
  return [
    base,
    '9:16 vertical mobile visual-novel key art, high-craft 2D anime / semi-realistic painterly illustration style.',
    'Locked static tripod shot, crisp composition, rich environmental storytelling, warm atmospheric depth.',
    'Strictly NO text, NO subtitles, NO watermark, NO UI frames, NO Western stock photo look.',
  ].join(' ').slice(0, 780);
}

/**
 * Verify that an image has non-trivial visual content (not an all-black or
 * blank frame) before sending it to PixVerse or uploading to R2.
 */
function assertNonBlankCanvas(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const sampleW = Math.min(64, width);
  const sampleH = Math.min(64, height);
  const tmp = document.createElement('canvas');
  tmp.width = sampleW;
  tmp.height = sampleH;
  const tctx = tmp.getContext('2d');
  if (!tctx) return;
  tctx.drawImage(ctx.canvas, 0, 0, width, height, 0, 0, sampleW, sampleH);
  const data = tctx.getImageData(0, 0, sampleW, sampleH).data;
  let minLuma = 255;
  let maxLuma = 0;
  let sumLuma = 0;
  const count = sampleW * sampleH;
  for (let i = 0; i < data.length; i += 4) {
    const luma = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    if (luma < minLuma) minLuma = luma;
    if (luma > maxLuma) maxLuma = luma;
    sumLuma += luma;
  }
  const avgLuma = sumLuma / count;
  if (avgLuma < 4 || maxLuma - minLuma < 8) {
    throw new BlankPortraitError('提取到的画面为空白或纯黑帧，已阻止继续处理');
  }
}

async function portraitToJpegBase64(src: string): Promise<string> {
  if (!src) throw new Error('缺少角色立绘，无法生成动态循环');
  const img = new Image();
  if (/^https?:/i.test(src)) img.crossOrigin = 'anonymous';
  await new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('立绘加载超时')), 12000);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve();
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error('立绘读取失败'));
    };
    img.src = src;
  });
  if (typeof img.decode === 'function') {
    await img.decode().catch(() => {});
  }
  const naturalW = img.naturalWidth || img.width;
  const naturalH = img.naturalHeight || img.height;
  if (!naturalW || !naturalH) throw new Error('立绘尺寸无效');

  const maxSide = 1080;
  let w = naturalW;
  let h = naturalH;
  if (w > maxSide || h > maxSide) {
    const scale = maxSide / Math.max(w, h);
    w = Math.max(64, Math.round(w * scale));
    h = Math.max(64, Math.round(h * scale));
  }
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 不可用');
  ctx.fillStyle = '#0e0c0a';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  assertNonBlankCanvas(ctx, w, h);
  const jpegUrl = canvas.toDataURL('image/jpeg', 0.9);
  const comma = jpegUrl.indexOf(',');
  if (comma < 0) throw new Error('立绘编码失败');
  return jpegUrl.slice(comma + 1);
}

/**
 * Re-host a completed PixVerse media URL onto Card2Game R2 so it is permanent,
 * same-origin CORS-safe for <canvas>, and supports iOS HTTP Range.
 */
export async function rehostPixverseUrlToR2(
  mediaUrl: string,
  apiConfig: ApiConfig,
  gameId?: string,
  filename = 'pixverse-loop.mp4'
): Promise<string> {
  const base = apiConfig.sponsorProxyUrl.replace(/\/+$/, '');
  if (!base || !mediaUrl) return mediaUrl;
  try {
    const resp = await fetch(`${base}/api/assets/import-url`, {
      method: 'POST',
      headers: sponsorHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ url: mediaUrl, gameId, filename }),
    });
    if (!resp.ok) return mediaUrl;
    const data = (await resp.json().catch(() => ({}))) as { url?: string };
    return data.url || mediaUrl;
  } catch {
    return mediaUrl;
  }
}

export async function uploadImageBlobToR2(
  blob: Blob,
  filename: string,
  apiConfig: ApiConfig,
  gameId?: string
): Promise<string> {
  const base = apiConfig.sponsorProxyUrl.replace(/\/+$/, '');
  if (!base) throw new Error('未配置 R2 素材托管代理');
  const resp = await fetch(`${base}/api/assets`, {
    method: 'POST',
    headers: sponsorHeaders({
      'Content-Type': blob.type || 'image/jpeg',
      'X-Filename': encodeURIComponent(filename),
      ...(gameId ? { 'X-Game-Id': gameId } : {}),
    }),
    body: blob,
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`素材上传失败（${resp.status}）${errText ? '：' + errText.slice(0, 100) : ''}`);
  }
  const data = (await resp.json().catch(() => ({}))) as { url?: string };
  if (!data.url) throw new Error('素材上传未返回 URL');
  return data.url;
}

export async function uploadCustomVisualToR2(
  file: File,
  apiConfig: ApiConfig,
  gameId?: string
): Promise<string> {
  const dataUrl = await resizeImageFileToDataUrl(file, 1080, 0.9);
  if (!apiConfig.sponsorProxyUrl.trim()) return dataUrl;
  try {
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    const ext = blob.type.includes('webp') ? 'webp' : blob.type.includes('png') ? 'png' : 'jpg';
    return await uploadImageBlobToR2(blob, `custom-keyart.${ext}`, apiConfig, gameId);
  } catch {
    return dataUrl;
  }
}

/**
 * Score visual sharpness (Laplacian edge energy) inside the upper-center subject/face ROI
 * so we never pick a blurry or mid-morph frame from PixVerse Fusion/t2v clips.
 */
function scoreFrameSharpness(ctx: CanvasRenderingContext2D, w: number, h: number): number {
  const probeW = Math.min(240, w);
  const probeH = Math.max(64, Math.round((h / Math.max(1, w)) * probeW));
  const tmp = document.createElement('canvas');
  tmp.width = probeW;
  tmp.height = probeH;
  const tctx = tmp.getContext('2d');
  if (!tctx) return 0;
  tctx.drawImage(ctx.canvas, 0, 0, probeW, probeH);
  const { data } = tctx.getImageData(0, 0, probeW, probeH);

  // Focus on upper-center ROI (x: 20%..80%, y: 12%..62%) where the character face & eyes sit
  const x0 = Math.max(1, Math.floor(probeW * 0.2));
  const x1 = Math.min(probeW - 2, Math.floor(probeW * 0.8));
  const y0 = Math.max(1, Math.floor(probeH * 0.12));
  const y1 = Math.min(probeH - 2, Math.floor(probeH * 0.62));

  const lumaAt = (x: number, y: number) => {
    const idx = (y * probeW + x) * 4;
    return data[idx] * 0.299 + data[idx + 1] * 0.587 + data[idx + 2] * 0.114;
  };

  let lapSum = 0;
  let count = 0;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const c = lumaAt(x, y);
      const lap = Math.abs(
        4 * c - lumaAt(x - 1, y) - lumaAt(x + 1, y) - lumaAt(x, y - 1) - lumaAt(x, y + 1)
      );
      lapSum += lap;
      count++;
    }
  }
  return count > 0 ? lapSum / count : 0;
}

function waitTwoAnimationFrames(): Promise<void> {
  return new Promise((resolve) => {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => resolve());
    });
  });
}

/**
 * Extract the sharpest non-blank keyframe JPEG Blob from a same-origin R2 video URL.
 * Samples multiple settled timestamps (45% / 65% / 82% / 94% of duration) and selects
 * the frame with the highest Laplacian sharpness in the upper-center subject/face ROI.
 */
async function extractCrispFrameFromVideoUrl(
  videoUrl: string,
  opts?: { preferSettled?: boolean }
): Promise<Blob> {
  const video = document.createElement('video');
  video.crossOrigin = 'anonymous';
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';

  await new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('读取主视觉视频帧超时')), 20000);
    const done = () => {
      window.clearTimeout(timer);
      resolve();
    };
    const fail = () => {
      window.clearTimeout(timer);
      reject(new Error('无法解码主视觉视频'));
    };
    video.onloadeddata = done;
    video.onerror = fail;
    video.src = videoUrl;
    video.load();
  });

  const dur = Number.isFinite(video.duration) && video.duration > 0.15 ? video.duration : 1;
  const fractions = opts?.preferSettled === false ? [0.25, 0.5, 0.75] : [0.45, 0.65, 0.82, 0.94];
  const candidates = fractions.map((f) => Math.min(Math.max(0.08, dur - 0.04), Math.max(0.08, dur * f)));

  const vw = video.videoWidth || 720;
  const vh = video.videoHeight || 1280;
  const maxSide = 1080;
  let w = vw;
  let h = vh;
  if (w > maxSide || h > maxSide) {
    const scale = maxSide / Math.max(w, h);
    w = Math.max(64, Math.round(w * scale));
    h = Math.max(64, Math.round(h * scale));
  }

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 不可用');

  const bestCanvas = document.createElement('canvas');
  bestCanvas.width = w;
  bestCanvas.height = h;
  const bestCtx = bestCanvas.getContext('2d');
  if (!bestCtx) throw new Error('Canvas 不可用');

  let bestScore = -1;
  let lastError: unknown = null;

  for (const targetTime of candidates) {
    await new Promise<void>((resolve) => {
      const timer = window.setTimeout(() => resolve(), 2500);
      video.onseeked = () => {
        window.clearTimeout(timer);
        resolve();
      };
      try {
        video.currentTime = targetTime;
      } catch {
        window.clearTimeout(timer);
        resolve();
      }
    });
    // Allow WebKit/Safari to finish uploading the decoded GPU frame before drawImage.
    await waitTwoAnimationFrames();

    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(video, 0, 0, w, h);
    try {
      assertNonBlankCanvas(ctx, w, h);
      const score = scoreFrameSharpness(ctx, w, h);
      if (score > bestScore) {
        bestScore = score;
        bestCtx.clearRect(0, 0, w, h);
        bestCtx.drawImage(canvas, 0, 0);
      }
    } catch (err) {
      lastError = err;
    }
  }

  // Release video resource
  video.removeAttribute('src');
  video.load();

  if (bestScore < 0) {
    throw lastError instanceof Error ? lastError : new Error('未能提取到清晰的主视觉帧');
  }

  return await new Promise<Blob>((resolve, reject) => {
    bestCanvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('主视觉图片编码失败'))),
      'image/jpeg',
      0.92
    );
  });
}

async function pollPixverseVideo(
  base: string,
  videoId: string,
  maxWaitMs = 150_000
): Promise<string> {
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    await sleep(3000);
    const poll = await fetch(`${base}/api/pixverse/status/${encodeURIComponent(videoId)}`, {
      method: 'GET',
      headers: sponsorHeaders(),
    });
    if (!poll.ok) continue;
    const statusData = (await poll.json().catch(() => ({}))) as {
      status?: number;
      video_url?: string;
      Resp?: { status?: number; url?: string };
    };
    const code = statusData.status ?? statusData.Resp?.status;
    const url = statusData.video_url || statusData.Resp?.url || '';
    if (code === 1 && url) {
      return url;
    }
    if (code === 7 || code === 8) {
      throw new Error(code === 7 ? '画面未通过 PixVerse 内容审核，请微调画面提示词后重试' : 'PixVerse 渲染失败，请重试');
    }
  }
  throw new Error('PixVerse 生成超时，请稍后重试');
}

/**
 * Generate a 9:16 illustrated key visual for a pure-text game via PixVerse v6
 * (1-second t2v -> R2 rehost -> crisp keyframe extraction -> permanent R2 JPEG).
 */
export function generateKeyArtFromVisualPrompt(
  game: GamePackage,
  apiConfig: ApiConfig,
  customPrompt?: string,
  opts?: { force?: boolean }
): Promise<{ imageUrl: string; visualPrompt: string }> {
  const effectivePrompt = (customPrompt ?? game.visualPrompt ?? '').trim();
  const key = `${game.id}::${effectivePrompt.slice(0, 60)}`;
  if (!opts?.force) {
    const existing = activeArtJobs.get(key);
    if (existing) return existing;
  }

  const promise = (async () => {
    const base = apiConfig.sponsorProxyUrl.replace(/\/+$/, '');
    if (!base) throw new Error('未配置 PixVerse 代理地址');

    const fullPrompt = buildKeyArtGenerationPrompt(effectivePrompt, game);
    const resp = await fetch(`${base}/api/pixverse`, {
      method: 'POST',
      headers: sponsorHeaders({
        'Content-Type': 'application/json',
        'X-C2G-Source': 'web-keyart',
        'X-C2G-Game-Id': game.id,
      }),
      body: JSON.stringify({
        mode: 't2v',
        kind: 'image',
        model: 'v6',
        duration: 1,
        quality: '720p',
        aspect_ratio: '9:16',
        prompt: fullPrompt,
        source: 'web-keyart',
        gameId: game.id,
      }),
    });
    await inspectSponsorResponse(resp);
    if (resp.status === 402) throw new PixverseQuotaError();
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new Error(`PixVerse 主视觉提交失败（${resp.status}）${errText ? '：' + errText.slice(0, 120) : ''}`);
    }
    const submitted = (await resp.json()) as {
      ErrCode?: number;
      ErrMsg?: string;
      Resp?: { video_id?: number | string };
      video_id?: number | string;
    };
    if (submitted.ErrCode && submitted.ErrCode !== 0) {
      throw new Error(submitted.ErrMsg || `PixVerse 返回错误码 ${submitted.ErrCode}`);
    }
    const videoId = String(submitted.Resp?.video_id ?? submitted.video_id ?? '').trim();
    if (!videoId) throw new Error('PixVerse 未返回任务 ID');

    const rawVideoUrl = await pollPixverseVideo(base, videoId, 150_000);
    const r2VideoUrl = await rehostPixverseUrlToR2(rawVideoUrl, apiConfig, game.id, 'keyart-seed.mp4');
    const frameBlob = await extractCrispFrameFromVideoUrl(r2VideoUrl, { preferSettled: true });
    const imageUrl = await uploadImageBlobToR2(frameBlob, 'keyart.jpg', apiConfig, game.id);
    return { imageUrl, visualPrompt: effectivePrompt || fullPrompt };
  })().finally(() => {
    activeArtJobs.delete(key);
  });

  activeArtJobs.set(key, promise);
  return promise;
}

/**
 * Submit a PixVerse v6 locked-camera seamless loop (first_frame_img === last_frame_img),
 * poll until ready, and re-host the final .mp4 onto R2 so cloud short links never expire.
 */
export function runIdleLoopJob(
  game: GamePackage,
  apiConfig: ApiConfig,
  opts?: { force?: boolean; sourceImageUrl?: string }
): Promise<string> {
  if (!opts?.force) {
    const existing = activeJobs.get(game.id);
    if (existing) return existing;
  }

  const promise = (async () => {
    const base = apiConfig.sponsorProxyUrl.replace(/\/+$/, '');
    if (!base) throw new Error('未配置 PixVerse 代理地址');

    const sourceImg = opts?.sourceImageUrl || game.stageCompositeUrl || game.portraitUrl;
    if (!sourceImg) throw new Error('当前作品没有可用的动态循环源图');
    const isHttpPortrait = /^https?:\/\//i.test(sourceImg);
    let imagePayload: { image_url?: string; image_base64?: string };
    try {
      const imageBase64 = await portraitToJpegBase64(sourceImg);
      imagePayload = { image_base64: imageBase64 };
    } catch (err) {
      if (err instanceof BlankPortraitError) {
        throw err;
      }
      if (isHttpPortrait) {
        imagePayload = { image_url: sourceImg };
      } else {
        throw err instanceof Error ? err : new Error('立绘编码失败');
      }
    }

    const resp = await fetch(`${base}/api/pixverse`, {
      method: 'POST',
      headers: sponsorHeaders({
        'Content-Type': 'application/json',
        'X-C2G-Source': 'web-idle',
        'X-C2G-Game-Id': game.id,
      }),
      body: JSON.stringify({
        ...imagePayload,
        mode: 'loop',
        loop: true,
        prompt: buildIdleLoopPrompt(game),
        model: 'v6',
        duration: 5,
        quality: '540p',
        source: 'web-idle',
        gameId: game.id,
      }),
    });
    await inspectSponsorResponse(resp);
    if (resp.status === 402) throw new PixverseQuotaError();
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new Error(`PixVerse 请求失败（${resp.status}）${errText ? '：' + errText.slice(0, 120) : ''}`);
    }
    const submitted = (await resp.json()) as {
      ErrCode?: number;
      ErrMsg?: string;
      Resp?: { video_id?: number | string };
      video_id?: number | string;
    };
    if (submitted.ErrCode && submitted.ErrCode !== 0) {
      throw new Error(submitted.ErrMsg || `PixVerse 返回错误码 ${submitted.ErrCode}`);
    }
    const videoId = String(submitted.Resp?.video_id ?? submitted.video_id ?? '').trim();
    if (!videoId) throw new Error('PixVerse 未返回 video_id');

    const rawVideoUrl = await pollPixverseVideo(base, videoId, 150_000);
    return await rehostPixverseUrlToR2(rawVideoUrl, apiConfig, game.id, 'idle-loop.mp4');
  })().finally(() => {
    activeJobs.delete(game.id);
  });

  activeJobs.set(game.id, promise);
  return promise;
}


// ==================== Opening Scene Backdrop & Character-in-Scene Fusion ====================

export function isSceneBackdropCandidate(game: GamePackage): boolean {
  if (game.sourceKind === 'showcase') return false;
  if (game.sourceKind !== 'png') return false;
  const loc0 = game.locations?.[0];
  if (!loc0) return false;
  return !loc0.backdropGenerated;
}

export function buildSceneBackdropPrompt(loc: LocationDef, game: GamePackage): string {
  const base = (loc.backdropPrompt || '').trim();
  if (base.length >= 16) {
    return [
      base,
      'Vertical 9:16 2D anime / semi-realistic painterly background illustration.',
      'Strictly EMPTY environment with NO people, NO characters, NO portraits in the foreground.',
      'Locked static camera, warm cinematic lighting, rich authentic era and cultural details, NO text, NO watermark.',
    ]
      .join(' ')
      .slice(0, 780);
  }
  const desc = [loc.name, loc.description, loc.atmosphere].filter(Boolean).join(', ');
  return [
    `Vertical 9:16 2D anime / semi-realistic painterly background illustration of "${desc || 'story scene'}" for "${game.title}".`,
    'Strictly EMPTY scene background with NO people, NO characters, NO foreground figures.',
    'Authentic architectural and interior details, natural atmospheric lighting, locked static tripod camera, NO text, NO watermark.',
  ]
    .join(' ')
    .slice(0, 780);
}

/**
 * Update ONLY locations[locIndex].backdropUrl (and game.backdropUrl if locIndex === 0).
 * NEVER overwrites game.portraitUrl, game.coverUrl, or game.cast[0].bustUrl!
 */
export function applySceneBackdropToGame(
  game: GamePackage,
  locIndex: number,
  imageUrl: string,
  backdropPrompt?: string
): GamePackage {
  if (!game.locations || locIndex < 0 || locIndex >= game.locations.length) return game;
  const nextLocations = game.locations.map((loc, idx) =>
    idx === locIndex
      ? {
          ...loc,
          backdropUrl: imageUrl,
          backdropGenerated: true,
          ...(backdropPrompt !== undefined ? { backdropPrompt } : {}),
        }
      : loc
  );
  return {
    ...game,
    ...(locIndex === 0 ? { backdropUrl: imageUrl } : {}),
    locations: nextLocations,
  };
}

/**
 * Generate a dedicated 9:16 empty scene backdrop for locations[locIndex] via PixVerse v6
 * (1-second t2v -> R2 rehost -> verified non-blank keyframe -> permanent R2 JPEG).
 */
export function generateSceneBackdrop(
  game: GamePackage,
  locIndex: number,
  apiConfig: ApiConfig,
  customPrompt?: string,
  opts?: { force?: boolean }
): Promise<{ imageUrl: string; backdropPrompt: string }> {
  const loc = game.locations?.[locIndex];
  if (!loc) return Promise.reject(new Error(`未找到第 ${locIndex + 1} 个场景`));
  const effectivePrompt = (customPrompt ?? loc.backdropPrompt ?? '').trim();
  const key = `${game.id}::loc-${locIndex}::${effectivePrompt.slice(0, 60)}`;
  if (!opts?.force) {
    const existing = activeBackdropJobs.get(key);
    if (existing) return existing;
  }

  const promise = (async () => {
    const base = apiConfig.sponsorProxyUrl.replace(/\/+$/, '');
    if (!base) throw new Error('未配置 PixVerse 代理地址');
    const fullPrompt = buildSceneBackdropPrompt(
      { ...loc, backdropPrompt: effectivePrompt || loc.backdropPrompt },
      game
    );
    const resp = await fetch(`${base}/api/pixverse`, {
      method: 'POST',
      headers: sponsorHeaders({
        'Content-Type': 'application/json',
        'X-C2G-Source': 'web-backdrop',
        'X-C2G-Game-Id': game.id,
      }),
      body: JSON.stringify({
        mode: 't2v',
        kind: 'image',
        model: 'v6',
        duration: 1,
        quality: '720p',
        aspect_ratio: '9:16',
        prompt: fullPrompt,
        source: 'web-backdrop',
        gameId: game.id,
      }),
    });
    await inspectSponsorResponse(resp);
    if (resp.status === 402) throw new PixverseQuotaError();
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new Error(`开场场景背景提交失败（${resp.status}）${errText ? '：' + errText.slice(0, 120) : ''}`);
    }
    const submitted = (await resp.json()) as {
      ErrCode?: number;
      ErrMsg?: string;
      Resp?: { video_id?: number | string };
      video_id?: number | string;
    };
    if (submitted.ErrCode && submitted.ErrCode !== 0) {
      throw new Error(submitted.ErrMsg || `PixVerse 返回错误码 ${submitted.ErrCode}`);
    }
    const videoId = String(submitted.Resp?.video_id ?? submitted.video_id ?? '').trim();
    if (!videoId) throw new Error('PixVerse 未返回场景背景任务 ID');

    const rawVideoUrl = await pollPixverseVideo(base, videoId, 150_000);
    const r2VideoUrl = await rehostPixverseUrlToR2(
      rawVideoUrl,
      apiConfig,
      game.id,
      `scene-loc-${locIndex + 1}-seed.mp4`
    );
    const frameBlob = await extractCrispFrameFromVideoUrl(r2VideoUrl);
    const imageUrl = await uploadImageBlobToR2(
      frameBlob,
      `scene-loc-${locIndex + 1}.jpg`,
      apiConfig,
      game.id
    );
    return { imageUrl, backdropPrompt: effectivePrompt || fullPrompt };
  })().finally(() => {
    activeBackdropJobs.delete(key);
  });

  activeBackdropJobs.set(key, promise);
  return promise;
}

/**
 * Separate the character from their original PNG card background and cleanly place them
 * into the generated opening scene backdrop using PixVerse v6 multi-image fusion (1s -> crisp R2 JPEG).
 * Preserves the character's exact 2D anime face, eyes, hair, and outfit while eliminating the card's original background.
 */
export function fuseCharacterIntoScene(
  game: GamePackage,
  portraitUrl: string,
  backdropUrl: string,
  apiConfig: ApiConfig,
  opts?: { force?: boolean }
): Promise<string> {
  const key = `${game.id}::fusion::${backdropUrl.slice(-32)}`;
  if (!opts?.force) {
    const existing = activeFusionJobs.get(key);
    if (existing) return existing;
  }

  const promise = (async () => {
    const base = apiConfig.sponsorProxyUrl.replace(/\/+$/, '');
    if (!base) throw new Error('未配置 PixVerse 代理地址');

    let subjectB64 = '';
    try {
      subjectB64 = await portraitToJpegBase64(portraitUrl);
    } catch (err) {
      if (err instanceof BlankPortraitError) throw err;
    }

    const bodyPayload: Record<string, unknown> = {
      mode: 'fusion',
      kind: 'image',
      model: 'v6',
      duration: 2,
      quality: '720p',
      aspect_ratio: '9:16',
      prompt: [
        'Place @character cleanly inside @scene as the background.',
        'Keep the exact 2D anime face, exact eye color, expression, hair, and outfit of @character completely identical to the reference without altering eye color or facial features, completely removing the original background of @character so @character stands naturally inside @scene with matching environmental lighting.',
        'Sharp crisp 2D anime facial features with both eyes clearly drawn, clean nose and mouth, zero blur, zero melting, zero ghosting, zero distortion, crisp cel-shaded lineart.',
        'Centered waist-up visual-novel character framing, static locked-off tripod camera, zero zoom, zero pan, 2D anime semi-realistic illustration style, no text, no watermark.',
      ].join(' '),
      source: 'web-fusion',
      gameId: game.id,
      background_image_url: backdropUrl,
    };
    if (subjectB64) {
      bodyPayload.subject_image_base64 = subjectB64;
    } else if (/^https?:\/\//i.test(portraitUrl)) {
      bodyPayload.subject_image_url = portraitUrl;
    } else {
      throw new BlankPortraitError('角色立绘无法解码，已阻止场景融合');
    }

    const resp = await fetch(`${base}/api/pixverse`, {
      method: 'POST',
      headers: sponsorHeaders({
        'Content-Type': 'application/json',
        'X-C2G-Source': 'web-fusion',
        'X-C2G-Game-Id': game.id,
      }),
      body: JSON.stringify(bodyPayload),
    });
    await inspectSponsorResponse(resp);
    if (resp.status === 402) throw new PixverseQuotaError();
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new Error(`角色与场景融合失败（${resp.status}）${errText ? '：' + errText.slice(0, 120) : ''}`);
    }
    const submitted = (await resp.json()) as {
      ErrCode?: number;
      ErrMsg?: string;
      Resp?: { video_id?: number | string };
      video_id?: number | string;
    };
    if (submitted.ErrCode && submitted.ErrCode !== 0) {
      throw new Error(submitted.ErrMsg || `PixVerse 返回错误码 ${submitted.ErrCode}`);
    }
    const videoId = String(submitted.Resp?.video_id ?? submitted.video_id ?? '').trim();
    if (!videoId) throw new Error('PixVerse 未返回场景融合任务 ID');

    const rawVideoUrl = await pollPixverseVideo(base, videoId, 150_000);
    const r2VideoUrl = await rehostPixverseUrlToR2(rawVideoUrl, apiConfig, game.id, 'stage-fusion-seed.mp4');
    const frameBlob = await extractCrispFrameFromVideoUrl(r2VideoUrl);
    return await uploadImageBlobToR2(frameBlob, 'stage-composite.jpg', apiConfig, game.id);
  })().finally(() => {
    activeFusionJobs.delete(key);
  });

  activeFusionJobs.set(key, promise);
  return promise;
}

// ==================== Per-Act Opening Comic Scene Illustrations ====================

export function isComicSceneCandidate(game: GamePackage): boolean {
  if (game.sourceKind === 'showcase') return false;
  if (!game.comicIntro || game.comicIntro.length === 0) return false;
  return game.comicIntro.some((p) => !p.imageGenerated && Boolean((p.visualPrompt || p.caption || '').trim()));
}

export function buildComicPanelPrompt(panel: ComicPanel, game: GamePackage, actIndex: number): string {
  const base =
    (panel.visualPrompt || '').trim() ||
    `4:3 cinematic 2D anime semi-realistic story scene illustration for "${game.title}": ${panel.title}. ${panel.caption}`;
  const shotHint =
    actIndex === 0
      ? 'Wide atmospheric establishing scene.'
      : actIndex === 1
        ? 'Expressive medium narrative scene.'
        : 'Dramatic emotional story beat scene.';
  return [
    base,
    shotHint,
    '4:3 horizontal cinematic visual-novel storyboard illustration, high-craft 2D anime / semi-realistic painterly art style.',
    'Faithful environmental storytelling matching the specific act setting, characters, age, props, and mood; NOT a generic repeated character portrait mugshot.',
    'Locked static camera, crisp composition, rich lighting and depth.',
    'Strictly NO text, NO speech bubbles, NO subtitles, NO watermark, NO UI frames, NO Western live-action stock photo look.',
  ]
    .join(' ')
    .slice(0, 780);
}

/**
 * Update ONLY a single comicIntro panel's scene illustration.
 * NEVER overwrites game.portraitUrl, game.coverUrl, game.backdropUrl, or game.cast!
 */
export function applyComicPanelImageToGame(
  game: GamePackage,
  actIndex: number,
  imageUrl: string,
  visualPrompt?: string
): GamePackage {
  if (!game.comicIntro || actIndex < 0 || actIndex >= game.comicIntro.length) return game;
  const nextComic = game.comicIntro.map((panel, idx) =>
    idx === actIndex
      ? {
          ...panel,
          image: imageUrl,
          imageGenerated: true,
          ...(visualPrompt !== undefined ? { visualPrompt } : {}),
        }
      : panel
  );
  return {
    ...game,
    comicIntro: nextComic,
  };
}

/**
 * Generate a dedicated 4:3 scene illustration for one opening comic act via PixVerse v6
 * (1-second t2v -> R2 rehost -> verified non-blank keyframe extraction -> permanent R2 JPEG).
 */
export function generateComicPanelImage(
  game: GamePackage,
  actIndex: number,
  apiConfig: ApiConfig,
  customPrompt?: string,
  opts?: { force?: boolean }
): Promise<{ imageUrl: string; visualPrompt: string }> {
  const panel = game.comicIntro?.[actIndex];
  if (!panel) return Promise.reject(new Error(`未找到第 ${actIndex + 1} 幕漫画数据`));
  const effectivePrompt = (customPrompt ?? panel.visualPrompt ?? '').trim();
  const key = `${game.id}::act-${actIndex}::${effectivePrompt.slice(0, 60)}`;
  if (!opts?.force) {
    const existing = activeComicPanelJobs.get(key);
    if (existing) return existing;
  }

  const promise = (async () => {
    const base = apiConfig.sponsorProxyUrl.replace(/\/+$/, '');
    if (!base) throw new Error('未配置 PixVerse 代理地址');

    const fullPrompt = buildComicPanelPrompt(
      { ...panel, visualPrompt: effectivePrompt || panel.visualPrompt },
      game,
      actIndex
    );
    const resp = await fetch(`${base}/api/pixverse`, {
      method: 'POST',
      headers: sponsorHeaders({
        'Content-Type': 'application/json',
        'X-C2G-Source': 'web-comic',
        'X-C2G-Game-Id': game.id,
      }),
      body: JSON.stringify({
        mode: 't2v',
        kind: 'image',
        model: 'v6',
        duration: 1,
        quality: '720p',
        aspect_ratio: '4:3',
        prompt: fullPrompt,
        source: 'web-comic',
        gameId: game.id,
      }),
    });
    await inspectSponsorResponse(resp);
    if (resp.status === 402) throw new PixverseQuotaError();
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new Error(`第 ${actIndex + 1} 幕场景提交失败（${resp.status}）${errText ? '：' + errText.slice(0, 120) : ''}`);
    }
    const submitted = (await resp.json()) as {
      ErrCode?: number;
      ErrMsg?: string;
      Resp?: { video_id?: number | string };
      video_id?: number | string;
    };
    if (submitted.ErrCode && submitted.ErrCode !== 0) {
      throw new Error(submitted.ErrMsg || `PixVerse 返回错误码 ${submitted.ErrCode}`);
    }
    const videoId = String(submitted.Resp?.video_id ?? submitted.video_id ?? '').trim();
    if (!videoId) throw new Error('PixVerse 未返回分幕任务 ID');

    const rawVideoUrl = await pollPixverseVideo(base, videoId, 150_000);
    const r2VideoUrl = await rehostPixverseUrlToR2(
      rawVideoUrl,
      apiConfig,
      game.id,
      `comic-act-${actIndex + 1}-seed.mp4`
    );
    const frameBlob = await extractCrispFrameFromVideoUrl(r2VideoUrl);
    const imageUrl = await uploadImageBlobToR2(
      frameBlob,
      `comic-act-${actIndex + 1}.jpg`,
      apiConfig,
      game.id
    );
    return { imageUrl, visualPrompt: effectivePrompt || fullPrompt };
  })().finally(() => {
    activeComicPanelJobs.delete(key);
  });

  activeComicPanelJobs.set(key, promise);
  return promise;
}

/**
 * Generate dedicated 4:3 scene illustrations for all ungenerated comicIntro acts in parallel,
 * invoking onPanelReady as each act completes.
 */
export async function generateComicActImages(
  game: GamePackage,
  apiConfig: ApiConfig,
  onPanelReady: (actIndex: number, imageUrl: string, visualPrompt: string) => void | Promise<void>,
  onPanelError?: (actIndex: number, err: unknown) => void
): Promise<void> {
  const panels = game.comicIntro || [];
  const targets = panels
    .map((p, idx) => ({ p, idx }))
    .filter(({ p }) => !p.imageGenerated && Boolean((p.visualPrompt || p.caption || '').trim()));
  if (targets.length === 0) return;

  await Promise.allSettled(
    targets.map(async ({ idx }) => {
      try {
        const res = await generateComicPanelImage(game, idx, apiConfig);
        await onPanelReady(idx, res.imageUrl, res.visualPrompt);
      } catch (err) {
        onPanelError?.(idx, err);
      }
    })
  );
}
