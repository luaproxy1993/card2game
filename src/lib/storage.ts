import type { ApiConfig, GamePackage, SaveSlot } from '../types';
import { migrateHogwartsAssets } from './hogwartsMigration';

const SAVES_KEY = 'card2game_saves_v2';
const USER_GAMES_KEY = 'card2game_user_games_v2';
const API_CONFIG_KEY = 'card2game_api_config_v1';

function readEnvProxyUrl(): string {
  return (
    (import.meta as unknown as { env?: Record<string, string | undefined> }).env
      ?.VITE_SPONSOR_PROXY_URL || 'https://card2game.pages.dev'
  ).trim() || 'https://card2game.pages.dev';
}

export function getDefaultApiConfig(): ApiConfig {
  const envProxy = readEnvProxyUrl();
  return {
    mode: 'sponsor',
    sponsorProxyUrl: envProxy,
    baseUrl: 'https://api.deepseek.com',
    apiKey: '',
    model: 'deepseek-chat',
  };
}

export function loadApiConfig(): ApiConfig {
  const defaults = getDefaultApiConfig();
  const envProxy = defaults.sponsorProxyUrl;
  try {
    const raw = localStorage.getItem(API_CONFIG_KEY);
    if (!raw) return defaults;
    const saved = JSON.parse(raw) as Partial<ApiConfig>;
    const merged: ApiConfig = { ...defaults, ...saved };
    if (!envProxy) return merged;

    // Visitors who saved their own key keep it.
    const hasOwnKey = merged.mode === 'byok' && Boolean((merged.apiKey || '').trim());
    if (hasOwnKey) return merged;

    // Older builds defaulted to offline. Migrate those settings once to the sponsor proxy.
    // Offline choices saved after this migration remain respected.
    const savedProxy = (saved.sponsorProxyUrl || '').trim();
    const legacyOfflineDefault =
      (saved.mode === 'offline' || saved.mode === undefined) &&
      !(saved as { sponsorDefaultV2?: boolean }).sponsorDefaultV2;
    const sponsorWithoutProxy = saved.mode === 'sponsor' && !savedProxy;
    const byokWithoutKey = saved.mode === 'byok' && !savedProxy;

    if (legacyOfflineDefault || sponsorWithoutProxy || byokWithoutKey) {
      const upgraded: ApiConfig = {
        ...merged,
        mode: 'sponsor',
        sponsorProxyUrl: envProxy,
      };
      try {
        localStorage.setItem(API_CONFIG_KEY, JSON.stringify(upgraded));
      } catch {
        // ignore quota errors
      }
      return upgraded;
    }
    return merged;
  } catch {
    return defaults;
  }
}

export function saveApiConfig(config: ApiConfig): void {
  // Remember an explicit 离线示范模式 choice so the auto-upgrade above does not override it later.
  const record = { ...config, offlineChosen: config.mode === 'offline', sponsorDefaultV2: true };
  localStorage.setItem(API_CONFIG_KEY, JSON.stringify(record));
}

export function loadUserGames(): GamePackage[] {
  try {
    const raw = localStorage.getItem(USER_GAMES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as GamePackage[];
    return Array.isArray(parsed) ? parsed.map(migrateHogwartsAssets) : [];
  } catch {
    return [];
  }
}

export function upsertUserGame(game: GamePackage): GamePackage[] {
  const existing = loadUserGames();
  const idx = existing.findIndex((g) => g.id === game.id);
  const next = idx >= 0 ? existing.map((g, i) => (i === idx ? game : g)) : [game, ...existing].slice(0, 20);
  try {
    localStorage.setItem(USER_GAMES_KEY, JSON.stringify(next));
  } catch {
    // quota fallback
  }
  return next;
}

export function loadSaveSlots(): SaveSlot[] {
  try {
    const raw = localStorage.getItem(SAVES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SaveSlot[];
    return Array.isArray(parsed) ? parsed.map((slot) => ({ ...slot, snapshot: migrateHogwartsAssets(slot.snapshot) })).sort((a, b) => b.savedAt - a.savedAt) : [];
  } catch {
    return [];
  }
}

export function saveToSlot(game: GamePackage, customName?: string, overwriteId?: string): SaveSlot[] {
  const slots = loadSaveSlots();
  const loc =
    game.locations.find((l) => l.id === game.currentLocationId)?.name ||
    game.locations[0]?.name ||
    '未知地点';
  const statSummary = game.stats.slice(0, 3).map((s) => `${s.label} ${s.value}`).join(' · ');
  const now = Date.now();
  const slot: SaveSlot = {
    id: overwriteId || `slot-${now.toString(36)}`,
    name: customName?.trim() || `${game.title} · 回合 ${game.turn}`,
    savedAt: now,
    gameId: game.id,
    title: game.title,
    characterName: game.characterName,
    turn: game.turn,
    locationName: loc,
    statSummary,
    snapshot: structuredClone(game),
  };
  const next = overwriteId
    ? slots.map((s) => (s.id === overwriteId ? slot : s))
    : [slot, ...slots].slice(0, 24);
  localStorage.setItem(SAVES_KEY, JSON.stringify(next));
  return next;
}

export function deleteSaveSlot(slotId: string): SaveSlot[] {
  const next = loadSaveSlots().filter((s) => s.id !== slotId);
  localStorage.setItem(SAVES_KEY, JSON.stringify(next));
  return next;
}

export function downloadTextFile(filename: string, content: string, mime = 'application/json'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function gzipBytes(input: Uint8Array): Promise<Uint8Array> {
  const safeCopy = new Uint8Array(input.byteLength);
  safeCopy.set(input);
  const stream = new Blob([safeCopy]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function gunzipBytes(input: Uint8Array): Promise<Uint8Array> {
  const safeCopy = new Uint8Array(input.byteLength);
  safeCopy.set(input);
  const stream = new Blob([safeCopy]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function encodeGameToShareHash(
  game: GamePackage
): Promise<{ hash: string; strippedImage: boolean; byteLength: number }> {
  let strippedImage = false;
  const compact: Partial<GamePackage> = {
    id: game.id,
    title: game.title,
    subtitle: game.subtitle,
    sourceLabel: game.sourceLabel,
    shellMode: game.shellMode,
    hudTheme: game.hudTheme,
    characterName: game.characterName,
    characterRole: game.characterRole,
    activeCastId: game.activeCastId,
    worldSummary: game.worldSummary.slice(0, 700),
    speechStyle: game.speechStyle.slice(0, 260),
    systemPrompt: game.systemPrompt.slice(0, 1000),
    turn: game.turn,
    timeLabel: game.timeLabel,
    objective: game.objective,
    currentLocationId: game.currentLocationId,
    locations: game.locations.slice(0, 8).map((l) => ({
      id: l.id,
      name: l.name,
      description: l.description.slice(0, 120),
      atmosphere: l.atmosphere,
      backdropUrl: l.backdropUrl && !l.backdropUrl.startsWith('data:') ? l.backdropUrl : undefined,
    })),
    cast: game.cast.slice(0, 6).map((c) => ({
      id: c.id,
      name: c.name,
      role: c.role,
      personality: c.personality.slice(0, 120),
      bustUrl: c.bustUrl && !c.bustUrl.startsWith('data:') ? c.bustUrl : '',
      homeScene: c.homeScene,
    })),
    stats: game.stats,
    statusTags: game.statusTags,
    inventory: game.inventory,
    currentNarration: game.currentNarration,
    currentSpeaker: game.currentSpeaker,
    currentSpeech: game.currentSpeech,
    choices: game.choices,
    comicIntro: game.comicIntro?.slice(0, 3).map((p) => ({
      act: p.act,
      title: p.title,
      caption: p.caption,
      image: p.image && !p.image.startsWith('data:') ? p.image : undefined,
      framing: p.framing,
    })),
    log: game.log.slice(-5),
  };

  if (game.portraitUrl && game.portraitUrl.startsWith('data:') && game.portraitUrl.length > 8000) {
    strippedImage = true;
  } else {
    compact.portraitUrl = game.portraitUrl;
    compact.coverUrl = game.coverUrl;
    compact.backdropUrl = game.backdropUrl;
  }

  const jsonBytes = new TextEncoder().encode(JSON.stringify(compact));
  let payload = '';
  if (typeof CompressionStream !== 'undefined') {
    const gz = await gzipBytes(jsonBytes);
    payload = 'gz.' + bytesToBase64Url(gz);
  } else {
    payload = 'raw.' + bytesToBase64Url(jsonBytes);
  }

  return { hash: `#c2g=${payload}`, strippedImage, byteLength: payload.length };
}

export async function decodeGameFromShareHash(hash: string): Promise<Partial<GamePackage> | null> {
  if (!hash || !hash.startsWith('#c2g=')) return null;
  const payload = hash.slice(5);
  try {
    if (payload.startsWith('gz.') && typeof DecompressionStream !== 'undefined') {
      const raw = await gunzipBytes(base64UrlToBytes(payload.slice(3)));
      return JSON.parse(new TextDecoder().decode(raw)) as Partial<GamePackage>;
    }
    if (payload.startsWith('raw.')) {
      return JSON.parse(new TextDecoder().decode(base64UrlToBytes(payload.slice(4)))) as Partial<GamePackage>;
    }
    return null;
  } catch {
    return null;
  }
}
