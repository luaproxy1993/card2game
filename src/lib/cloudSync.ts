import type { ApiConfig, GamePackage } from '../types';

export interface CloudPublishResult {
  id: string;
  editToken: string;
  playUrl: string;
  studioUrl: string;
}

export async function publishGameToCloud(
  game: GamePackage,
  apiConfig: ApiConfig
): Promise<CloudPublishResult | null> {
  const proxy = apiConfig.sponsorProxyUrl.trim();
  if (!proxy) return null;

  const endpoint = proxy.replace(/\/+$/, '') + '/api/games';
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(game),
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
  const proxy = apiConfig.sponsorProxyUrl.trim();
  if (!proxy || !editToken) return false;
  const endpoint = `${proxy.replace(/\/+$/, '')}/api/games/${encodeURIComponent(id)}`;
  const resp = await fetch(endpoint, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      'X-Edit-Token': editToken,
    },
    body: JSON.stringify(game),
  });
  return resp.ok;
}
