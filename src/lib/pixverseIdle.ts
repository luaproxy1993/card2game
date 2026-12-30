import { inspectSponsorResponse, sponsorHeaders } from './usageLedger';
import type { ApiConfig, GamePackage } from '../types';

export type IdleLoopPhase = 'idle' | 'generating' | 'ready' | 'failed' | 'quota';

export interface IdleLoopState {
  gameId: string;
  phase: IdleLoopPhase;
  message?: string;
  videoUrl?: string;
}

const JOB_PREFIX = 'c2g:pixverse-idle:';
const POLL_INTERVAL_MS = 4000;
const POLL_TIMEOUT_MS = 180000;

interface StoredJob {
  videoId: string;
  startedAt: number;
}

function readJob(gameId: string): StoredJob | null {
  try {
    const raw = localStorage.getItem(JOB_PREFIX + gameId);
    if (!raw) return null;
    const job = JSON.parse(raw) as StoredJob;
    return job && job.videoId ? job : null;
  } catch {
    return null;
  }
}

function writeJob(gameId: string, job: StoredJob | null) {
  try {
    if (job) localStorage.setItem(JOB_PREFIX + gameId, JSON.stringify(job));
    else localStorage.removeItem(JOB_PREFIX + gameId);
  } catch {
    // ignore
  }
}

function hasAnyLoop(game: GamePackage): boolean {
  if (game.pixverseVideoUrl) return true;
  if (game.cast?.some((c) => c.idleLoopUrl)) return true;
  if (game.locations?.some((l) => l.idleLoopUrl || l.splatUrl)) return true;
  return false;
}

/** User-created / imported games only; never built-in showcases or games that already have loops. */
export function isIdleLoopCandidate(game: GamePackage): boolean {
  if (!game || game.sourceKind === 'showcase') return false;
  if (!game.portraitUrl) return false;
  return !hasAnyLoop(game);
}

export function canUsePixverse(apiConfig: ApiConfig): boolean {
  if (apiConfig.mode === 'offline') return false;
  return Boolean(apiConfig.sponsorProxyUrl.trim());
}

function clip(text: string | undefined, n: number): string {
  return (text || '').replace(/\s+/g, ' ').trim().slice(0, n);
}

/** Personality-fitting subtle idle motion, locked camera, loop-friendly. */
export function buildIdleLoopPrompt(game: GamePackage): string {
  const src = game.cardSource;
  const persona = clip(src?.personality || game.speechStyle, 160);
  const role = clip(game.characterRole, 40);
  const world = clip(src?.scenario || game.worldSummary, 120);
  const name = clip(game.characterName, 30) || 'the character';
  const hint = `${persona} ${role} ${world}`.toLowerCase();

  let motion =
    'one natural blink, a very slight change of expression, gentle breathing barely lifting the shoulders, a few strands of hair and the fabric swaying softly';
  if (/冷|傲|高冷|冷漠|cold|aloof|stoic|严肃|stern/.test(hint)) {
    motion = 'one slow blink, eyes narrowing slightly and then relaxing, a faint breath, hair barely stirring';
  } else if (/活泼|开朗|元气|俏皮|cheerful|playful|lively| energetic/.test(hint)) {
    motion = 'a bright blink, a tiny playful change of expression, a quick little smile that settles back, hair bouncing lightly';
  } else if (/温柔|温和|gentle|kind|warm|治愈/.test(hint)) {
    motion = 'a gentle blink, a soft warm smile forming slowly and easing back, hair swaying lightly as if in a faint breeze';
  } else if (/神秘|阴郁|暗|mysterious|dark|gothic/.test(hint)) {
    motion = 'a slow deliberate blink, a faint light flicker across the face, hair and fabric stirring softly';
  } else if (/怯|害羞|shy|nervous|胆小/.test(hint)) {
    motion = 'a shy blink, eyes glancing down briefly and back up, sleeves shifting slightly, hair moving gently';
  }

  const prompt =
    `Seamless idle animation loop of ${name}${role ? `, ${role}` : ''}, starting and ending on this exact image. ` +
    `Locked static tripod camera: zero camera movement, no zoom in or out, no pan, no tilt, no dolly, no push-in, no reframing. ` +
    `${name} remains completely stationary in the exact same position, scale and framing as the source image: ` +
    `does not walk forward, does not step closer, does not move toward the camera, does not turn away, does not change pose or leave the frame. ` +
    `Only subtle seamless idle micro-motions: ${motion}, soft ambient light shimmer in the background. ` +
    `${persona ? `Mood: ${persona}. ` : ''}` +
    `Same art style and background as the source image, no scene change, no cuts. ` +
    `The last frame must match the first frame exactly.`;
  return prompt.slice(0, 780);
}

async function portraitToUploadDataUrl(portraitUrl: string): Promise<{ image_base64?: string; image_url?: string }> {
  if (/^https?:\/\//i.test(portraitUrl)) return { image_url: portraitUrl };
  if (!portraitUrl.startsWith('data:image/')) {
    // Relative asset path: fetch and inline.
    const resp = await fetch(portraitUrl);
    if (!resp.ok) throw new Error('立绘读取失败');
    const blob = await resp.blob();
    portraitUrl = await new Promise<string>((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result));
      fr.onerror = () => reject(new Error('立绘读取失败'));
      fr.readAsDataURL(blob);
    });
  }
  // Re-encode to JPEG so PixVerse always receives a supported format (png/jpeg),
  // even when the browser stored the portrait as WebP.
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => reject(new Error('decode'));
      im.src = portraitUrl;
    });
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (w && h) {
      const scale = Math.min(1, 1280 / Math.max(w, h));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const jpeg = canvas.toDataURL('image/jpeg', 0.92);
        if (jpeg.startsWith('data:image/jpeg')) return { image_base64: jpeg };
      }
    }
  } catch {
    // fall through to original data
  }
  return { image_base64: portraitUrl };
}

export class PixverseQuotaError extends Error {}

async function submitIdleJob(game: GamePackage, apiConfig: ApiConfig, portraitUrl: string): Promise<string> {
  const proxy = apiConfig.sponsorProxyUrl.trim().replace(/\/+$/, '');
  const image = await portraitToUploadDataUrl(portraitUrl);
  const resp = await fetch(proxy + '/api/pixverse', {
    method: 'POST',
    headers: sponsorHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      prompt: buildIdleLoopPrompt(game),
      ...image,
      duration: 5,
      model: 'v6',
      quality: '540p',
      // First + last keyframe = the same portrait (PixVerse transition) for a locked-camera seamless loop.
      loop: true,
      mode: 'transition',
      source: 'web',
      gameId: game.id || '',
    }),
  });
  await inspectSponsorResponse(resp);
  const text = await resp.text();
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // ignore
  }
  if (resp.status === 402 || resp.status === 429) {
    throw new PixverseQuotaError('PixVerse 体验额度已用完，暂时保留静态立绘');
  }
  if (!resp.ok) {
    const msg = typeof data.error === 'string' ? data.error : `HTTP ${resp.status}`;
    if (data.error === 'GLOBAL_DAILY_CAP_REACHED') throw new PixverseQuotaError('今日 PixVerse 全站额度已达上限，暂时保留静态立绘');
    throw new Error(`PixVerse 提交失败：${msg}`);
  }
  if (data.ErrCode != null && Number(data.ErrCode) !== 0) {
    throw new Error(`PixVerse 提交失败：${String(data.ErrMsg || data.ErrCode)}`);
  }
  const respObj = (data.Resp && typeof data.Resp === 'object' ? data.Resp : {}) as Record<string, unknown>;
  const videoId = respObj.video_id ?? data.video_id;
  if (videoId == null || videoId === '') throw new Error('PixVerse 未返回任务 ID');
  return String(videoId);
}

async function pollIdleJob(videoId: string, apiConfig: ApiConfig, startedAt: number): Promise<string> {
  const proxy = apiConfig.sponsorProxyUrl.trim().replace(/\/+$/, '');
  while (Date.now() - startedAt < POLL_TIMEOUT_MS) {
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
    let data: Record<string, unknown> = {};
    try {
      const resp = await fetch(`${proxy}/api/pixverse/status/${encodeURIComponent(videoId)}`, { cache: 'no-store' });
      if (!resp.ok) continue;
      data = (await resp.json()) as Record<string, unknown>;
    } catch {
      continue;
    }
    const status = Number(data.status);
    const url = typeof data.video_url === 'string' ? data.video_url : '';
    if (status === 1 && url) return url;
    if (status === 7) throw new Error('PixVerse 内容审核未通过，保留静态立绘');
    if (status === 8) throw new Error('PixVerse 生成失败，保留静态立绘');
  }
  throw new Error('PixVerse 生成超时，可稍后在菜单里重试');
}

const inflight = new Map<string, Promise<string>>();

/**
 * Start (or resume) one PixVerse i2v idle loop for a game. Deduplicated per game id,
 * and a submitted job is remembered locally so reloads resume polling instead of paying again.
 */
export function runIdleLoopJob(
  game: GamePackage,
  apiConfig: ApiConfig,
  opts: { force?: boolean; portraitUrl?: string } = {}
): Promise<string> {
  const existing = inflight.get(game.id);
  if (existing) return existing;
  const task = (async () => {
    let job = opts.force ? null : readJob(game.id);
    if (job && Date.now() - job.startedAt > 30 * 60000) job = null;
    if (!job) {
      const portrait = opts.portraitUrl || game.portraitUrl;
      const videoId = await submitIdleJob(game, apiConfig, portrait);
      job = { videoId, startedAt: Date.now() };
      writeJob(game.id, job);
    }
    try {
      const url = await pollIdleJob(job.videoId, apiConfig, Math.min(job.startedAt, Date.now()));
      writeJob(game.id, null);
      return url;
    } catch (err) {
      // Keep the job record only for timeouts so a retry resumes the same paid job.
      if (!(err instanceof Error && /超时/.test(err.message))) writeJob(game.id, null);
      throw err;
    }
  })().finally(() => {
    inflight.delete(game.id);
  });
  inflight.set(game.id, task);
  return task;
}

export function hasPendingIdleJob(gameId: string): boolean {
  return Boolean(inflight.get(gameId) || readJob(gameId));
}
