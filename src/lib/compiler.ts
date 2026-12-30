import { extractJson } from './turnParser';
import {
  buildFallbackComicVisualPrompt,
  buildThreeActsFromOpening,
  inferFeaturedCharacter,
  isBadCharacterName,
  sanitizeCardText,
} from './cardSanitizer';
import { inspectSponsorResponse, sponsorHeaders } from './usageLedger';
import type {
  ApiConfig,
  GamePackage,
  GameShellMode,
  HudThemeId,
  ImportedCardRaw,
  LocationDef,
  StatDef,
} from '../types';

export const NATURAL_SPOKEN_CHINESE_RULE = `【中文对白硬性规范】
1. 角色说出口的台词（speech）必须像真人在生活里自然开口说话，简短、口语、带情绪和人设分寸（例如：「你别站水里，过来。」「外面雨大，先进来擦擦吧。」）。
2. 严禁在台词里复述环境、播报场景或写舞台说明（反例：「雨从圆窗打进来了。你先站到书架那边，离开地上的水。」——绝对禁止！）。
3. 画面、动作、神态与环境变化全部放进 narration 字段（1-2 句），speech 字段只放角色真正说出口的话（1-3 句）。`;

function assetPath(rel: string): string {
  const base = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '') + '/';
  return base + rel.replace(/^\/+/, '');
}

const THEME_FALLBACK_BG: Record<string, string> = {
  obsidian_gold: 'showcase/one-flight-up/bg_safe_apartment.webp',
  parchment_ink: 'showcase/game-0d2c41dc/bg_scene_1.webp',
  daylight_glass: 'showcase/lin-zhixia-1204/bg_living.webp',
  slate_dossier: 'showcase/chi-gui-ren/bg_classroom.webp',
};

function defaultStatsForMode(mode: GameShellMode): StatDef[] {
  if (mode === 'adventure') {
    return [
      { id: '线索', label: '线索', value: 10, min: 0, max: 100 },
      { id: '镇定', label: '镇定', value: 85, min: 0, max: 100 },
      { id: '信任', label: '信任', value: 25, min: 0, max: 100 },
    ];
  }
  if (mode === 'raising') {
    return [
      { id: '声望', label: '声望', value: 25, min: 0, max: 100 },
      { id: '筹码', label: '筹码', value: 30, min: 0, max: 100 },
      { id: '好感', label: '好感', value: 30, min: 0, max: 100 },
    ];
  }
  return [
    { id: '信任', label: '信任', value: 20, min: 0, max: 100 },
    { id: '好感', label: '好感', value: 30, min: 0, max: 100 },
    { id: '默契', label: '默契', value: 25, min: 0, max: 100 },
  ];
}

function defaultLocationsForMode(
  mode: GameShellMode,
  scenario: string,
  backdropUrl: string
): LocationDef[] {
  const snippet = scenario.replace(/\s+/g, ' ').trim().slice(0, 60);
  if (mode === 'adventure') {
    return [
      { id: 'loc-main', name: '初遇现场', description: snippet || '灯光微暗的入口，空气里留着刚发生过什么事的痕迹。', atmosphere: '脚步声回荡', backdropUrl },
      { id: 'loc-inner', name: '内室档案处', description: '桌上散着几份没来得及收起的纸页和旧物件。', atmosphere: '安静偏冷', backdropUrl },
      { id: 'loc-corridor', name: '长廊尽头', description: '通往外界或更深处的通道，灯影拉得很长。', atmosphere: '微风潮气', backdropUrl },
    ];
  }
  if (mode === 'raising') {
    return [
      { id: 'loc-main', name: '议事主厅', description: snippet || '各方人物来往交锋的核心场所，每句话都算数。', atmosphere: '暗潮涌动', backdropUrl },
      { id: 'loc-study', name: '私密书房', description: '可以摊开账目、交换底牌或单独深聊的地方。', atmosphere: '茶香微沉', backdropUrl },
      { id: 'loc-garden', name: '回廊庭院', description: '远离视线的小径，适合探听风声或缓一口气。', atmosphere: '晚风微凉', backdropUrl },
    ];
  }
  return [
    { id: 'loc-main', name: '初遇之地', description: snippet || '光线柔和的私密空间，故事正从这里展开。', atmosphere: '静谧温暖', backdropUrl },
    { id: 'loc-window', name: '窗边角落', description: '靠近窗台的座位，能看清外面的天色变化。', atmosphere: '轻松自在', backdropUrl },
    { id: 'loc-walk', name: '户外小径', description: '出门透透气、并肩散步的地方。', atmosphere: '微风拂面', backdropUrl },
  ];
}

/**
 * Keep the card's original opening verbatim. Paragraphs stay intact; nothing is
 * shortened, and no stock line is invented when the card has no first_mes.
 */
function splitFirstMes(firstMes: string, charName: string): { narration: string; speech: string; paragraphs: string[] } {
  const cleaned = sanitizeCardText(firstMes, charName);
  if (!cleaned) {
    return { narration: '', speech: '', paragraphs: ['故事从这里正式开始。'] };
  }
  const paragraphs = cleaned.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
  return { narration: cleaned, speech: '', paragraphs: paragraphs.length ? paragraphs : [cleaned] };
}

function originalCardFields(raw: ImportedCardRaw) {
  return {
    name: raw.name || '',
    description: raw.description || '',
    personality: raw.personality || '',
    scenario: raw.scenario || '',
    firstMes: raw.firstMes || '',
    mesExample: raw.mesExample || '',
    systemPrompt: raw.systemPrompt || '',
    postHistoryInstructions: raw.postHistoryInstructions || '',
    creatorNotes: raw.creatorNotes || '',
    alternateGreetings: raw.alternateGreetings || [],
    loreEntries: raw.loreEntries || [],
  };
}

/** Full original card instructions, verbatim, for the live game master. */
export function buildOriginalSystemPrompt(raw: ImportedCardRaw, charName: string): string {
  const parts: string[] = [`你正在运行一个互动文字游戏，扮演角色「${charName}」。`];
  if (raw.systemPrompt?.trim()) parts.push(`【原卡系统指令 system_prompt】\n${raw.systemPrompt.trim()}`);
  if (raw.description.trim()) parts.push(`【角色设定 description】\n${raw.description.trim()}`);
  if (raw.personality.trim()) parts.push(`【性格 personality】\n${raw.personality.trim()}`);
  if (raw.scenario.trim()) parts.push(`【场景 scenario】\n${raw.scenario.trim()}`);
  if (raw.mesExample.trim()) parts.push(`【对话示例 mes_example】\n${raw.mesExample.trim()}`);
  if (raw.loreEntries.length) parts.push(`【世界书 character_book / lorebook（全部 ${raw.loreEntries.length} 条）】\n${raw.loreEntries.join('\n\n')}`);
  if (raw.postHistoryInstructions?.trim()) parts.push(`【历史后指令 post_history_instructions】\n${raw.postHistoryInstructions.trim()}`);
  if (!raw.systemPrompt?.trim() && !raw.description.trim() && !raw.personality.trim()) parts.push('【角色与世界观】\n原创互动剧场');
  parts.push(NATURAL_SPOKEN_CHINESE_RULE);
  return parts.join('\n\n');
}

export function cleanPromptTitle(value: string): string {
  const source = String(value || '').trim();
  let out = source.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  // Preserve closing brackets that belong to the title itself.
  const pairs: Array<[string, string]> = [['（', '）'], ['(', ')']];
  for (const [open, close] of pairs) {
    if (out.split(open).length > out.split(close).length) out += close;
  }
  return out.trim();
}

function isGameTitle(value: string): boolean {
  const clean = cleanPromptTitle(value);
  return /(?:模拟器|模拟游戏|游戏|文游|物语|传|录|记|人生|养成|生存|逃生|攻略|纪)(?:[（(][^）)]*[）)])?$/u.test(clean);
}

function isSimulatorTitle(value: string): boolean {
  return isGameTitle(value) || /档案$/.test(cleanPromptTitle(value));
}

function fallbackPromptOpening(text: string): string {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const sentences: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    if (/^#{1,6}\s/.test(line) || /^[【\[].*[】\]]$/.test(line)) continue;
    if (i === 0 && !/[。！？!?]/.test(line)) continue;
    line = cleanPromptTitlePart(line);
    const label = line.match(/^([^：:]{1,16})[：:]\s*(.*)$/);
    if (label) {
      if (/背景|简介|介绍|世界观|故事|剧情|设定|场景/.test(label[1])) line = label[2];
      else continue;
    }
    if (/^(?:请你扮演|你现在是|你将扮演|你是一名?.*(?:GM|主持人)|从现在开始你.*(?:GM|扮演))/i.test(line)) {
      // Keep the descriptive remainder when the instruction introduces the premise.
      if (!/(?:你将|玩家将|玩家扮演|故事发生|位于|生活在)/.test(line.replace(/^(?:请你扮演)/, ''))) continue;
    }
    if (/(?:GM|每回合|输出格式|必须输出|不许|不得|禁止|选项格式|JSON)/i.test(line)) continue;
    const parts = line.match(/[^。！？!?]+[。！？!?]+|[^.!?\n]+[。！？!?]*$/g) || [];
    for (const part of parts) {
      const s = sanitizeCardText(part.trim(), '');
      if (s.length < 8 || !/[。！？!?]/.test(s)) continue;
      if (isGameTitle(s) && s.length < 28) continue;
      if (s.length > 180) continue;
      sentences.push(s);
      if (sentences.length >= 3) return sentences.join('');
    }
  }
  if (sentences.length) return sentences.join('');

  if (/宫廷|皇宫|京圈|名媛|宴|豪门|家族/.test(text)) {
    return '宴会厅里已来了不少人。门在你面前打开，今晚的故事从这里开始。';
  }
  if (/校园|学校|教室|班主任|课堂/.test(text)) {
    return '上课铃刚响，你走进教室，开始了新一天的校园生活。';
  }
  if (/星际|太空|飞船|未来|赛博/.test(text)) {
    return '舱门缓缓打开，眼前是一片陌生的景象。你的新旅程开始了。';
  }
  if (/古代|宫廷|清朝|晚清|江湖|仙侠/.test(text)) {
    return '晨光越过屋檐，街巷渐渐热闹起来。你推开门，新的一天开始了。';
  }
  if (/悬疑|侦探|案件|恐怖/.test(text)) {
    return '雨刚停，你来到故事开始的地方。眼前还有许多线索，等你去查清。';
  }
  return '新的一天开始了。周围的一切渐渐清晰起来，你决定先看看眼前的情况。';
}

function cleanPromptTitlePart(line: string): string {
  return line.replace(/^[^\p{L}\p{N}“「]+/u, '').replace(/\*\*/g, '').trim();
}

function fallbackPromptLocation(text: string): string {
  const match = text.match(/(?:初始地点|起始地点|开场地点|当前地点|故事地点|主要场景)\s*[：:]\s*([^\n，,。；;]{2,16})/);
  if (match) return cleanPromptTitle(match[1]);
  const places = ['办公室', '教室', '会议室', '宴会厅', '客厅', '卧室', '书房', '舞房', '排练厅', '演播厅', '宿舍', '图书馆', '皇宫', '后院', '庭院', '车站', '机场', '港口', '客栈', '旅馆', '医院', '酒吧', '咖啡厅', '茶馆'];
  const found = places
    .map((p) => ({ p, index: text.indexOf(p) }))
    .filter((x) => x.index >= 0)
    .sort((a, b) => a.index - b.index);
  if (found.length) return found[0].p;
  if (/校园|学校|班主任/.test(text)) return '校园';
  if (/宫廷|皇宫|京圈|名媛/.test(text)) return '宴会厅';
  return '故事起点';
}

function extractOpeningFromPromptText(text: string): string {
  const lines = text.split(/\r?\n/);
  const openingHeaderRe =
    /^(?:#{1,6}\s*)?(?:[〇0零一二三四五六七八九十]+[、.．\s]+)?(?:【)?(?:沉浸式导入语?|导入语|必读开场|开场白|开场剧情|游戏开场|导入剧情|序幕|开场导入)(?:】)?(?:[（(][^）)]*[）)])?(?:】)?\s*[:：]?\s*$/;
  const separatorRe = /^[\s═━─—＝=_*\-—~～]{3,}$/;
  const isNextSection = (line: string): boolean =>
    /^(?:#{1,6}\s+|[一二三四五六七八九十]+[、.．]\s*\S|【[^】]{2,60}】\s*$|---+$|===+$)/.test(line) ||
    separatorRe.test(line) ||
    /^(?:目录|目录索引|目录导航)$/.test(cleanPromptTitle(line));

  let startIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim().replace(/^[^\p{L}\p{N}#【]+/u, '');
    if (openingHeaderRe.test(line)) {
      startIdx = i + 1;
      break;
    }
  }
  if (startIdx < 0) return '';

  const collected: string[] = [];
  for (let i = startIdx; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    const hasContent = collected.some((line) => line.trim());
    if (!hasContent && (!trimmed || separatorRe.test(trimmed))) continue;
    if (!hasContent && /^[（(].*(?:GM|字数|约\s*\d+\s*字).*(?:[）)])$/.test(trimmed)) continue;
    if (hasContent && isNextSection(trimmed)) {
      break;
    }
    collected.push(lines[i]);
  }
  const block = collected.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return block.length >= 20 ? block : '';
}

export const MAX_PROMPT_CHARS = 50000;
export const MIN_PROMPT_CHARS = 30;

export function validatePromptTextSize(promptText: string): string {
  const text = promptText.trim();
  if (text.length < MIN_PROMPT_CHARS) {
    throw new Error(
      `输入内容过短（当前仅 ${text.length} 字，至少需要 ${MIN_PROMPT_CHARS} 字），请提供完整的角色设定或文游指令后再试。`
    );
  }
  if (text.length > MAX_PROMPT_CHARS) {
    throw new Error(
      `文档内容过长（当前 ${text.length.toLocaleString()} 字，上限 ${MAX_PROMPT_CHARS.toLocaleString()} 字），暂不支持整本小说或超长原文直接导入。请截取核心世界观、规则与开场白后再上传，以保证成品还原度。`
    );
  }
  return text;
}

export function extractRawFromPromptText(promptText: string): ImportedCardRaw {
  const text = validatePromptTextSize(promptText);
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const cleanedFirstLine = lines[0] ? cleanPromptTitle(lines[0]) : '';
  const titleField = text.match(/(?:游戏名称|游戏名|文游名称|文游标题|标题)\s*[：:]\s*([^\n]{1,40})/);
  const firstLineTitle =
    cleanedFirstLine && cleanedFirstLine.length <= 28
      ? cleanedFirstLine
      : '';

  let name = firstLineTitle || (titleField ? cleanPromptTitle(titleField[1]) : '') || '未命名文游';
  if (!isSimulatorTitle(firstLineTitle)) {
    const nameMatch = text.match(/(?:角色名?|主角|NPC|名字|姓名)[：:\s]+([^\n，,。；;]{1,18})/);
    const cand = nameMatch ? cleanPromptTitle(nameMatch[1]) : '';
    if (cand && !isBadCharacterName(cand) && !/[\/／|｜]/.test(cand)) {
      name = cand;
    }
  }

  const firstMes = extractOpeningFromPromptText(text);

  return {
    name,
    description: text,
    personality: '鲜明、有主见、自然口语表达',
    scenario: '',
    firstMes,
    mesExample: '',
    loreEntries: [],
    tags: ['文游指令'],
    sourceKind: 'prompt',
  };
}

export function compileCardLocally(
  raw: ImportedCardRaw,
  shellMode: GameShellMode,
  hudTheme: HudThemeId
): GamePackage {
  if (raw.rawGamePackage) {
    return {
      ...raw.rawGamePackage,
      hudTheme,
      shellMode,
      portraitUrl: raw.portraitDataUrl || raw.rawGamePackage.portraitUrl,
      coverUrl: raw.portraitDataUrl || raw.rawGamePackage.coverUrl,
    };
  }

  const isPrompt = raw.sourceKind === 'prompt';
  const promptTitle = isPrompt ? cleanPromptTitle(raw.name || '') || '未命名文游' : '';
  const charName = isPrompt
    ? (isSimulatorTitle(promptTitle) ? '旁白' : promptTitle || '旁白')
    : raw.name.trim() || '神秘角色';
  const isTextOnlyPrompt = raw.sourceKind === 'prompt' && !raw.portraitDataUrl;
  const backdropUrl = isTextOnlyPrompt
    ? ''
    : assetPath(THEME_FALLBACK_BG[hudTheme] || THEME_FALLBACK_BG.obsidian_gold);
  const portraitUrl = raw.portraitDataUrl || '';
  const coverUrl = portraitUrl || backdropUrl;
  const originalOpening = splitFirstMes(raw.firstMes, charName);
  const { narration, speech, paragraphs: openingParagraphsFull } =
    isPrompt && !originalOpening.narration
      ? (() => {
          const intro = fallbackPromptOpening([raw.scenario, raw.description].filter(Boolean).join('\n'));
          return { narration: intro, speech: '', paragraphs: [intro] };
        })()
      : originalOpening;
  const locations = defaultLocationsForMode(shellMode, raw.scenario || raw.description, backdropUrl);
  if (isPrompt) {
    const openingLocation = fallbackPromptLocation(
      [originalOpening.narration, raw.scenario, raw.description].filter(Boolean).join('\n')
    );
    if (openingLocation === '故事起点' && /北京/.test(raw.description) && /国贸/.test(narration)) {
      locations[0] = { ...locations[0], name: '北京国贸办公室' };
    } else {
      locations[0] = { ...locations[0], name: openingLocation };
    }
  }
  if (isPrompt && /国贸/.test(narration)) {
    locations[0] = { ...locations[0], name: '北京国贸办公室' };
  }
  const stats = defaultStatsForMode(shellMode);
  const modeLabel =
    shellMode === 'adventure' ? '探索冒险' : shellMode === 'raising' ? '数值养成' : '剧场陪伴';

  const summary = [raw.description, raw.scenario, raw.personality, ...raw.loreEntries]
    .filter(Boolean)
    .join('\n');

  let systemPrompt = buildOriginalSystemPrompt(raw, charName);
  if (isPrompt && charName === '旁白') {
    systemPrompt = systemPrompt.replace('你正在运行一个互动文字游戏，扮演角色「旁白」。', '你正在运行一个互动文字游戏，以旁白主持剧情，并扮演剧情中出现的角色。');
  }

  const openingParagraphs = openingParagraphsFull;

  return {
    id: `c2g-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    title: isPrompt ? promptTitle : raw.name && raw.name.trim() && raw.name.trim() !== charName ? raw.name.trim() : `${charName} · ${modeLabel}`,
    subtitle: `${locations.length} 场景 · 1 角色`,
    sourceLabel: raw.sourceKind === 'png' ? 'ST PNG 卡' : raw.sourceKind === 'json' ? 'JSON 卡' : '文游指令',
    shellMode,
    hudTheme,
    coverUrl,
    characterName: charName,
    characterRole: raw.tags[0] || modeLabel + '主角',
    activeCastId: 'npc_main',
    cast: [
      {
        id: 'npc_main',
        name: charName,
        role: raw.tags[0] || modeLabel + '主角',
        personality: raw.personality || '克制有主见',
        speechStyle: '自然口语',
        bustUrl: portraitUrl,
        homeScene: locations[0].id,
      },
    ],
    portraitUrl,
    backdropUrl,
    worldSummary: summary || `与${charName}展开的一段互动故事。`,
    speechStyle: raw.personality || '自然口语、简短利落、符合角色性格',
    systemPrompt,
    turn: 0,
    timeLabel: '第 0 回合',
    objective: isPrompt && charName === '旁白' ? '了解当前处境，做出选择并推进剧情。' : `与${charName}互动，推进当前剧情。`,
    currentLocationId: locations[0].id,
    locations,
    stats,
    statusTags: [],
    inventory: isPrompt
      ? []
      : [{ id: 'item-note', name: '随身便签', description: '记着你刚整理好的关键信息。', qty: 1 }],
    currentNarration: narration,
    currentSpeaker: charName,
    currentSpeech: speech,
    choices: [
      { id: 'init-1', label: isPrompt && charName === '旁白' ? '和身边的人交谈' : `和${charName}说话` },
      { id: 'init-2', label: `观察${locations[0].name}` },
      { id: 'init-3', label: `前往${locations[1]?.name || '下一场景'}` },
      { id: 'init-4', label: '先停一下' },
    ],
    comicIntro: buildThreeActsFromOpening(
      narration,
      isPrompt ? promptTitle : cleanPromptTitle(raw.name || '') || charName,
      charName,
      portraitUrl || backdropUrl
    ),
    log: [
      {
        id: `open-${Date.now().toString(36)}`,
        role: 'narrator',
        speaker: charName,
        paragraphs: openingParagraphs,
        turn: 0,
        locationName: locations[0].name,
        timestamp: Date.now(),
      },
    ],
    createdAt: Date.now(),
    visualPrompt: buildFallbackVisualPrompt(
      isPrompt ? promptTitle : cleanPromptTitle(raw.name || '') || charName,
      locations[0]?.name || '',
      charName,
      raw.tags[0] || modeLabel + '主角',
      [raw.scenario, raw.description, narration].filter(Boolean).join(' ')
    ),
    sourceKind: raw.sourceKind,
    cardSource: originalCardFields(raw),
    ...(raw.metadataMissing ? { metadataMissing: true } : {}),
  };
}

function buildFallbackVisualPrompt(
  title: string,
  locName: string,
  charName: string,
  charRole: string,
  snippet: string
): string {
  const cleanTitle = (title || '故事场景').trim();
  const cleanLoc = (locName || '核心场景').trim();
  const cleanChar = (charName || '').trim();
  const cleanRole = (charRole || '').trim();
  const hint = (snippet || '').replace(/\s+/g, ' ').slice(0, 120);
  const parts = [
    `Vertical 9:16 2D anime / semi-realistic painterly key art faithful to "${cleanTitle}"`,
    `Setting: ${cleanLoc}`,
    cleanChar && cleanChar !== '旁白' ? `Featured atmosphere/character: ${cleanChar}${cleanRole ? ' (' + cleanRole + ')' : ''}` : '',
    hint ? `Original mood & cultural cues: ${hint}` : '',
    'Warm cinematic lighting, rich authentic era and regional details, static composition, zero text or watermark.',
  ].filter(Boolean);
  return parts.join('. ');
}

function parseJsonLoose(text: string): Record<string, unknown> | null {
  return extractJson(
    text,
    (value) =>
      typeof value.title === 'string' &&
      Array.isArray(value.locations) &&
      value.locations.length > 0
  );
}

export async function callChatCompletion(
  apiConfig: ApiConfig,
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  maxTokens = 1000,
  jsonMode = false
): Promise<string> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error('DeepSeek 响应超时（65 秒），请稍后重试'));
      controller.abort();
    }, 65000);
  });
  try {
    return await Promise.race([
      callChatCompletionInner(apiConfig, jsonMode ? ensureJsonPrompt(messages) : messages, maxTokens, controller.signal, jsonMode),
      timeout,
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };

function ensureJsonPrompt(messages: ChatMessage[]): ChatMessage[] {
  if (messages.some((m) => /JSON/i.test(m.content))) return messages;
  return [
    { role: 'system', content: '只输出一个合法的 JSON 对象。 / Return only one valid JSON object.' },
    ...messages,
  ];
}

async function callChatCompletionInner(
  apiConfig: ApiConfig,
  messages: ChatMessage[],
  maxTokens: number,
  signal: AbortSignal,
  jsonMode: boolean
): Promise<string> {
  if (apiConfig.mode === 'sponsor') {
    if (!apiConfig.sponsorProxyUrl.trim()) {
      throw new Error('尚未填写作者请客代理地址');
    }
    const endpoint = apiConfig.sponsorProxyUrl.replace(/\/+$/, '') + '/api/chat';
    const send = (useJson: boolean) =>
      fetch(endpoint, {
        method: 'POST',
        signal,
        headers: sponsorHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          model: apiConfig.model || 'deepseek-chat',
          messages,
          max_tokens: Math.min(maxTokens, 6000),
          temperature: 0.8,
          ...(useJson ? { response_format: { type: 'json_object' } } : {}),
        }),
      });
    const readContent = async (useJson: boolean): Promise<string> => {
      const resp = await send(useJson);
      await inspectSponsorResponse(resp);
      if (!resp.ok) {
        const errText = await resp.text().catch(() => '');
        throw new Error(`代理接口返回 ${resp.status}${errText ? '：' + errText.slice(0, 120) : ''}`);
      }
      const data = (await resp.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      return data.choices?.[0]?.message?.content || '';
    };
    let content = await readContent(jsonMode);
    // DeepSeek JSON mode can occasionally return an empty completion.
    if (!content.trim() && jsonMode) content = await readContent(false);
    if (!content.trim()) throw new Error('代理返回内容为空');
    return content;
  }

  if (apiConfig.mode === 'byok') {
    if (!apiConfig.apiKey.trim()) {
      throw new Error('请先在 API 设置中填入你的 API Key');
    }
    const base = (apiConfig.baseUrl || 'https://api.deepseek.com').replace(/\/+$/, '');
    const url = base.endsWith('/v1') ? `${base}/chat/completions` : `${base}/v1/chat/completions`;
    const send = (useJson: boolean) =>
      fetch(url, {
        method: 'POST',
        signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiConfig.apiKey.trim()}`,
        },
        body: JSON.stringify({
          model: apiConfig.model || 'deepseek-chat',
          messages,
          max_tokens: Math.min(maxTokens, 6000),
          temperature: 0.8,
          ...(useJson ? { response_format: { type: 'json_object' } } : {}),
        }),
      });
    let resp = await send(jsonMode);
    let errText = resp.ok ? '' : await resp.text().catch(() => '');
    if (!resp.ok && jsonMode) {
      const mentionsFormat = /response[_ -]?format|json[_ -]?(?:object|mode|schema)|structured[_ -]?output/i.test(errText);
      const canRetry =
        resp.status === 400 ||
        resp.status === 422 ||
        ([404, 405, 415, 500, 501].includes(resp.status) && mentionsFormat);
      if (canRetry) {
        resp = await send(false);
        errText = resp.ok ? '' : await resp.text().catch(() => '');
      }
    }
    if (!resp.ok) {
      throw new Error(`API 返回 ${resp.status}${errText ? '：' + errText.slice(0, 120) : ''}`);
    }
    const data = (await resp.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.choices?.[0]?.message?.content;
    if (!content) throw new Error('模型返回内容为空');
    return content;
  }

  throw new Error('当前为离线体验模式');
}

/** All lore entries; only extremely large books are trimmed, and only for the structure request. */
function selectLoreForCompiler(entries: string[] | undefined): string[] {
  const source = (entries || []).filter((entry) => typeof entry === 'string' && entry.trim());
  const total = source.reduce((n, e) => n + e.length, 0);
  if (total <= 60000) return source;
  const budget = Math.floor(60000 / source.length);
  return source.map((entry) => entry.slice(0, Math.max(400, budget)));
}

export async function compileCardToGame(
  raw: ImportedCardRaw,
  shellMode: GameShellMode,
  hudTheme: HudThemeId,
  apiConfig: ApiConfig
): Promise<{ game: GamePackage; usedAi: boolean; notice?: string }> {
  const localBase = compileCardLocally(raw, shellMode, hudTheme);
  if (raw.rawGamePackage || apiConfig.mode === 'offline') {
    return { game: localBase, usedAi: false };
  }
  if (
    (apiConfig.mode === 'sponsor' && !apiConfig.sponsorProxyUrl.trim()) ||
    (apiConfig.mode === 'byok' && !apiConfig.apiKey.trim())
  ) {
    return {
      game: localBase,
      usedAi: false,
      notice: '已用本地引擎即时编译开玩；配置代理或 API Key 后可启用实时 AI 导演。',
    };
  }

  const featured = inferFeaturedCharacter(raw);
  const compilerPrompt = `你是 Card2Game 高精度游戏编译器。请把下面导入的角色卡/文游设定完整拆解并编译成简体中文互动游戏 JSON，绝不掐头去尾、绝不丢失原作核心系统。
${NATURAL_SPOKEN_CHINESE_RULE}
只负责搭建完整的结构化规则与界面骨架（地点、全量属性、时间历法、特色系统、开局完整选项、文风篇幅、物品规则、多结局清单、初始状态、三幕式开场漫画），不要改写或缩写原卡的开场白与原卡指令。
【关键硬性约束】
1. characterName 必须是立绘对应的主要互动角色（NPC / 女主或男主，例如 {{char 1}} 或 <Main_Character> 中的姓名）。绝对不能填玩家 {{user}}/<user> 的身份、头衔或占位词（如「刘家独子」「主角」「玩家」「你」）。
2. title 优先保留原卡故事名，去掉首尾 emoji 和装饰符号。纯文本模拟器中若没有单一固定主角 NPC，characterName 填「旁白」，绝不能把游戏标题当作角色名。
3. locations 必须保留原作明确出现或设定的全部核心地点（通常 4-6 个），每个地点给出具体场所名与互不重复的英文空镜 backdropPrompt，不得省略或敷衍。
4. stats 必须保留原作定义的【全部】核心数值（最多 8 项，绝不截断成 4 项！）；金额/资金/粉丝量等可突破 100 的数值请按原作设合理 max 与 unit（如 "万"、"两"、"%"）。
5. choices：若原作开局是身份/出身/国家/学段等捏人步骤，必须把该步骤的全部选项完整列出（最多 8 个，如京圈名媛的 8 个出身、娱乐圈的 6 种皇族身份），不得压成 3-4 个！若原作要求固定 5 选项，请给齐 4-5 个有真实风险/收益权衡的选项（每项可带 4-10 字短 hint 标注风格或代价）。
6. timeSystem：准确抽取原作时间单位（如「月」「周」「天」「历史年月」「回合」）、起始时间标签（如「第1月」「第1周·周一」「1898年秋」）、每回合推进说明，以及 3-6 个关键时间节点/考核里程碑（milestones）。
7. styleGuide：准确抽取原作的文风基调（如「半文言与白话交织、报刊书信质感」「内娱爽文+data报告」「写实校园高压节奏」）、目标正文篇幅（minChars/maxChars）、每回合选项数（choiceCount，4-8）、是否允许自由输入（allowCustomChoice）、是否禁用物品栏（disableInventory，若原作明确禁止物品栏必须填 true）、禁忌要素（bannedElements）、以及 4-8 个原作最核心的特色玩法系统（specialSystems，如「D20判定骰」「粉丝超话与打投」「并发待办池」「钱庄账簿」「先辈有言小卡」「伤病康复链」）。
8. endings：抽取原作的 3-8 个明确结局（含 id、title、触发条件 trigger、基调 tone）。
9. initialState：若原作定义了初始资金/银钱（currencies）、初始隐藏值（hiddenStats，如赤诚/风险/体重）、初始关键 NPC 及关系（npcs）、初始待办（todos）或初始行囊信物（initialInventory），一并完整抽出。
10. comicIntro：严格依据原卡 firstMes（或原作核心开局）提炼 3 幕前期交代漫画（每幕中文 title、40-90 字 caption、35-65 词英文 4:3 visualPrompt），三幕画面必须截然不同且忠实原作时代与场景，禁止文字水印与任何 XML/HTML 标签。
只输出严格 JSON：
{
  "title": "6-16字中文游戏名",
  "characterName": "主要互动角色真实姓名或旁白",
  "characterRole": "4-12字角色身份",
  "worldSummary": "60-140字世界观",
  "speechStyle": "20-60字口吻与文风指南（尊重原作语感）",
  "objective": "15-40字当前阶段目标",
  "visualPrompt": "45-85词英文9:16主视觉提示词（2D anime semi-realistic illustration，忠实原作时代/地域/氛围，无文字水印）",
  "locations": [{"id":"loc-1","name":"地点名","description":"一句描写","atmosphere":"氛围","backdropPrompt":"30-55词英文9:16空镜场景背景提示词（NO people, NO characters, no text）"}],
  "stats": [{"id":"stat-1","label":"2-5字属性名","value":50,"min":0,"max":100,"unit":""}],
  "timeSystem": {
    "unit": "月|周|天|年|回合",
    "initialLabel": "如 第1月 / 第1周·周一 / 1898年秋",
    "stepLabel": "每回合推进方式",
    "milestones": [{"at":"如 第12周 / 1900年夏","title":"节点名","effect":"触发的事件或考核"}]
  },
  "styleGuide": {
    "tone": "原作核心文风与语感要求",
    "minChars": 240,
    "maxChars": 650,
    "choiceCount": 5,
    "allowCustomChoice": true,
    "disableInventory": false,
    "bannedElements": ["原作明确禁止的桥段或词"],
    "specialSystems": ["特色系统1","特色系统2","特色系统3","特色系统4"]
  },
  "endings": [{"id":"end-1","title":"结局名","trigger":"触发条件","tone":"good|neutral|bad|legendary"}],
  "initialInventory": [{"id":"inv-1","name":"初始信物/物品","description":"简述","qty":1}],
  "initialState": {
    "npcs": {"NPC名":"初始关系与好感"},
    "currencies": {"资金/银钱":"初始额度"},
    "hiddenStats": {"隐藏值名":0},
    "todos": ["初始待办或悬念"],
    "flags": {"阶段":"开局"}
  },
  "choices": [{"id":"c1","label":"具体选项1","hint":"风格/收益或风险短签"}],
${!raw.firstMes.trim() ? '  "openingNarration": "150-320字忠实于原设定的开场白（原设定无显式开场白时必填）",\n' : ''}  "comicIntro": [
    {"title":"第一幕标题","caption":"40-90字剧情交代","visualPrompt":"35-65词英文4:3场景分镜提示词（no text, no watermark）"},
    {"title":"第二幕标题","caption":"40-90字剧情交代","visualPrompt":"35-65词英文4:3场景分镜提示词（no text, no watermark）"},
    {"title":"第三幕标题","caption":"40-90字剧情交代","visualPrompt":"35-65词英文4:3场景分镜提示词（no text, no watermark）"}
  ]
}`;

  try {
    const compilerMessages: ChatMessage[] = [
      { role: 'system', content: compilerPrompt },
      {
        role: 'user',
        content: JSON.stringify({
          name: raw.sourceKind === 'prompt' ? cleanPromptTitle(raw.name) : raw.name,
          suggestedCharacterName:
            raw.sourceKind === 'prompt' && isSimulatorTitle(featured.name) ? '旁白' : featured.name,
          forbiddenPlayerAliases: featured.userAliases,
          description: raw.description,
          personality: raw.personality,
          scenario: raw.scenario,
          firstMes: raw.firstMes,
          systemPrompt: raw.systemPrompt || '',
          loreEntries: selectLoreForCompiler(raw.loreEntries),
        }),
      },
    ];
    let parsed: Record<string, unknown> | null = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      const messages: ChatMessage[] =
        attempt === 0
          ? compilerMessages
          : [
              ...compilerMessages,
              {
                role: 'user',
                content:
                  '上一次返回的内容无法解析。请重新输出一个完整、合法的 JSON 对象，包含上述全部字段。适当精简每条描述字数，确保 JSON 完整闭合。',
              },
            ];
      const content = await callChatCompletion(apiConfig, messages, 5500, true);
      parsed = parseJsonLoose(content);
      if (parsed) break;
    }
    if (!parsed) throw new Error('AI 连续两次未返回有效的 JSON');

    const locations =
      Array.isArray(parsed.locations) && parsed.locations.length >= 2
        ? (parsed.locations as Array<Record<string, unknown>>).map((l, idx) => ({
            id: String(l.id || `loc-${idx + 1}`),
            name: String(l.name || `场景 ${idx + 1}`),
            description: String(l.description || ''),
            atmosphere: String(l.atmosphere || ''),
            backdropUrl: idx === 0 ? localBase.backdropUrl : '',
            backdropPrompt:
              typeof l.backdropPrompt === 'string' && l.backdropPrompt.trim().length >= 16
                ? l.backdropPrompt.trim()
                : undefined,
            backdropGenerated: false,
          }))
        : localBase.locations;

    // S1: Preserve ALL core stats up to 8 (never truncate to 4!)
    const stats =
      Array.isArray(parsed.stats) && parsed.stats.length >= 2
        ? (parsed.stats as Array<Record<string, unknown>>).slice(0, 8).map((s, idx) => {
            const min = Number.isFinite(Number(s.min)) ? Number(s.min) : 0;
            const rawMax = Number.isFinite(Number(s.max)) ? Number(s.max) : 100;
            const rawVal = Number.isFinite(Number(s.value)) ? Number(s.value) : 50;
            const max = Math.max(min + 1, rawMax, rawVal);
            return {
              id: String(s.id || `stat-${idx + 1}`),
              label: String(s.label || `属性${idx + 1}`).trim(),
              value: Math.max(min, Math.min(max, rawVal)),
              min,
              max,
              ...(typeof s.unit === 'string' && s.unit.trim() ? { unit: s.unit.trim() } : {}),
            };
          })
        : localBase.stats;

    // S2 / S6: Preserve up to 8 initial choices (e.g. 8 family backgrounds / 6 identities / 5 options)
    const choices =
      Array.isArray(parsed.choices) && parsed.choices.length >= 2
        ? (parsed.choices as Array<Record<string, unknown>>).slice(0, 8).map((c, idx) => ({
            id: String(c.id || `ch-${idx + 1}`),
            label: String(c.label || `行动 ${idx + 1}`).trim(),
            ...(typeof c.hint === 'string' && c.hint.trim() ? { hint: c.hint.trim() } : {}),
          })).filter((c) => c.label.length > 0)
        : localBase.choices;

    // S4: Structured timeSystem
    const rawTime = parsed.timeSystem && typeof parsed.timeSystem === 'object'
      ? (parsed.timeSystem as Record<string, unknown>)
      : null;
    const timeSystem = rawTime && typeof rawTime.initialLabel === 'string' && rawTime.initialLabel.trim()
      ? {
          unit: String(rawTime.unit || '回合').trim(),
          initialLabel: rawTime.initialLabel.trim(),
          ...(typeof rawTime.stepLabel === 'string' && rawTime.stepLabel.trim()
            ? { stepLabel: rawTime.stepLabel.trim() }
            : {}),
          milestones: Array.isArray(rawTime.milestones)
            ? (rawTime.milestones as Array<Record<string, unknown>>).slice(0, 8).map((m) => ({
                at: String(m.at || '').trim(),
                title: String(m.title || '').trim(),
                ...(typeof m.effect === 'string' && m.effect.trim() ? { effect: m.effect.trim() } : {}),
              })).filter((m) => m.at && m.title)
            : [],
        }
      : undefined;

    // S9: Structured styleGuide
    const rawStyle = parsed.styleGuide && typeof parsed.styleGuide === 'object'
      ? (parsed.styleGuide as Record<string, unknown>)
      : null;
    const styleGuide = rawStyle
      ? {
          tone: String(rawStyle.tone || parsed.speechStyle || localBase.speechStyle).trim(),
          ...(Number.isFinite(Number(rawStyle.minChars)) && Number(rawStyle.minChars) >= 80
            ? { minChars: Math.min(1200, Math.round(Number(rawStyle.minChars))) }
            : {}),
          ...(Number.isFinite(Number(rawStyle.maxChars)) && Number(rawStyle.maxChars) >= 160
            ? { maxChars: Math.min(1800, Math.round(Number(rawStyle.maxChars))) }
            : {}),
          ...(Number.isFinite(Number(rawStyle.choiceCount))
            ? { choiceCount: Math.max(3, Math.min(8, Math.round(Number(rawStyle.choiceCount)))) }
            : {}),
          allowCustomChoice: rawStyle.allowCustomChoice !== false,
          disableInventory: rawStyle.disableInventory === true,
          bannedElements: Array.isArray(rawStyle.bannedElements)
            ? (rawStyle.bannedElements as unknown[]).map((x) => String(x || '').trim()).filter(Boolean).slice(0, 10)
            : [],
          specialSystems: Array.isArray(rawStyle.specialSystems)
            ? (rawStyle.specialSystems as unknown[]).map((x) => String(x || '').trim()).filter(Boolean).slice(0, 10)
            : [],
        }
      : undefined;

    // S5: Structured endings
    const endings = Array.isArray(parsed.endings)
      ? (parsed.endings as Array<Record<string, unknown>>).slice(0, 10).map((e, idx) => ({
          id: String(e.id || `end-${idx + 1}`),
          title: String(e.title || `结局 ${idx + 1}`).trim(),
          trigger: String(e.trigger || '').trim(),
          tone: (['good', 'neutral', 'bad', 'legendary'].includes(String(e.tone || ''))
            ? String(e.tone)
            : 'good') as 'good' | 'neutral' | 'bad' | 'legendary',
        })).filter((e) => e.title && e.trigger)
      : [];

    // S8: Inventory respecting disableInventory & initialInventory
    const parsedInitialInv = Array.isArray(parsed.initialInventory)
      ? (parsed.initialInventory as Array<Record<string, unknown>>).slice(0, 10).map((it, idx) => ({
          id: String(it.id || `inv-${idx + 1}`),
          name: String(it.name || '').trim(),
          description: String(it.description || '').trim(),
          qty: Number.isFinite(Number(it.qty)) && Number(it.qty) > 0 ? Math.round(Number(it.qty)) : 1,
        })).filter((it) => it.name)
      : [];
    const inventory = styleGuide?.disableInventory
      ? []
      : parsedInitialInv.length > 0
        ? parsedInitialInv
        : localBase.inventory;

    // S3: Initial persistent state
    const rawInitState = parsed.initialState && typeof parsed.initialState === 'object'
      ? (parsed.initialState as Record<string, unknown>)
      : null;
    const toStrRecord = (v: unknown): Record<string, string> => {
      if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
      const out: Record<string, string> = {};
      for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
        const ks = k.trim();
        const vs = String(val ?? '').trim();
        if (ks && vs) out[ks] = vs;
      }
      return out;
    };
    const toNumRecord = (v: unknown): Record<string, number> => {
      if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
      const out: Record<string, number> = {};
      for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
        const ks = k.trim();
        const n = Number(val);
        if (ks && Number.isFinite(n)) out[ks] = n;
      }
      return out;
    };
    const persistentState = rawInitState
      ? {
          memorySummary: '',
          npcs: toStrRecord(rawInitState.npcs),
          currencies: toStrRecord(rawInitState.currencies),
          hiddenStats: toNumRecord(rawInitState.hiddenStats),
          todos: Array.isArray(rawInitState.todos)
            ? (rawInitState.todos as unknown[]).map((x) => String(x || '').trim()).filter(Boolean).slice(0, 12)
            : [],
          usedEvents: [],
          flags: toStrRecord(rawInitState.flags),
        }
      : { memorySummary: '', npcs: {}, currencies: {}, hiddenStats: {}, todos: [], usedEvents: [], flags: {} };

    const rawAiName = typeof parsed.characterName === 'string'
      ? (raw.sourceKind === 'prompt' ? cleanPromptTitle(parsed.characterName) : parsed.characterName.trim())
      : '';
    const validPromptName = (name: string) =>
      raw.sourceKind !== 'prompt' || (Boolean(name) && !isSimulatorTitle(name) && name !== cleanPromptTitle(raw.name));
    const characterName =
      rawAiName && validPromptName(rawAiName) && !isBadCharacterName(rawAiName, featured.userAliases)
        ? rawAiName
        : featured.name && validPromptName(featured.name)
          ? featured.name
          : raw.sourceKind === 'prompt'
            ? '旁白'
            : localBase.characterName;
    const hasOriginalOpening = Boolean(raw.firstMes && raw.firstMes.trim());
    let aiNarration = typeof parsed.openingNarration === 'string' ? parsed.openingNarration.trim() : '';
    if (raw.sourceKind === 'prompt' && aiNarration.length < 24) {
      aiNarration = '';
    }
    const aiSpeech = typeof parsed.openingSpeech === 'string' ? parsed.openingSpeech.trim() : '';
    const useAiOpening = !hasOriginalOpening && Boolean(aiNarration || aiSpeech);
    const openingNarration = useAiOpening
      ? aiNarration || (raw.sourceKind === 'prompt' ? localBase.currentNarration : '')
      : localBase.currentNarration;
    const openingSpeech = useAiOpening ? aiSpeech : localBase.currentSpeech;
    const compiledTitle = raw.sourceKind === 'prompt'
      ? cleanPromptTitle(String(parsed.title || localBase.title)) || localBase.title
      : String(parsed.title || localBase.title);
    const comicPanels =
      Array.isArray(parsed.comicIntro) && parsed.comicIntro.length >= 2
        ? (parsed.comicIntro as Array<Record<string, unknown>>).slice(0, 3).map((p, idx) => {
            const actTitle = cleanPromptTitle(sanitizeCardText(String(p.title || `第 ${idx + 1} 幕`), characterName)) || `第 ${idx + 1} 幕`;
            const actCaption = sanitizeCardText(String(p.caption || ''), characterName);
            const rawVp = typeof p.visualPrompt === 'string' ? p.visualPrompt.trim() : '';
            return {
              act: idx + 1,
              title: actTitle,
              caption: actCaption,
              image: localBase.portraitUrl || localBase.backdropUrl,
              framing: (['wide', 'mid', 'close'] as const)[idx] || 'mid',
              visualPrompt:
                rawVp.length >= 16
                  ? rawVp
                  : buildFallbackComicVisualPrompt(compiledTitle, actTitle, actCaption, idx),
              imageGenerated: false,
            };
          }).filter((p) => p.caption.length >= 6)
        : [];
    const comicIntro =
      comicPanels.length >= 2
        ? comicPanels
        : buildThreeActsFromOpening(
            openingNarration || localBase.currentNarration,
            compiledTitle,
            characterName,
            localBase.portraitUrl || localBase.backdropUrl
          );

    const openingParagraphs = useAiOpening
      ? [openingNarration, aiSpeech ? `“${aiSpeech}”` : ''].filter(Boolean)
      : localBase.log[0]?.paragraphs || [openingNarration].filter(Boolean);

    const compiled: GamePackage = {
      ...localBase,
      title: compiledTitle,
      characterName,
      characterRole: String(parsed.characterRole || localBase.characterRole),
      cast: localBase.cast.map((m, i) =>
        i === 0 ? { ...m, name: characterName, role: String(parsed.characterRole || m.role) } : m
      ),
      worldSummary: String(parsed.worldSummary || localBase.worldSummary),
      speechStyle: String(parsed.speechStyle || localBase.speechStyle),
      objective: String(parsed.objective || localBase.objective),
      timeLabel: timeSystem?.initialLabel || localBase.timeLabel,
      ...(timeSystem ? { timeSystem } : {}),
      ...(styleGuide ? { styleGuide } : {}),
      ...(endings.length > 0 ? { endings } : {}),
      persistentState,
      activeEnding: null,
      currentLocationId: locations[0].id,
      locations,
      stats,
      inventory,
      currentNarration: openingNarration,
      currentSpeaker: characterName,
      currentSpeech: openingSpeech,
      choices,
      comicIntro,
      visualPrompt:
        typeof parsed.visualPrompt === 'string' && parsed.visualPrompt.trim().length >= 16
          ? parsed.visualPrompt.trim()
          : localBase.visualPrompt,
      log: [
        {
          id: `open-${Date.now().toString(36)}`,
          role: 'narrator',
          speaker: characterName,
          paragraphs: openingParagraphs,
          turn: 0,
          locationName: locations[0].name,
          timestamp: Date.now(),
        },
      ],
    };

    return { game: compiled, usedAi: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'AI 编译超时';
    throw new Error(
      `AI 编译未能完整解析当前设定（${msg}）。为避免降级成简陋模板已中止生成，请稍后重试。`
    );
  }
}
