import type { GamePackage, LogEntry, SaveSlot, StatDef } from '../types';
import { migrateHogwartsAssets } from './hogwartsMigration';

/**
 * Local-first storage (IndexedDB `card2game_local_v1`).
 * - works: player-created / imported GamePackages (「我的作品」)
 * - saves: lightweight play-progress snapshots keyed by gameId
 * Existing localStorage games & save slots are migrated on first load.
 */

const DB_NAME = 'card2game_local_v1';
const DB_VERSION = 1;
const WORKS = 'works';
const SAVES = 'saves';
const LEGACY_USER_GAMES_KEY = 'card2game_user_games_v2';
const LEGACY_SAVES_KEY = 'card2game_saves_v2';
const MIGRATION_FLAG = 'card2game_idb_migrated_v1';
const CLIENT_ID_KEY = 'card2game_client_id_v1';

export interface LocalWork {
  id: string;
  game: GamePackage;
  createdAt: number;
  updatedAt: number;
  lastPlayedAt?: number;
  cloudId?: string;
  editToken?: string;
  origin?: 'created' | 'imported' | 'edited' | 'migrated';
}

export interface PlaySaveState {
  gameId: string;
  title?: string;
  /** Dialogue log (messages / turns). */
  messages: LogEntry[];
  stats: StatDef[];
  currentLocationId: string;
  turnCount: number;
  updatedAt: number;
  /** Full playable snapshot so progress can be restored exactly. */
  snapshot: GamePackage;
}

export const SAVE_FILE_FORMAT = 'card2game-save-v1';

export interface SaveFile {
  format: typeof SAVE_FILE_FORMAT;
  version: 1;
  exportedAt: string;
  game: GamePackage;
  save?: PlaySaveState;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(WORKS)) db.createObjectStore(WORKS, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(SAVES)) db.createObjectStore(SAVES, { keyPath: 'gameId' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
  dbPromise.catch(() => {
    dbPromise = null;
  });
  return dbPromise;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function getAll<T>(store: string): Promise<T[]> {
  const db = await openDb();
  return reqToPromise(db.transaction(store, 'readonly').objectStore(store).getAll() as IDBRequest<T[]>);
}

async function getOne<T>(store: string, key: string): Promise<T | undefined> {
  const db = await openDb();
  return reqToPromise(db.transaction(store, 'readonly').objectStore(store).get(key) as IDBRequest<T | undefined>);
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

async function putOne(store: string, value: unknown): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).put(value);
  await txDone(tx);
}

async function deleteOne(store: string, key: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).delete(key);
  await txDone(tx);
}

export function snapshotToSave(game: GamePackage): PlaySaveState {
  return {
    gameId: game.id,
    title: game.title,
    messages: structuredClone(game.log || []),
    stats: structuredClone(game.stats || []),
    currentLocationId: game.currentLocationId,
    turnCount: game.turn || 0,
    updatedAt: Date.now(),
    snapshot: structuredClone(game),
  };
}

function readLegacy<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as T[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Move legacy localStorage user games and save slots into IndexedDB (idempotent). */
export async function migrateLegacyLocalStorage(): Promise<void> {
  try {
    if (localStorage.getItem(MIGRATION_FLAG) === '1') return;
  } catch {
    // continue
  }
  try {
    await openDb();
  } catch {
    return;
  }
  const legacyGames = readLegacy<GamePackage>(LEGACY_USER_GAMES_KEY);
  for (const g of legacyGames) {
    if (!g || !g.id || !g.title) continue;
    const existing = await getOne<LocalWork>(WORKS, g.id);
    if (existing) continue;
    const created = g.createdAt || Date.now();
    await putOne(WORKS, {
      id: g.id,
      game: g,
      createdAt: created,
      updatedAt: created,
      origin: 'migrated',
    } satisfies LocalWork);
  }
  const legacySlots = readLegacy<SaveSlot>(LEGACY_SAVES_KEY)
    .filter((s) => s && s.gameId && s.snapshot)
    .sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
  const seen = new Set<string>();
  for (const slot of legacySlots) {
    if (seen.has(slot.gameId)) continue;
    seen.add(slot.gameId);
    const existing = await getOne<PlaySaveState>(SAVES, slot.gameId);
    if (existing) continue;
    const save = snapshotToSave(slot.snapshot);
    save.updatedAt = slot.savedAt || save.updatedAt;
    await putOne(SAVES, save);
  }
  try {
    localStorage.setItem(MIGRATION_FLAG, '1');
  } catch {
    // ignore
  }
}

function migrateWork(work: LocalWork): LocalWork {
  const game = migrateHogwartsAssets(work.game);
  return game === work.game ? work : { ...work, game };
}

export async function listWorks(): Promise<LocalWork[]> {
  try {
    const all = (await getAll<LocalWork>(WORKS)).map(migrateWork);
    return all.sort((a, b) => (b.lastPlayedAt || b.updatedAt) - (a.lastPlayedAt || a.updatedAt));
  } catch {
    return [];
  }
}

export async function getWork(id: string): Promise<LocalWork | undefined> {
  try {
    const work = await getOne<LocalWork>(WORKS, id);
    return work ? migrateWork(work) : work;
  } catch {
    return undefined;
  }
}

export async function putWork(
  game: GamePackage,
  extra: Partial<Pick<LocalWork, 'cloudId' | 'editToken' | 'origin' | 'lastPlayedAt'>> = {}
): Promise<LocalWork[]> {
  try {
    const existing = await getOne<LocalWork>(WORKS, game.id);
    const now = Date.now();
    const cleanExtra = Object.fromEntries(Object.entries(extra).filter(([, v]) => v !== undefined));
    const record: LocalWork = {
      ...(existing || { id: game.id, game, createdAt: game.createdAt || now, updatedAt: now }),
      ...cleanExtra,
      id: game.id,
      game: structuredClone(game),
      createdAt: existing?.createdAt || game.createdAt || now,
      updatedAt: now,
    };
    await putOne(WORKS, record);
  } catch {
    // IndexedDB unavailable
  }
  return listWorks();
}

/** Update only metadata (e.g. lastPlayedAt) without touching the stored baseline game. */
export async function touchWork(
  id: string,
  patch: Partial<Pick<LocalWork, 'lastPlayedAt' | 'cloudId' | 'editToken'>>
): Promise<void> {
  try {
    const existing = await getOne<LocalWork>(WORKS, id);
    if (!existing) return;
    await putOne(WORKS, { ...existing, ...patch });
  } catch {
    // ignore
  }
}

export async function deleteWork(id: string): Promise<LocalWork[]> {
  try {
    await deleteOne(WORKS, id);
    await deleteOne(SAVES, id);
  } catch {
    // ignore
  }
  return listWorks();
}

export async function getPlaySave(gameId: string): Promise<PlaySaveState | undefined> {
  try {
    const save = await getOne<PlaySaveState>(SAVES, gameId);
    return save ? { ...save, snapshot: migrateHogwartsAssets(save.snapshot) } : save;
  } catch {
    return undefined;
  }
}

export async function listPlaySaves(): Promise<PlaySaveState[]> {
  try {
    return (await getAll<PlaySaveState>(SAVES)).map((save) => ({ ...save, snapshot: migrateHogwartsAssets(save.snapshot) }));
  } catch {
    return [];
  }
}

export async function putPlaySave(game: GamePackage): Promise<void> {
  try {
    await putOne(SAVES, snapshotToSave(game));
  } catch {
    // ignore
  }
}

export async function putPlaySaveState(save: PlaySaveState): Promise<void> {
  try {
    await putOne(SAVES, save);
  } catch {
    // ignore
  }
}

export async function deletePlaySave(gameId: string): Promise<void> {
  try {
    await deleteOne(SAVES, gameId);
  } catch {
    // ignore
  }
}

function safeFileName(title: string): string {
  return (title || 'card2game').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 60);
}

export function buildSaveFile(
  game: GamePackage,
  save?: PlaySaveState | null
): { filename: string; content: string } {
  const file: SaveFile = {
    format: SAVE_FILE_FORMAT,
    version: 1,
    exportedAt: new Date().toISOString(),
    game,
    ...(save ? { save } : {}),
  };
  return {
    filename: `${safeFileName(game.title)}.c2g.json`,
    content: JSON.stringify(file, null, 2),
  };
}

export interface ParsedSaveFile {
  game: GamePackage;
  save?: PlaySaveState;
}

/** Parse a .c2g.json save file (or a bare GamePackage JSON) without any AI call. */
export function parseSaveFile(text: string): ParsedSaveFile {
  const data = JSON.parse(text) as Record<string, unknown>;
  if (!data || typeof data !== 'object') throw new Error('文件内容不是有效的 JSON');
  let game: GamePackage | undefined;
  let save: PlaySaveState | undefined;
  if (data.format === SAVE_FILE_FORMAT || (data.game && typeof data.game === 'object')) {
    game = data.game as GamePackage;
    if (data.save && typeof data.save === 'object') save = data.save as PlaySaveState;
  } else if (data.title && Array.isArray(data.locations)) {
    game = data as unknown as GamePackage;
  }
  if (!game || !game.title || !Array.isArray(game.locations) || game.locations.length === 0) {
    throw new Error('这不是 Card2Game 存档文件（缺少游戏数据）');
  }
  if (!game.id) game = { ...game, id: `imported-${Date.now().toString(36)}` };
  if (save && save.snapshot && (!save.snapshot.title || !Array.isArray(save.snapshot.locations))) {
    save = undefined;
  }
  if (save && !save.snapshot) {
    save = {
      ...save,
      gameId: game.id,
      snapshot: {
        ...game,
        log: Array.isArray(save.messages) ? save.messages : game.log,
        stats: Array.isArray(save.stats) ? save.stats : game.stats,
        currentLocationId: save.currentLocationId || game.currentLocationId,
        turn: Number(save.turnCount) || game.turn || 0,
      },
    };
  }
  if (save) save = { ...save, gameId: game.id, snapshot: { ...save.snapshot, id: game.id } };
  return { game, save };
}

/** Silent per-device visitor id sent as X-Client-Id (no login, no account). */
export function getClientId(): string {
  try {
    const existing = localStorage.getItem(CLIENT_ID_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) return existing;
  } catch {
    // ignore
  }
  let id = '';
  try {
    id = 'c2g-' + crypto.randomUUID().replace(/-/g, '');
  } catch {
    id = 'c2g-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
  }
  try {
    localStorage.setItem(CLIENT_ID_KEY, id);
  } catch {
    // ignore
  }
  return id;
}
