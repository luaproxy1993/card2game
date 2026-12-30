import type { ComicPanel, ImportedCardRaw } from '../types';

const PLACEHOLDER_NAMES = new Set([
  '主角',
  '玩家',
  '你',
  '我',
  '用户',
  '未命名',
  '未命名角色',
  '神秘来客',
  '旁白',
  '系统',
  '叙事系统',
  '角色扮演',
  'user',
  'char',
  'player',
  '<user>',
  '{{user}}',
  '{{char}}',
]);

/**
 * Strip SillyTavern / MVU / TavernHelper raw XML/HTML placeholder tags & macros
 * so player-visible text never leaks tags like <StatusPlaceHolderImpl/>.
 */
export function sanitizeCardText(
  text: string,
  charName: string,
  userLabel = '你'
): string {
  if (!text) return '';
  let out = String(text).replace(/\r\n?/g, '\n');

  // Remove HTML comments
  out = out.replace(/<!--[\s\S]*?-->/g, '');

  // Remove paired plugin / MVU / hidden blocks
  out = out.replace(
    /<(StatusPlaceHolderImpl|UpdateVariable|StatusBar|status|mvu_update|initvar|details|script|style|thinking|thought)\b[^>]*>[\s\S]*?<\/\1>/gi,
    ''
  );

  // Remove self-closing or unclosed plugin / MVU tags (e.g. <StatusPlaceHolderImpl/>)
  out = out.replace(
    /<\/?(StatusPlaceHolderImpl|UpdateVariable|StatusBar|status|mvu_update|initvar|details|Main_Character|Maps)\b[^>]*\/?>/gi,
    ''
  );

  // Replace template macros BEFORE stripping generic angle-bracket tags
  const safeChar = (charName || '').trim() || '主角';
  out = out.replace(/\{\{\s*char(?:\s*\d+)?\s*\}\}/gi, safeChar);
  out = out.replace(/<\s*char(?:\s*\d+)?\s*>/gi, safeChar);
  out = out.replace(/\{\{\s*user\s*\}\}/gi, userLabel);
  out = out.replace(/<\s*user\s*>/gi, userLabel);

  // Remove any remaining self-closing PascalCase/JSX placeholder tags like <FooBarImpl/>
  out = out.replace(/<[A-Z][A-Za-z0-9_:-]*(?:\s+[^>]*)?\/>/g, '');

  // Convert <br> to newline, strip common raw HTML wrapper tags
  out = out.replace(/<br\s*\/?>/gi, '\n');
  out = out.replace(/<\/?(?:div|span|p|b|i|u|em|strong|font|center|small|big|hr|table|tr|td|th|ul|ol|li|h[1-6])\b[^>]*>/gi, '');

  // Collapse excessive blank lines
  out = out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return out;
}

function cleanCandidateName(raw: string): string {
  return String(raw || '')
    .replace(/[【】\[\]《》<>「」『』"'（）()]/g, '')
    .replace(/[_-]?(?:Stage|阶段|形态|设定|档案).*$/i, '')
    .trim();
}

/**
 * Extract aliases of <user> / {{user}} from lorebook entries so we never
 * mistake the player's identity (e.g. "刘家独子") for the featured NPC.
 */
function extractUserAliases(loreEntries: string[]): string[] {
  const aliases = new Set<string>();
  for (const entry of loreEntries) {
    const trimmed = entry.trim();
    const isUserBlock =
      /^\[?<user>\]?/i.test(trimmed) ||
      /Character\s+Profile\s+of\s+(?:<user>|\{\{user\}\})/i.test(trimmed) ||
      /^\s*Name\s*[:：]\s*(?:<user>|\{\{user\}\})/im.test(trimmed);
    if (!isUserBlock) continue;

    // Look for "XX家的独子" / "XX独子" / "XX继承人" / explicit name
    const patterns = [
      /(?:商业家族)?([\u4e00-\u9fff]{1,4}家)的?(独子|少爷|长子|继承人|独女|千金)/g,
      /姓名\s*[:：]\s*([\u4e00-\u9fffA-Za-z0-9·]{2,12})/g,
    ];
    for (const re of patterns) {
      let m: RegExpExecArray | null;
      while ((m = re.exec(trimmed)) !== null) {
        if (m[2]) {
          aliases.add(m[1] + m[2]);
          aliases.add(m[1] + '的' + m[2]);
        } else if (m[1]) {
          aliases.add(m[1]);
        }
      }
    }
  }
  return Array.from(aliases);
}

/**
 * Determine the real featured NPC / portrait character name from a SillyTavern card.
 * Handles both standard single-character cards and narrator-system cards (where
 * data.name is the story title and {{char 1}} / <Main_Character> is the heroine/lead).
 */
export function inferFeaturedCharacter(raw: ImportedCardRaw): {
  name: string;
  isNarratorSystem: boolean;
  userAliases: string[];
} {
  const lore = raw.loreEntries || [];
  const userAliases = extractUserAliases(lore);
  const desc = raw.description || '';
  const isNarratorSystem =
    /不是一名单独的角色|叙事系统|roleplay\s*system|narrator\s*system|<Main_Character>|\{\{char\s*1\}\}/i.test(
      desc
    );

  // Try to extract {{char 1}} / <Main_Character> name from lorebook entries
  let mainCharName = '';
  for (const entry of lore) {
    const trimmed = entry.trim();
    const isUserBlock =
      /^\[?<user>\]?/i.test(trimmed) ||
      /Character\s+Profile\s+of\s+(?:<user>|\{\{user\}\})/i.test(trimmed);
    if (isUserBlock) continue;

    const isChar1 =
      /Character\s+Profile\s+of\s+\{\{char\s*1\}\}/i.test(trimmed) ||
      /<Main_Character>/i.test(trimmed) ||
      /Stage-?1/i.test(trimmed);

    const nameMatch = trimmed.match(/(?:^|\n)\s*(?:姓名|名字|Name)\s*[:：]\s*([\u4e00-\u9fffA-Za-z0-9·]{2,14})/i);
    if (nameMatch) {
      const cand = cleanCandidateName(nameMatch[1]);
      if (cand && !isBadCharacterName(cand, userAliases)) {
        if (isChar1) {
          mainCharName = cand;
          break;
        }
        if (!mainCharName) mainCharName = cand;
      }
    }

    if (!mainCharName && isChar1) {
      const titleMatch = trimmed.match(/^\[?([\u4e00-\u9fff]{2,6})[_-](?:Stage|阶段)/i);
      if (titleMatch) {
        const cand = cleanCandidateName(titleMatch[1]);
        if (cand && !isBadCharacterName(cand, userAliases)) {
          mainCharName = cand;
          break;
        }
      }
    }
  }

  // Also check first_mes for "我是XXX" or "欢迎新同学，XXX同学" if still empty
  if (!mainCharName && isNarratorSystem && raw.firstMes) {
    const selfIntro = raw.firstMes.match(/[“"「]?(?:大家好，)?我是([\u4e00-\u9fff]{2,4})(?:[。，！,”"」])/);
    if (selfIntro && !isBadCharacterName(selfIntro[1], userAliases)) {
      mainCharName = selfIntro[1];
    }
  }

  const rawName = cleanCandidateName(raw.name || '');
  if (isNarratorSystem && mainCharName) {
    return { name: mainCharName, isNarratorSystem: true, userAliases };
  }
  if (rawName && !isBadCharacterName(rawName, userAliases)) {
    return { name: rawName, isNarratorSystem, userAliases };
  }
  return {
    name: mainCharName || rawName || '主角',
    isNarratorSystem,
    userAliases,
  };
}

export function isBadCharacterName(candidate: string, userAliases: string[] = []): boolean {
  const cleaned = cleanCandidateName(candidate);
  if (!cleaned || cleaned.length < 1) return true;
  if (PLACEHOLDER_NAMES.has(cleaned) || PLACEHOLDER_NAMES.has(cleaned.toLowerCase())) return true;
  if (/^(?:<.*>|\{\{.*\}\}|placeholder|unknown|unnamed|npc|角色\d*)$/i.test(cleaned)) return true;
  if (/(?:GM|候选|自填|随机|自定义|自由分配|可多选|请输入|填写|由玩家|男\s*[/／]\s*女)/i.test(cleaned)) return true;
  if (/^(?:商业家族)?[\u4e00-\u9fff]{1,3}家(?:的)?(?:独子|少爷|长子|继承人)$/.test(cleaned)) {
    // Only reject if userAliases mentions it OR it is a generic family-heir title rather than a proper name
    if (userAliases.length === 0 || userAliases.some((a) => cleaned.includes(a) || a.includes(cleaned))) {
      return true;
    }
  }
  for (const alias of userAliases) {
    if (alias && (cleaned === alias || cleaned.includes(alias) || alias.includes(cleaned))) {
      return true;
    }
  }
  return false;
}

function clipText(text: string, maxLen: number): string {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= maxLen) return t;
  const cut = t.slice(0, maxLen);
  const lastPunc = Math.max(cut.lastIndexOf('。'), cut.lastIndexOf('！'), cut.lastIndexOf('？'), cut.lastIndexOf('，'));
  return (lastPunc >= Math.floor(maxLen * 0.55) ? cut.slice(0, lastPunc + 1) : cut) + '…';
}

/**
 * Build a 3-act opening comic ("三幕式开场漫画", ported from hub-v0.9.1)
 * faithfully derived from the card's actual sanitized opening text.
 */
export function buildThreeActsFromOpening(
  sanitizedOpening: string,
  title: string,
  charName: string,
  image?: string
): ComicPanel[] {
  const clean = (sanitizedOpening || '').trim();
  const paras = clean
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p.length >= 4);

  let beats: string[] = [];
  if (paras.length >= 6) {
    // Pick opening atmosphere, middle turning point (e.g. character entrance), and closing hook
    const midIdx = Math.floor(paras.length * 0.45);
    beats = [
      paras.slice(0, 2).join(' '),
      paras.slice(midIdx, midIdx + 2).join(' '),
      paras.slice(-2).join(' '),
    ];
  } else if (paras.length >= 3) {
    beats = [paras[0], paras[Math.floor(paras.length / 2)], paras[paras.length - 1]];
  } else {
    const sentences = clean
      .split(/(?<=[。！？!?])/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (sentences.length >= 3) {
      const n = sentences.length;
      beats = [
        sentences.slice(0, Math.ceil(n / 3)).join(''),
        sentences.slice(Math.ceil(n / 3), Math.ceil((2 * n) / 3)).join(''),
        sentences.slice(Math.ceil((2 * n) / 3)).join(''),
      ];
    } else {
      const cleanDisplayTitle = (title || charName || '故事')
        .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
        .trim() || '故事';
      beats = [
        clean || `${cleanDisplayTitle}的序幕就此拉开，眼前的景象正慢慢清晰。`,
        charName === '旁白'
          ? '周围的人各有盘算，几条暗线正在你面前悄然交汇。'
          : `${charName}就在眼前，空气里留着还没说出口的话。`,
        charName === '旁白'
          ? '局势已经摆在台面上，下一步怎么落子由你决定。'
          : `接下来如何回应${charName}，将直接改变故事的走向。`,
      ];
    }
  }

  const labels = ['第一幕 · 序曲', '第二幕 · 起势', '第三幕 · 开局'];
  const framings: Array<'wide' | 'mid' | 'close'> = ['wide', 'mid', 'close'];
  const safeTitle = ((title || charName || '开场')
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
    .trim() || '开场').slice(0, 14);

  return [0, 1, 2].map((i) => {
    const actTitle = `${safeTitle} · ${labels[i]}`;
    const actCaption = clipText(beats[i] || beats[0] || safeTitle, 110);
    return {
      act: i + 1,
      title: actTitle,
      caption: actCaption,
      image: image || '',
      framing: framings[i],
      visualPrompt: buildFallbackComicVisualPrompt(safeTitle, actTitle, actCaption, i),
      imageGenerated: false,
    };
  });
}

export function buildFallbackComicVisualPrompt(
  storyTitle: string,
  actTitle: string,
  caption: string,
  actIndex: number
): string {
  const shot =
    actIndex === 0
      ? 'cinematic wide establishing shot'
      : actIndex === 1
        ? 'atmospheric medium narrative scene shot'
        : 'dramatic story turning-point scene shot';
  const cleanCaption = (caption || '').replace(/\s+/g, ' ').trim().slice(0, 110);
  return [
    `4:3 2D anime semi-realistic story scene illustration for "${storyTitle || '故事'}", ${shot}.`,
    `Act beat: ${actTitle}. Scene depiction: ${cleanCaption}.`,
    'Faithfully illustrate the actual physical setting, characters, age, lighting, props, and mood described in this beat; NOT a plain repeated character portrait mugshot. Rich environmental storytelling, cinematic lighting, no text, no watermark.',
  ].join(' ');
}
