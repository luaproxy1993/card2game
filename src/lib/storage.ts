import type { ApiConfig, GamePackage, SaveSlot } from '../types';

const SAVES_KEY = 'card2game_saves_v1';
const API_CONFIG_KEY = 'card2game_api_config_v1';

export function getDefaultApiConfig(): ApiConfig {
  const envProxy =
    (import.meta as unknown as { env?: Record<string, string | undefined> }).env
      ?.VITE_SPONSOR_PROXY_URL || '';
  return {
    mode: envProxy ? 'sponsor' : 'offline',
    sponsorProxyUrl: envProxy,
    baseUrl: 'https://api.deepseek.com',
    apiKey: '',
    model: 'deepseek-chat',
  };
}

export function loadApiConfig(): ApiConfig {
  const defaults = getDefaultApiConfig();
  try {
    const raw = localStorage.getItem(API_CONFIG_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<ApiConfig>;
    return {
      ...defaults,
      ...parsed,
    };
  } catch {
    return defaults;
  }
}

export function saveApiConfig(config: ApiConfig): void {
  localStorage.setItem(API_CONFIG_KEY, JSON.stringify(config));
}

export function loadSaveSlots(): SaveSlot[] {
  try {
    const raw = localStorage.getItem(SAVES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SaveSlot[];
    return Array.isArray(parsed) ? parsed.sort((a, b) => b.savedAt - a.savedAt) : [];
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
  const statSummary = game.stats.map((s) => `${s.label} ${s.value}`).join(' · ');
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
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function gzipBytes(input: Uint8Array): Promise<Uint8Array> {
  const safeCopy = new Uint8Array(input.byteLength);
  safeCopy.set(input);
  const stream = new Blob([safeCopy]).stream().pipeThrough(new CompressionStream('gzip'));
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

async function gunzipBytes(input: Uint8Array): Promise<Uint8Array> {
  const safeCopy = new Uint8Array(input.byteLength);
  safeCopy.set(input);
  const stream = new Blob([safeCopy]).stream().pipeThrough(new DecompressionStream('gzip'));
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

/**
 * Encodes a compact game blueprint into #c2g=... URL hash.
 * Strips large base64 images (> 8KB) so the link stays shareable on mobile/WeChat/Xiaohongshu.
 */
export async function encodeGameToShareHash(
  game: GamePackage
): Promise<{ hash: string; strippedImage: boolean; byteLength: number }> {
  let strippedImage = false;
  const compact: Partial<GamePackage> = {
    id: game.id,
    title: game.title,
    subtitle: game.subtitle,
    shellMode: game.shellMode,
    theme: game.theme,
    characterName: game.characterName,
    characterRole: game.characterRole,
    worldSummary: game.worldSummary.slice(0, 900),
    speechStyle: game.speechStyle.slice(0, 300),
    systemPrompt: game.systemPrompt.slice(0, 1200),
    turn: game.turn,
    timeLabel: game.timeLabel,
    objective: game.objective,
    currentLocationId: game.currentLocationId,
    locations: game.locations.map((l) => ({
      id: l.id,
      name: l.name,
      description: l.description,
      atmosphere: l.atmosphere,
    })),
    stats: game.stats,
    inventory: game.inventory,
    currentNarration: game.currentNarration,
    currentSpeaker: game.currentSpeaker,
    currentSpeech: game.currentSpeech,
    choices: game.choices,
    history: game.history.slice(-6),
  };

  if (game.portraitUrl && game.portraitUrl.length <= 8000) {
    compact.portraitUrl = game.portraitUrl;
  } else if (game.portraitUrl) {
    strippedImage = true;
  }

  const jsonBytes = new TextEncoder().encode(JSON.stringify(compact));
  let payload = '';
  if (typeof CompressionStream !== 'undefined') {
    const gz = await gzipBytes(jsonBytes);
    payload = 'gz.' + bytesToBase64Url(gz);
  } else {
    payload = 'raw.' + bytesToBase64Url(jsonBytes);
  }

  return {
    hash: `#c2g=${payload}`,
    strippedImage,
    byteLength: payload.length,
  };
}

export async function decodeGameFromShareHash(hash: string): Promise<Partial<GamePackage> | null> {
  if (!hash || !hash.startsWith('#c2g=')) return null;
  const payload = hash.slice(5);
  try {
    if (payload.startsWith('gz.') && typeof DecompressionStream !== 'undefined') {
      const bytes = base64UrlToBytes(payload.slice(3));
      const raw = await gunzipBytes(bytes);
      return JSON.parse(new TextDecoder().decode(raw)) as Partial<GamePackage>;
    }
    if (payload.startsWith('raw.')) {
      const bytes = base64UrlToBytes(payload.slice(4));
      return JSON.parse(new TextDecoder().decode(bytes)) as Partial<GamePackage>;
    }
    return null;
  } catch {
    return null;
  }
}
