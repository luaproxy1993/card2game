import { createFallbackPortrait, DEMO_ART } from './artwork';
import type {
  ApiConfig,
  GamePackage,
  GameShellMode,
  ImportedCardRaw,
  LocationDef,
  StatDef,
  ThemeId,
} from '../types';

export const NATURAL_SPOKEN_CHINESE_RULE = `【中文对白硬性规范】
1. 角色说出口的台词（speech）必须像真人在生活里自然开口说话，简短、口语、带情绪和人设分寸（例如：「你别站水里，过来。」「茶还热着，自己倒。」）。
2. 严禁在台词里复述环境、播报场景或写舞台说明（反例：「雨从圆窗打进来了。你先站到书架那边，离开地上的水。」——绝对禁止！）。
3. 画面、动作、神态与环境变化全部放进 narration 字段（1-2 句），speech 字段只放角色真正说出口的话（1-3 句）。`;

const THEME_DEFAULT_BACKDROP: Record<ThemeId, string> = {
  'british-study': DEMO_ART.studyBackdrop,
  'midnight-theater': DEMO_ART.stationBackdrop,
  'neon-rain': DEMO_ART.stationBackdrop,
  'ink-parchment': DEMO_ART.manorBackdrop,
};

const THEME_ACCENT: Record<ThemeId, string> = {
  'british-study': '#c89b54',
  'midnight-theater': '#e0a458',
  'neon-rain': '#4fd1c5',
  'ink-parchment': '#b83b2a',
};

function defaultStatsForMode(mode: GameShellMode): StatDef[] {
  if (mode === 'adventure') {
    return [
      { id: 'clues', label: '线索', value: 10, min: 0, max: 100 },
      { id: 'sanity', label: '镇定', value: 85, min: 0, max: 100 },
      { id: 'trust', label: '信任', value: 30, min: 0, max: 100 },
    ];
  }
  if (mode === 'raising') {
    return [
      { id: 'reputation', label: '声望', value: 25, min: 0, max: 100 },
      { id: 'resource', label: '筹码', value: 30, min: 0, max: 100 },
      { id: 'bond', label: '好感', value: 35, min: 0, max: 100 },
    ];
  }
  return [
    { id: 'affection', label: '好感', value: 38, min: 0, max: 100 },
    { id: 'trust', label: '默契', value: 30, min: 0, max: 100 },
    { id: 'mood', label: '氛围', value: 50, min: 0, max: 100 },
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
      {
        id: 'loc-main',
        name: '初遇现场',
        description: snippet || '灯光微暗的入口，空气里留着刚发生过什么事的痕迹。',
        atmosphere: '脚步声回荡，细节藏在角落里。',
        backdropUrl,
      },
      {
        id: 'loc-inner',
        name: '内室档案处',
        description: '桌上散着几份没来得及收起的纸页和旧物件。',
        atmosphere: '安静、偏冷，适合翻找线索。',
        backdropUrl,
      },
      {
        id: 'loc-corridor',
        name: '长廊尽头',
        description: '通往外界或更深处的通道，灯影拉得很长。',
        atmosphere: '风从缝隙钻进来，带着潮气。',
        backdropUrl,
      },
    ];
  }
  if (mode === 'raising') {
    return [
      {
        id: 'loc-main',
        name: '议事主厅',
        description: snippet || '各方人物来往交锋的核心场所，每句话都算数。',
        atmosphere: '表面客气，暗里都在估量筹码。',
        backdropUrl,
      },
      {
        id: 'loc-study',
        name: '私密书房',
        description: '可以摊开账目、交换底牌或单独深聊的地方。',
        atmosphere: '茶香微沉，适合谈真正的条件。',
        backdropUrl,
      },
      {
        id: 'loc-garden',
        name: '回廊庭院',
        description: '远离视线的小径，适合探听风声或缓一口气。',
        atmosphere: '晚风微凉，能听见远处人声。',
        backdropUrl,
      },
    ];
  }
  return [
    {
      id: 'loc-main',
      name: '主场景',
      description: snippet || '光线柔和的私密空间，只有你们两个人。',
      atmosphere: '节奏放慢，适合近距离对话。',
      backdropUrl,
    },
    {
      id: 'loc-window',
      name: '窗边角落',
      description: '靠近窗台的座位，能看清外面的天色变化。',
      atmosphere: '安静、舒适，容易卸下防备。',
      backdropUrl,
    },
    {
      id: 'loc-walk',
      name: '户外小径',
      description: '出门透透气、并肩散步的地方。',
      atmosphere: '微风拂过，话题更容易自然展开。',
      backdropUrl,
    },
  ];
}

function splitFirstMes(firstMes: string, charName: string): { narration: string; speech: string } {
  const cleaned = firstMes.replace(/\{\{char\}\}/gi, charName).replace(/\{\{user\}\}/gi, '你').trim();
  if (!cleaned) {
    return {
      narration: `${charName}抬眼看向你，停下了手里的动作。`,
      speech: '总算来了？先坐吧，有件事正好想问你。',
    };
  }
  // Extract quoted speech if present
  const quoteMatch = cleaned.match(/[「“"]([^」”"]{4,160})[」”"]/);
  if (quoteMatch) {
    const speech = quoteMatch[1].trim();
    const rest = cleaned.replace(quoteMatch[0], '').replace(/[*_]+/g, '').trim();
    return {
      narration: rest.slice(0, 120) || `${charName}看着你，神色平静地开口。`,
      speech,
    };
  }
  if (cleaned.length <= 90) {
    return {
      narration: `${charName}转过身，目光落到你身上。`,
      speech: cleaned,
    };
  }
  return {
    narration: cleaned.slice(0, 96) + '……',
    speech: '别光站着看，过来坐吧，咱们慢慢聊。',
  };
}

export function extractRawFromPromptText(promptText: string): ImportedCardRaw {
  const text = promptText.trim();
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let name = '未命名主角';
  const nameMatch = text.match(/(?:角色名?|主角|NPC|名字|姓名)[：:\s]+([^\n，,。；;]{1,18})/);
  if (nameMatch) {
    name = nameMatch[1].trim();
  } else if (lines[0] && lines[0].length <= 18) {
    name = lines[0].replace(/^[#【\[]+|[】\]]+$/g, '').trim() || name;
  }

  return {
    name,
    description: text.slice(0, 1400),
    personality: '鲜明、有主见、自然口语表达',
    scenario: lines.slice(0, 3).join(' ').slice(0, 220),
    firstMes: '',
    mesExample: '',
    loreEntries: [],
    tags: ['文游指令'],
    sourceKind: 'prompt',
  };
}

/**
 * Deterministic on-device compiler so drag-and-drop NEVER dead-ends,
 * even when no API key or proxy is configured yet.
 */
export function compileCardLocally(
  raw: ImportedCardRaw,
  shellMode: GameShellMode,
  theme: ThemeId
): GamePackage {
  if (raw.rawGamePackage) {
    return {
      ...raw.rawGamePackage,
      theme,
      shellMode,
      portraitUrl: raw.portraitDataUrl || raw.rawGamePackage.portraitUrl,
    };
  }

  const charName = raw.name.trim() || '神秘角色';
  const backdropUrl = THEME_DEFAULT_BACKDROP[theme];
  const portraitUrl =
    raw.portraitDataUrl || createFallbackPortrait(charName, THEME_ACCENT[theme]);
  const { narration, speech } = splitFirstMes(raw.firstMes, charName);
  const locations = defaultLocationsForMode(shellMode, raw.scenario || raw.description, backdropUrl);
  const stats = defaultStatsForMode(shellMode);
  const modeLabel =
    shellMode === 'adventure' ? '探索冒险' : shellMode === 'raising' ? '数值养成' : '剧场陪伴';

  const summary = [raw.description, raw.scenario, ...raw.loreEntries.slice(0, 3)]
    .filter(Boolean)
    .join('\n')
    .slice(0, 1200);

  const systemPrompt = `你正在运行一个互动文字游戏，扮演角色「${charName}」。
【角色与世界观】
${summary || '原创互动剧场'}
【性格与说话风格】
${raw.personality || '鲜活自然、有自己的脾气与主见'}
${NATURAL_SPOKEN_CHINESE_RULE}`;

  return {
    id: `c2g-${Date.now().toString(36)}`,
    title: `${charName} · ${modeLabel}`,
    subtitle: `${modeLabel} · 由 ${raw.sourceKind === 'png' ? 'PNG 角色卡' : raw.sourceKind === 'json' ? 'JSON 角色卡' : '文游指令'} 编译`,
    shellMode,
    theme,
    characterName: charName,
    characterRole: raw.tags[0] || modeLabel + '核心角色',
    portraitUrl,
    backdropUrl,
    worldSummary: summary || `与${charName}展开的一段互动故事。`,
    speechStyle: raw.personality || '自然口语、简短利落、符合角色性格',
    systemPrompt,
    turn: 1,
    timeLabel: '第 1 回合 · 开场',
    objective:
      shellMode === 'adventure'
        ? `与${charName}交谈并调查当前场景，找出隐藏线索。`
        : shellMode === 'raising'
          ? `与${charName}周旋合作，稳步提升关键数值与筹码。`
          : `顺着${charName}的话题接下去，摸清对方的真实想法。`,
    currentLocationId: locations[0].id,
    locations,
    stats,
    inventory: [
      { id: 'item-note', name: '随身便签', description: '记着你刚整理好的关键信息。', qty: 1 },
      { id: 'item-token', name: '旧信物', description: '或许能在合适的时候递给对方看。', qty: 1 },
    ],
    currentNarration: narration,
    currentSpeaker: charName,
    currentSpeech: speech,
    choices: [
      { id: 'init-1', label: `顺着${charName}的话接茬，顺便打量对方神色`, hint: '自然推进' },
      { id: 'init-2', label: '先环顾周围环境，留意有没有值得在意的物件', hint: '探索细节' },
      { id: 'init-3', label: `直接抛出一个出其不意的问题试探${charName}`, hint: '拉高张力' },
    ],
    history: [
      {
        turn: 1,
        narration,
        speaker: charName,
        speech,
        locationName: locations[0].name,
        timestamp: Date.now(),
      },
    ],
    createdAt: Date.now(),
    sourceKind: raw.sourceKind,
  };
}

function parseJsonLoose(text: string): Record<string, unknown> {
  const cleaned = text.trim();
  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : cleaned;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as Record<string, unknown>;
  }
  return JSON.parse(candidate) as Record<string, unknown>;
}

export async function callChatCompletion(
  apiConfig: ApiConfig,
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  maxTokens = 1000
): Promise<string> {
  if (apiConfig.mode === 'sponsor') {
    if (!apiConfig.sponsorProxyUrl.trim()) {
      throw new Error('尚未填写作者请客代理地址（可在 API 设置中填写或切换到自带 Key / 离线体验）');
    }
    const endpoint = apiConfig.sponsorProxyUrl.replace(/\/+$/, '') + '/api/chat';
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: apiConfig.model || 'deepseek-chat',
        messages,
        max_tokens: Math.min(maxTokens, 1200),
        temperature: 0.8,
      }),
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new Error(`代理接口返回 ${resp.status}${errText ? '：' + errText.slice(0, 120) : ''}`);
    }
    const data = (await resp.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.choices?.[0]?.message?.content;
    if (!content) throw new Error('代理返回内容为空');
    return content;
  }

  if (apiConfig.mode === 'byok') {
    if (!apiConfig.apiKey.trim()) {
      throw new Error('请先在 API 设置中填入你的 API Key');
    }
    const base = (apiConfig.baseUrl || 'https://api.deepseek.com').replace(/\/+$/, '');
    const url = base.endsWith('/v1') ? `${base}/chat/completions` : `${base}/v1/chat/completions`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiConfig.apiKey.trim()}`,
      },
      body: JSON.stringify({
        model: apiConfig.model || 'deepseek-chat',
        messages,
        max_tokens: Math.min(maxTokens, 1200),
        temperature: 0.8,
      }),
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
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

/**
 * Compiles any card/prompt into a rich structured GamePackage using AI when live API is configured,
 * gracefully falling back to local compilation if offline or API fails.
 */
export async function compileCardToGame(
  raw: ImportedCardRaw,
  shellMode: GameShellMode,
  theme: ThemeId,
  apiConfig: ApiConfig
): Promise<{ game: GamePackage; usedAi: boolean; notice?: string }> {
  const localBase = compileCardLocally(raw, shellMode, theme);
  if (raw.rawGamePackage || apiConfig.mode === 'offline') {
    return { game: localBase, usedAi: false };
  }
  if (apiConfig.mode === 'sponsor' && !apiConfig.sponsorProxyUrl.trim()) {
    return {
      game: localBase,
      usedAi: false,
      notice: '已用本地引擎即时编译开玩；配置代理或 API Key 后可启用实时 AI 导演。',
    };
  }
  if (apiConfig.mode === 'byok' && !apiConfig.apiKey.trim()) {
    return {
      game: localBase,
      usedAi: false,
      notice: '未填 API Key，已用本地引擎即时编译；随时可在右上角填入 Key 切换 AI 实时演算。',
    };
  }

  const modeDesc =
    shellMode === 'adventure'
      ? '探索冒险（重线索、场景切换与悬疑推进）'
      : shellMode === 'raising'
        ? '数值养成（重资源/声望/关系博弈与阶段目标）'
        : '剧场陪伴（重情绪张力、生活感对话与亲密默契）';

  const compilerPrompt = `你是 Card2Game 游戏编译器。请把下面导入的角色卡/文游设定编译成一个结构化、可立即游玩的简体中文互动游戏 JSON。
玩法模式：${modeDesc}
${NATURAL_SPOKEN_CHINESE_RULE}

请只输出严格合法的 JSON 对象（不要加解释文字），字段如下：
{
  "title": "有吸引力的中文游戏名（6-16字）",
  "characterName": "主角名字",
  "characterRole": "一句话身份标签（4-12字）",
  "worldSummary": "简明世界观与局势（60-140字）",
  "speechStyle": "角色口吻指南（20-50字）",
  "timeLabel": "开场时间与气氛短标签，如：周五 · 21:30 · 细雨",
  "objective": "当前明确目标（15-36字）",
  "locations": [
    { "id": "loc-1", "name": "地点名", "description": "一句话场景描写", "atmosphere": "氛围短语" }
  ],
  "stats": [
    { "id": "stat-1", "label": "数值名（2-4字）", "value": 35, "min": 0, "max": 100 }
  ],
  "inventory": [
    { "id": "inv-1", "name": "物品名", "description": "一句用途或来历", "qty": 1 }
  ],
  "openingNarration": "开场画面/动作旁白（1-2句，客观克制）",
  "openingSpeech": "角色第一句自然口语台词（短句，绝对不能复述场景）",
  "choices": [
    { "id": "ch-1", "label": "玩家行动选项（10-24字）", "hint": "2-4字倾向提示" }
  ]
}
要求：locations 3个，stats 3个，inventory 2-3个，choices 3个。`;

  const cardBrief = JSON.stringify(
    {
      name: raw.name,
      description: raw.description.slice(0, 1200),
      personality: raw.personality.slice(0, 400),
      scenario: raw.scenario.slice(0, 500),
      firstMes: raw.firstMes.slice(0, 400),
      lore: raw.loreEntries.slice(0, 4),
    },
    null,
    2
  );

  try {
    const content = await callChatCompletion(
      apiConfig,
      [
        { role: 'system', content: compilerPrompt },
        { role: 'user', content: cardBrief },
      ],
      1100
    );
    const parsed = parseJsonLoose(content);

    const locations =
      Array.isArray(parsed.locations) && parsed.locations.length >= 2
        ? (parsed.locations as Array<Record<string, unknown>>).slice(0, 4).map((l, idx) => ({
            id: String(l.id || `loc-${idx + 1}`),
            name: String(l.name || `场景 ${idx + 1}`),
            description: String(l.description || ''),
            atmosphere: String(l.atmosphere || ''),
            backdropUrl: localBase.backdropUrl,
          }))
        : localBase.locations;

    const stats =
      Array.isArray(parsed.stats) && parsed.stats.length >= 2
        ? (parsed.stats as Array<Record<string, unknown>>).slice(0, 4).map((s, idx) => ({
            id: String(s.id || `stat-${idx + 1}`),
            label: String(s.label || `属性${idx + 1}`),
            value: Number.isFinite(Number(s.value)) ? Number(s.value) : 35,
            min: Number.isFinite(Number(s.min)) ? Number(s.min) : 0,
            max: Number.isFinite(Number(s.max)) ? Number(s.max) : 100,
          }))
        : localBase.stats;

    const inventory =
      Array.isArray(parsed.inventory) && parsed.inventory.length >= 1
        ? (parsed.inventory as Array<Record<string, unknown>>).slice(0, 5).map((item, idx) => ({
            id: String(item.id || `inv-${idx + 1}`),
            name: String(item.name || '随身物件'),
            description: String(item.description || ''),
            qty: Math.max(1, Number(item.qty) || 1),
          }))
        : localBase.inventory;

    const choices =
      Array.isArray(parsed.choices) && parsed.choices.length >= 2
        ? (parsed.choices as Array<Record<string, unknown>>).slice(0, 4).map((c, idx) => ({
            id: String(c.id || `ch-${idx + 1}`),
            label: String(c.label || `继续行动 ${idx + 1}`),
            hint: c.hint ? String(c.hint) : undefined,
          }))
        : localBase.choices;

    const characterName = String(parsed.characterName || localBase.characterName);
    const openingNarration = String(parsed.openingNarration || localBase.currentNarration);
    const openingSpeech = String(parsed.openingSpeech || localBase.currentSpeech);
    const worldSummary = String(parsed.worldSummary || localBase.worldSummary);
    const speechStyle = String(parsed.speechStyle || localBase.speechStyle);

    const compiled: GamePackage = {
      ...localBase,
      title: String(parsed.title || localBase.title),
      characterName,
      characterRole: String(parsed.characterRole || localBase.characterRole),
      worldSummary,
      speechStyle,
      systemPrompt: `你扮演角色「${characterName}」（${String(parsed.characterRole || localBase.characterRole)}）。
【世界观】${worldSummary}
【说话风格】${speechStyle}
${NATURAL_SPOKEN_CHINESE_RULE}`,
      timeLabel: String(parsed.timeLabel || localBase.timeLabel),
      objective: String(parsed.objective || localBase.objective),
      currentLocationId: locations[0].id,
      locations,
      stats,
      inventory,
      currentNarration: openingNarration,
      currentSpeaker: characterName,
      currentSpeech: openingSpeech,
      choices,
      history: [
        {
          turn: 1,
          narration: openingNarration,
          speaker: characterName,
          speech: openingSpeech,
          locationName: locations[0].name,
          timestamp: Date.now(),
        },
      ],
    };

    return { game: compiled, usedAi: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'AI 编译超时';
    return {
      game: localBase,
      usedAi: false,
      notice: `AI 编译暂未连通（${msg}），已自动切换本地即时编译，可先直接试玩。`,
    };
  }
}
