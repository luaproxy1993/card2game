import type {
  CastMember,
  ChoiceOption,
  GamePackage,
  HudThemeId,
  LocationDef,
  StatDef,
  StatusTag,
} from '../types';
import { HUD_THEMES } from './themes';

interface RawCatalogScene {
  id: string;
  name: string;
  description: string;
  atmosphere: string;
  background: string;
  idleLoop?: string;
  splatUrl?: string;
}

interface RawCatalogCast {
  id: string;
  name: string;
  role: string;
  personality: string;
  speechStyle: string;
  bust: string;
  homeScene: string;
  idleLoop?: string;
  idleKind?: 'sbs' | 'alpha';
}

interface RawCatalogAction {
  label?: string;
  shortLabel?: string;
  intent?: string;
  effectHint?: string;
}

interface RawCatalogGame {
  id: string;
  title: string;
  subtitle: string;
  sourceKind: string;
  hudTheme: string;
  cover: string;
  scenes: RawCatalogScene[];
  cast: RawCatalogCast[];
  initialState: Record<string, unknown>;
  systemPrompt: string;
  openingMessage: string;
  starterActions: RawCatalogAction[];
  tags: string[];
}

const SOURCE_LABELS: Record<string, string> = {
  prompt_sim: '文游模拟',
  st_card: 'ST 角色卡',
  text_prompt: '文游指令',
  light_frontend: '轻前端卡',
  dev_import: '精选示范',
  showcase: '精选示范',
};

function assetPath(rel: string): string {
  if (!rel) return '';
  if (rel.startsWith('http') || rel.startsWith('data:')) return rel;
  const base = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '') + '/';
  return base + rel.replace(/^\/+/, '');
}

function splitParagraphs(text: string): string[] {
  const cleaned = text.replace(/\r\n/g, '\n').trim();
  if (!cleaned) return [];
  const blocks = cleaned
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (blocks.length > 0) return blocks;
  return cleaned
    .split('\n')
    .map((p) => p.trim())
    .filter(Boolean);
}

function convertCatalogItem(raw: RawCatalogGame): GamePackage {
  const hudTheme: HudThemeId =
    raw.hudTheme in HUD_THEMES ? (raw.hudTheme as HudThemeId) : 'obsidian_gold';

  const locations: LocationDef[] = (raw.scenes || []).map((s) => ({
    id: s.id,
    name: s.name,
    description: s.description || '',
    atmosphere: s.atmosphere || '',
    backdropUrl: assetPath(s.background),
    idleLoopUrl: s.idleLoop ? assetPath(s.idleLoop) : undefined,
    splatUrl: s.splatUrl ? assetPath(s.splatUrl) : undefined,
  }));

  const cast: CastMember[] = (raw.cast || []).map((c) => ({
    id: c.id,
    name: c.name,
    role: c.role || '',
    personality: c.personality || '',
    speechStyle: c.speechStyle || '',
    bustUrl: assetPath(c.bust),
    homeScene: c.homeScene || locations[0]?.id || '',
    idleLoopUrl: c.idleLoop ? assetPath(c.idleLoop) : undefined,
    idleKind: c.idleLoop ? (c.idleKind || 'sbs') : undefined,
  }));

  const mainChar = cast[0] || {
    id: 'main',
    name: raw.title,
    role: '主角',
    personality: '',
    bustUrl: '',
    homeScene: locations[0]?.id || '',
  };

  // Extract numeric stats & short status tags from initialState
  const stats: StatDef[] = [];
  const statusTags: StatusTag[] = [];
  let timeLabel = '第 0 回合';
  const initEntries = Object.entries(raw.initialState || {});
  for (const [k, v] of initEntries) {
    if (k === '回合') continue;
    if (k === '时间' || k === '日期') {
      if (typeof v === 'string' && v.trim()) timeLabel = v.trim();
      continue;
    }
    if (k === '位置' || k === '当前位置' || k === '当前行为' || k === '衣着') continue;
    if (typeof v === 'number' && Number.isFinite(v)) {
      stats.push({
        id: k,
        label: k,
        value: v,
        min: 0,
        max: v > 100 ? Math.max(999, v * 5) : 100,
      });
    } else if (typeof v === 'string' && v.trim() && v.trim().length <= 10) {
      statusTags.push({ key: k, value: v.trim() });
    }
  }
  if (stats.length === 0) {
    stats.push(
      { id: '信任', label: '信任', value: 20, min: 0, max: 100 },
      { id: '好感', label: '好感', value: 25, min: 0, max: 100 }
    );
  }

  const openingParagraphs = splitParagraphs(raw.openingMessage || '');
  const choices: ChoiceOption[] = (raw.starterActions || []).slice(0, 4).map((a, idx) => ({
    id: `act-${idx + 1}`,
    label: a.shortLabel || a.label || `行动 ${idx + 1}`,
    hint: a.effectHint && a.effectHint !== a.shortLabel ? a.effectHint : undefined,
    intent: a.intent,
  }));

  if (choices.length === 0) {
    choices.push(
      { id: 'act-1', label: `和${mainChar.name}说话` },
      { id: 'act-2', label: `观察${locations[0]?.name || '周围'}` },
      { id: 'act-3', label: '先停一下' }
    );
  }

  const coverUrl = assetPath(raw.cover) || locations[0]?.backdropUrl || mainChar.bustUrl;
  const sourceLabel = SOURCE_LABELS[raw.sourceKind] || raw.sourceKind || '精选示范';

  return {
    id: raw.id,
    title: raw.title,
    subtitle: raw.subtitle || `${locations.length} 场景 · ${cast.length} 角色`,
    sourceLabel,
    shellMode: locations.length >= 6 ? 'raising' : 'theater',
    hudTheme,
    coverUrl,
    characterName: mainChar.name,
    characterRole: mainChar.role,
    activeCastId: mainChar.id,
    cast,
    portraitUrl: mainChar.bustUrl,
    backdropUrl: locations[0]?.backdropUrl || coverUrl,
    worldSummary: raw.subtitle || openingParagraphs[0] || raw.title,
    speechStyle: mainChar.speechStyle || '自然口语、克制鲜活',
    systemPrompt: raw.systemPrompt || `你是互动游戏《${raw.title}》的导演与角色${mainChar.name}。`,
    turn: 0,
    timeLabel,
    objective: `在「${locations[0]?.name || '当前场景'}」展开故事，与${mainChar.name}互动推进剧情。`,
    currentLocationId: locations[0]?.id || 'scene_1',
    locations: locations.length > 0 ? locations : [{ id: 'scene_1', name: '开场场景', description: '', atmosphere: '', backdropUrl: coverUrl }],
    stats: stats.slice(0, 5),
    statusTags: statusTags.slice(0, 3),
    inventory: [],
    currentNarration: openingParagraphs[0] || '',
    currentSpeaker: mainChar.name,
    currentSpeech: openingParagraphs.slice(1).join('\n\n') || openingParagraphs[0] || '',
    choices,
    log: [
      {
        id: `open-${raw.id}`,
        role: 'narrator',
        speaker: mainChar.name,
        paragraphs: openingParagraphs.length > 0 ? openingParagraphs : [`你来到了「${locations[0]?.name || raw.title}」。`],
        turn: 0,
        locationName: locations[0]?.name || '',
        timestamp: Date.now(),
      },
    ],
    createdAt: Date.now(),
    sourceKind: 'showcase',
  };
}

let cachedShowcase: GamePackage[] | null = null;

export async function loadShowcaseGames(): Promise<GamePackage[]> {
  if (cachedShowcase) return cachedShowcase;
  const url = assetPath('showcase/catalog.json');
  const resp = await fetch(url, { cache: 'no-cache' });
  if (!resp.ok) throw new Error('无法加载示范游戏目录');
  const rawList = (await resp.json()) as RawCatalogGame[];
  cachedShowcase = rawList.map(convertCatalogItem);
  return cachedShowcase;
}
