import type { GamePackage } from '../types';

const DIR = 'showcase/game-0d2c41dc/';
const legacyUrl = /^(?:https?:\/\/(?:card2game\.pages\.dev|luaproxy1993\.github\.io))?\/?(?:card2game\/)?showcase\/(?:game-0d2c41dc|dev-cli-569a003d067824eeb9e66475)\/idle_(mcgonagall|snape|hagrid)_sbs\.mp4(?:[?#].*)?$/;

function illustratedPath(name: string): string {
  const base = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '') + '/';
  return base + DIR + 'idle_' + name + '_illustrated_sbs.mp4';
}

// Replace only the retired movie-style URLs, preserving progress and custom edits.
export function migrateHogwartsAssets(game: GamePackage): GamePackage {
  if (!game) return game;
  const isRetired = (v: unknown): v is string => typeof v === 'string' && v.length < 300 && legacyUrl.test(v);
  const hasLegacy = game.cast?.some((c) => isRetired(c.idleLoopUrl)) || isRetired(game.pixverseVideoUrl);
  if (!hasLegacy) return game;

  const visit = (value: unknown): unknown => {
    if (typeof value === 'string') {
      if (!isRetired(value)) return value;
      return illustratedPath(legacyUrl.exec(value)![1]);
    }
    if (Array.isArray(value)) {
      const next = value.map(visit);
      return next.some((v, i) => v !== value[i]) ? next : value;
    }
    if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
      const obj = value as Record<string, unknown>;
      let next: Record<string, unknown> | null = null;
      for (const [key, item] of Object.entries(obj)) {
        const updated = visit(item);
        if (updated !== item) {
          if (!next) next = { ...obj };
          next[key] = updated;
        }
      }
      return next || obj;
    }
    return value;
  };

  const result = visit(game) as GamePackage;
  if (game.id !== 'game-0d2c41dc' || !result.cast) return result;
  return {
    ...result,
    cast: result.cast.map((c) => {
      if (!c.idleLoopUrl && (c.id === 'npc_2' || c.id === 'npc_4')) {
        return {
          ...c,
          idleLoopUrl: illustratedPath(c.id === 'npc_2' ? 'lily' : 'sirius'),
          idleKind: 'sbs' as const,
        };
      }
      return c;
    }),
  };
}
