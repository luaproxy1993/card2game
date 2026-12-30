import type { ApiConfig, GamePackage } from '../types';
import { sponsorHeaders } from './usageLedger';

export interface CloudPublishResult {
  id: string;
  editToken: string;
  playUrl: string;
  studioUrl: string;
  game: GamePackage;
}

function dataUrlToBlob(dataUrl: string): { blob: Blob; ext: string } | null {
  const m = dataUrl.match(/^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i);
  if (!m) return null;
  const mime = m[1].toLowerCase();
  const binary = atob(m[2]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const ext = mime.includes('jpeg') || mime.includes('jpg') ? 'jpg' : mime.includes('webp') ? 'webp' : 'png';
  return { blob: new Blob([bytes], { type: mime }), ext };
}

/**
 * Upload a data-URL portrait once to Cloudflare R2 (/api/assets) so the published
 * GamePackage JSON stays tiny (<100 KB), never hits the 1.5 MB KV limit, and
 * keeps comicIntro / portraitUrl alive on both cloud links and #c2g= share links.
 */
async function uploadDataUrlToR2(
  dataUrl: string,
  gameId: string,
  proxyBase: string
): Promise<string | null> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return null;
  const decoded = dataUrlToBlob(dataUrl);
  if (!decoded || decoded.blob.size < 256) return null;
  try {
    const resp = await fetch(`${proxyBase}/api/assets`, {
      method: 'POST',
      headers: sponsorHeaders({
        'Content-Type': decoded.blob.type,
        'X-Filename': `portrait.${decoded.ext}`,
        'X-Game-Id': gameId || 'shared',
      }),
      body: decoded.blob,
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as { url?: string };
    return data.url && /^https?:\/\//i.test(data.url) ? data.url : null;
  } catch {
    return null;
  }
}

export function replacePortraitUrlInGame(game: GamePackage, oldUrl: string, newUrl: string): GamePackage {
  if (!oldUrl || !newUrl || oldUrl === newUrl) return game;
  return {
    ...game,
    portraitUrl: game.portraitUrl === oldUrl ? newUrl : game.portraitUrl,
    coverUrl: game.coverUrl === oldUrl ? newUrl : game.coverUrl,
    cast: (game.cast || []).map((c) => (c.bustUrl === oldUrl ? { ...c, bustUrl: newUrl } : c)),
    comicIntro: game.comicIntro?.map((p) => (p.image === oldUrl || !p.image ? { ...p, image: newUrl } : p)),
  };
}

export async function ensurePortraitHostedOnR2(
  game: GamePackage,
  apiConfig: ApiConfig
): Promise<GamePackage> {
  const proxy = apiConfig.sponsorProxyUrl.trim().replace(/\/+$/, '');
  if (!proxy || !game.portraitUrl || !game.portraitUrl.startsWith('data:image/')) {
    return game;
  }
  const r2Url = await uploadDataUrlToR2(game.portraitUrl, game.id, proxy);
  return r2Url ? replacePortraitUrlInGame(game, game.portraitUrl, r2Url) : game;
}

export async function publishGameToCloud(
  game: GamePackage,
  apiConfig: ApiConfig
): Promise<CloudPublishResult | null> {
  const proxy = apiConfig.sponsorProxyUrl.trim().replace(/\/+$/, '');
  if (!proxy) return null;

  let payloadGame = game;
  if (game.portraitUrl && game.portraitUrl.startsWith('data:image/')) {
    const r2Url = await uploadDataUrlToR2(game.portraitUrl, game.id, proxy);
    if (r2Url) {
      payloadGame = replacePortraitUrlInGame(game, game.portraitUrl, r2Url);
    }
  }

  const endpoint = proxy + '/api/games';
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payloadGame),
  });
  if (!resp.ok) return null;
  const data = (await resp.json()) as { id?: string; editToken?: string };
  if (!data.id || !data.editToken) return null;

  const base = window.location.origin + window.location.pathname;
  return {
    id: data.id,
    editToken: data.editToken,
    playUrl: `${base}?g=${encodeURIComponent(data.id)}`,
    studioUrl: `${base}?studio=${encodeURIComponent(data.id)}&token=${encodeURIComponent(data.editToken)}`,
    game: payloadGame,
  };
}

export async function fetchGameFromCloud(
  id: string,
  apiConfig: ApiConfig
): Promise<GamePackage | null> {
  const proxy = apiConfig.sponsorProxyUrl.trim();
  if (!proxy) return null;
  const endpoint = `${proxy.replace(/\/+$/, '')}/api/games/${encodeURIComponent(id)}`;
  const resp = await fetch(endpoint);
  if (!resp.ok) return null;
  const data = (await resp.json()) as { game?: GamePackage };
  return data.game || null;
}

export async function updateGameInCloud(
  id: string,
  editToken: string,
  game: GamePackage,
  apiConfig: ApiConfig
): Promise<boolean> {
  const proxy = apiConfig.sponsorProxyUrl.trim().replace(/\/+$/, '');
  if (!proxy || !editToken) return false;
  let payloadGame = game;
  if (game.portraitUrl && game.portraitUrl.startsWith('data:image/')) {
    const r2Url = await uploadDataUrlToR2(game.portraitUrl, game.id, proxy);
    if (r2Url) {
      payloadGame = replacePortraitUrlInGame(game, game.portraitUrl, r2Url);
    }
  }
  const endpoint = `${proxy}/api/games/${encodeURIComponent(id)}`;
  const resp = await fetch(endpoint, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      'X-Edit-Token': editToken,
    },
    body: JSON.stringify(payloadGame),
  });
  return resp.ok;
}
