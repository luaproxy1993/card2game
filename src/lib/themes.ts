import type { HudThemeId } from '../types';

export interface HudThemePreset {
  id: HudThemeId;
  name: string;
  zhName: string;
  bg: string;
  bgDeep: string;
  bgDeepRgb: string;
  ink: string;
  surface: string;
  surfaceRgb: string;
  accent: string;
  accentRgb: string;
  accentBright: string;
  accentBrightRgb: string;
  line: string;
  lineRgb: string;
  text: string;
  textDim: string;
  danger: string;
  dangerRgb: string;
  success: string;
  onAccent: string;
  light: boolean;
}

export const HUD_THEMES: Record<HudThemeId, HudThemePreset> = {
  obsidian_gold: {
    id: 'obsidian_gold',
    name: 'Midnight Gold',
    zhName: '午夜鎏金',
    bg: '#0e1015', bgDeep: '#121317', bgDeepRgb: '18, 19, 23', ink: '#090a0d',
    surface: '#181a20', surfaceRgb: '24, 26, 32',
    accent: '#d8b478', accentRgb: '216, 180, 120',
    accentBright: '#f3dbb0', accentBrightRgb: '243, 219, 176',
    line: '#d6ba86', lineRgb: '214, 186, 134',
    text: '#f4eee2', textDim: '#b5ad9e',
    danger: '#e57467', dangerRgb: '229, 116, 103',
    success: '#94c4a8', onAccent: '#16120c', light: false,
  },
  parchment_ink: {
    id: 'parchment_ink',
    name: 'Cinnabar Ink',
    zhName: '朱砂墨韵',
    bg: '#101417', bgDeep: '#14181b', bgDeepRgb: '20, 24, 27', ink: '#0b0e10',
    surface: '#1a2024', surfaceRgb: '26, 32, 36',
    accent: '#d9734f', accentRgb: '217, 115, 79',
    accentBright: '#f2b88c', accentBrightRgb: '242, 184, 140',
    line: '#d8b482', lineRgb: '216, 180, 130',
    text: '#f2ebdd', textDim: '#b0b6b1',
    danger: '#e36352', dangerRgb: '227, 99, 82',
    success: '#96c2a2', onAccent: '#fff7f0', light: false,
  },
  daylight_glass: {
    id: 'daylight_glass',
    name: 'Morning Glass',
    zhName: '晨光素纸',
    bg: '#f8f2ea', bgDeep: '#fffaf3', bgDeepRgb: '255, 250, 243', ink: '#241c19',
    surface: '#f5ece1', surfaceRgb: '245, 236, 225',
    accent: '#a6422d', accentRgb: '166, 66, 45',
    accentBright: '#852f1d', accentBrightRgb: '133, 47, 29',
    line: '#b88f7b', lineRgb: '184, 143, 123',
    text: '#241c19', textDim: '#5c4d45',
    danger: '#b02c24', dangerRgb: '176, 44, 36',
    success: '#1e694a', onAccent: '#fffaf5', light: true,
  },
  slate_dossier: {
    id: 'slate_dossier',
    name: 'Slate Dossier',
    zhName: '石板卷宗',
    bg: '#0f1318', bgDeep: '#131820', bgDeepRgb: '19, 24, 32', ink: '#090c10',
    surface: '#1a222d', surfaceRgb: '26, 34, 45',
    accent: '#7da6d8', accentRgb: '125, 166, 216',
    accentBright: '#bdd7f5', accentBrightRgb: '189, 215, 245',
    line: '#7e9bb8', lineRgb: '126, 155, 184',
    text: '#ecf1f7', textDim: '#9eb0c4',
    danger: '#e07272', dangerRgb: '224, 114, 114',
    success: '#82c5a6', onAccent: '#0d1520', light: false,
  },
  astral_velvet: {
    id: 'astral_velvet',
    name: 'Astral Velvet',
    zhName: '星绒夜幕',
    bg: '#0c1020', bgDeep: '#101526', bgDeepRgb: '16, 21, 38', ink: '#080b16',
    surface: '#161d34', surfaceRgb: '22, 29, 52',
    accent: '#9bb8f0', accentRgb: '155, 184, 240',
    accentBright: '#d4e2ff', accentBrightRgb: '212, 226, 255',
    line: '#9bb8f0', lineRgb: '155, 184, 240',
    text: '#eef2fb', textDim: '#a5b2ce',
    danger: '#e8748a', dangerRgb: '232, 116, 138',
    success: '#8cd4b8', onAccent: '#0d1324', light: false,
  },
  neon_noir: {
    id: 'neon_noir',
    name: 'Neon Night',
    zhName: '霓虹雨夜',
    bg: '#080c12', bgDeep: '#0c1118', bgDeepRgb: '12, 17, 24', ink: '#05080d',
    surface: '#111924', surfaceRgb: '17, 25, 36',
    accent: '#48e0d2', accentRgb: '72, 224, 210',
    accentBright: '#8cfaf0', accentBrightRgb: '140, 250, 240',
    line: '#48e0d2', lineRgb: '72, 224, 210',
    text: '#eaf8f7', textDim: '#96b2b8',
    danger: '#f55c82', dangerRgb: '245, 92, 130',
    success: '#62e0a8', onAccent: '#071414', light: false,
  },
  crimson_court: {
    id: 'crimson_court',
    name: 'Crimson Court',
    zhName: '绯红宫廷',
    bg: '#120b0e', bgDeep: '#170f13', bgDeepRgb: '23, 15, 19', ink: '#0b0608',
    surface: '#22141b', surfaceRgb: '34, 20, 27',
    accent: '#e07a8f', accentRgb: '224, 122, 143',
    accentBright: '#f7b2c0', accentBrightRgb: '247, 178, 192',
    line: '#e07a8f', lineRgb: '224, 122, 143',
    text: '#f6eaed', textDim: '#b89fa7',
    danger: '#eb525c', dangerRgb: '235, 82, 92',
    success: '#96c9a8', onAccent: '#1a0c11', light: false,
  },
  market_amber: {
    id: 'market_amber',
    name: 'Amber Market',
    zhName: '琥珀集市',
    bg: '#f7efe0', bgDeep: '#fcf6ea', bgDeepRgb: '252, 246, 234', ink: '#21170e',
    surface: '#f2e5cf', surfaceRgb: '242, 229, 207',
    accent: '#994308', accentRgb: '153, 67, 8',
    accentBright: '#753103', accentBrightRgb: '117, 49, 3',
    line: '#b88b58', lineRgb: '184, 139, 88',
    text: '#21170e', textDim: '#5c4738',
    danger: '#b02c24', dangerRgb: '176, 44, 36',
    success: '#1e694a', onAccent: '#fffaf5', light: true,
  },
};

export const FEATURED_THEMES: HudThemeId[] = [
  'obsidian_gold',
  'parchment_ink',
  'daylight_glass',
  'slate_dossier',
];

export function resolveHudTheme(id?: string): HudThemePreset {
  if (id && id in HUD_THEMES) {
    return HUD_THEMES[id as HudThemeId];
  }
  return HUD_THEMES.obsidian_gold;
}

export function buildThemeStyle(id?: string): Record<string, string> {
  const r = resolveHudTheme(id);
  return {
    '--fw-bg': r.bg,
    '--fw-bg-deep': r.bgDeep,
    '--fw-bg-deep-rgb': r.bgDeepRgb,
    '--fw-ink': r.ink,
    '--fw-surface': r.surface,
    '--fw-surface-rgb': r.surfaceRgb,
    '--fw-accent': r.accent,
    '--fw-accent-rgb': r.accentRgb,
    '--fw-accent-bright': r.accentBright,
    '--fw-accent-bright-rgb': r.accentBrightRgb,
    '--fw-line': r.line,
    '--fw-line-rgb': r.lineRgb,
    '--fw-text': r.text,
    '--fw-text-dim': r.textDim,
    '--fw-danger': r.danger,
    '--fw-danger-rgb': r.dangerRgb,
    '--fw-success': r.success,
    '--fw-on-accent': r.onAccent,
    '--fw-panel-fill': r.light
      ? `linear-gradient(135deg, rgba(${r.surfaceRgb}, 0.92), rgba(${r.bgDeepRgb}, 0.88))`
      : `linear-gradient(135deg, rgba(${r.surfaceRgb}, 0.86), rgba(${r.bgDeepRgb}, 0.78))`,
    '--fw-window-fill': r.light
      ? `linear-gradient(145deg, rgba(${r.bgDeepRgb}, 0.96), rgba(${r.surfaceRgb}, 0.93))`
      : `linear-gradient(145deg, rgba(${r.surfaceRgb}, 0.92), rgba(${r.bgDeepRgb}, 0.86))`,
  };
}
