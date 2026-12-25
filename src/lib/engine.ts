import { callChatCompletion, NATURAL_SPOKEN_CHINESE_RULE } from './compiler';
import type { ApiConfig, ChoiceOption, GamePackage, InventoryItem, StatDeltaToast } from '../types';

export interface TurnResult {
  nextGame: GamePackage;
  deltas: StatDeltaToast[];
  usedAi: boolean;
  notice?: string;
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(n)));
}

function applyStatChanges(
  game: GamePackage,
  changes?: Record<string, number>
): { stats: GamePackage['stats']; deltas: StatDeltaToast[]; deltaRecord: Record<string, number> } {
  const deltas: StatDeltaToast[] = [];
  const deltaRecord: Record<string, number> = {};
  if (!changes) {
    return { stats: game.stats, deltas, deltaRecord };
  }
  const nextStats = game.stats.map((s) => {
    const rawDelta = changes[s.id] ?? changes[s.label];
    if (typeof rawDelta !== 'number' || !Number.isFinite(rawDelta) || rawDelta === 0) {
      return s;
    }
    const nextVal = clamp(s.value + rawDelta, s.min, s.max);
    const actualDelta = nextVal - s.value;
    if (actualDelta !== 0) {
      deltas.push({
        id: `${s.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label: s.label,
        delta: actualDelta,
      });
      deltaRecord[s.label] = actualDelta;
    }
    return { ...s, value: nextVal };
  });
  return { stats: nextStats, deltas, deltaRecord };
}

function mergeInventory(
  current: InventoryItem[],
  addItems?: InventoryItem[],
  removeIds?: string[]
): InventoryItem[] {
  let next = [...current];
  if (removeIds && removeIds.length > 0) {
    next = next.filter((it) => !removeIds.includes(it.id) && !removeIds.includes(it.name));
  }
  if (addItems && addItems.length > 0) {
    for (const item of addItems) {
      const idx = next.findIndex((x) => x.id === item.id || x.name === item.name);
      if (idx >= 0) {
        next[idx] = { ...next[idx], qty: next[idx].qty + (item.qty || 1) };
      } else {
        next.push({
          id: item.id || `item-${Date.now().toString(36)}`,
          name: item.name,
          description: item.description || '刚获得的物件。',
          qty: item.qty || 1,
        });
      }
    }
  }
  return next;
}

function runOfflineTurn(game: GamePackage, actionText: string): TurnResult {
  const nextTurn = game.turn + 1;
  const lower = actionText.toLowerCase();

  // Check scripted branches first (demo cards have rich multi-turn scripts)
  if (game.scriptedBranches && game.scriptedBranches.length > 0) {
    const matched =
      game.scriptedBranches.find((b) =>
        b.keywords.some((kw) => lower.includes(kw.toLowerCase()))
      ) || game.scriptedBranches[(nextTurn - 2) % game.scriptedBranches.length];

    const { stats, deltas, deltaRecord } = applyStatChanges(game, matched.statChanges);
    const nextLocId =
      matched.locationId && game.locations.some((l) => l.id === matched.locationId)
        ? matched.locationId
        : game.currentLocationId;
    const locObj = game.locations.find((l) => l.id === nextLocId) || game.locations[0];
    const inventory = mergeInventory(game.inventory, matched.addItems);

    const nextGame: GamePackage = {
      ...game,
      turn: nextTurn,
      timeLabel: game.timeLabel.includes('回合')
        ? `第 ${nextTurn} 回合`
        : game.timeLabel.replace(/第 \d+ 日/, `第 ${Math.min(7, nextTurn)} 日`),
      currentLocationId: nextLocId,
      stats,
      inventory,
      objective: matched.objective || game.objective,
      currentNarration: matched.narration,
      currentSpeaker: game.characterName,
      currentSpeech: matched.speech,
      choices: matched.choices,
      history: [
        ...game.history,
        {
          turn: nextTurn,
          playerAction: actionText,
          narration: matched.narration,
          speaker: game.characterName,
          speech: matched.speech,
          locationName: locObj.name,
          statDeltas: Object.keys(deltaRecord).length ? deltaRecord : undefined,
          timestamp: Date.now(),
        },
      ],
    };
    return { nextGame, deltas, usedAi: false };
  }

  // Generic natural spoken Chinese fallback for custom user-imported cards in offline mode
  const primaryStat = game.stats[0];
  const secondaryStat = game.stats[1];
  const changes: Record<string, number> = {};
  if (primaryStat) changes[primaryStat.id] = 4 + (nextTurn % 4);
  if (secondaryStat && nextTurn % 2 === 0) changes[secondaryStat.id] = 3;

  const locIdx = (nextTurn - 1) % game.locations.length;
  const nextLoc = game.locations[locIdx] || game.locations[0];

  const responses: Array<{ narration: string; speech: string; choices: ChoiceOption[] }> = [
    {
      narration: `听完你的做法，${game.characterName}略微停顿了半秒，神色松动了些，抬手指了指旁边的空位。`,
      speech: '行，算你反应快。先别急着下结论，坐下把刚才那点细节再说说。',
      choices: [
        { id: `o-${nextTurn}-1`, label: '顺势坐近些，追问对方一直没说出口的事', hint: '深入对话' },
        { id: `o-${nextTurn}-2`, label: `提议换去「${nextLoc.name}」看看情况`, hint: '切换场景' },
        { id: `o-${nextTurn}-3`, label: '先亮出自己手里的随身物件试探态度', hint: '交出筹码' },
      ],
    },
    {
      narration: `${game.characterName}顺着你的视线看过去，轻笑了一声，语气温和了一点。`,
      speech: '你倒是比我想的细心。这事没表面上那么简单，真要继续往下查，你可得跟紧我。',
      choices: [
        { id: `o-${nextTurn}-1`, label: '直接表态：“我跟你一起查到底。”', hint: '拉高默契' },
        { id: `o-${nextTurn}-2`, label: '反问对方为什么愿意现在告诉我这些', hint: '试探底线' },
        { id: `o-${nextTurn}-3`, label: '先稳住局势，整理目前掌握的线索', hint: '稳步推进' },
      ],
    },
    {
      narration: `空气安静了两秒，${game.characterName}收回目光，把桌上的东西往你这边推了一点。`,
      speech: '好吧，算我欠你一个人情。接下来的路怎么走，这次换你拿主意。',
      choices: [
        { id: `o-${nextTurn}-1`, label: '趁机定下下一步行动计划', hint: '掌控节奏' },
        { id: `o-${nextTurn}-2`, label: '轻松开句玩笑，缓和一下紧绷的气氛', hint: '提升好感' },
        { id: `o-${nextTurn}-3`, label: '去附近再转一圈，确认有没有遗漏', hint: '继续探索' },
      ],
    },
  ];

  const picked = responses[nextTurn % responses.length];
  const { stats, deltas, deltaRecord } = applyStatChanges(game, changes);

  const nextGame: GamePackage = {
    ...game,
    turn: nextTurn,
    timeLabel: `第 ${nextTurn} 回合`,
    stats,
    currentNarration: picked.narration,
    currentSpeaker: game.characterName,
    currentSpeech: picked.speech,
    choices: picked.choices,
    history: [
      ...game.history,
      {
        turn: nextTurn,
        playerAction: actionText,
        narration: picked.narration,
        speaker: game.characterName,
        speech: picked.speech,
        locationName:
          game.locations.find((l) => l.id === game.currentLocationId)?.name || game.locations[0].name,
        statDeltas: Object.keys(deltaRecord).length ? deltaRecord : undefined,
        timestamp: Date.now(),
      },
    ],
  };
  return { nextGame, deltas, usedAi: false };
}

function parseJsonLoose(text: string): Record<string, unknown> {
  const cleaned = text.trim();
  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : cleaned;
  const first = candidate.indexOf('{');
  const last = candidate.lastIndexOf('}');
  if (first >= 0 && last > first) {
    return JSON.parse(candidate.slice(first, last + 1)) as Record<string, unknown>;
  }
  return JSON.parse(candidate) as Record<string, unknown>;
}

export async function runGameTurn(
  game: GamePackage,
  actionText: string,
  apiConfig: ApiConfig
): Promise<TurnResult> {
  if (
    apiConfig.mode === 'offline' ||
    (apiConfig.mode === 'sponsor' && !apiConfig.sponsorProxyUrl.trim()) ||
    (apiConfig.mode === 'byok' && !apiConfig.apiKey.trim())
  ) {
    return runOfflineTurn(game, actionText);
  }

  const currentLoc =
    game.locations.find((l) => l.id === game.currentLocationId) || game.locations[0];
  const recentHistory = game.history
    .slice(-7)
    .map(
      (h) =>
        `[回合${h.turn} @${h.locationName}]${h.playerAction ? ` 玩家：${h.playerAction} |` : ''} 旁白：${h.narration} | ${h.speaker}：「${h.speech}」`
    )
    .join('\n');

  const systemPrompt = `${game.systemPrompt}

${NATURAL_SPOKEN_CHINESE_RULE}

【当前游戏状态】
- 游戏：《${game.title}》（${game.shellMode}）
- 角色：${game.characterName}（${game.characterRole}）
- 当前地点：${currentLoc.name}（id: ${currentLoc.id}）— ${currentLoc.description}
- 可用地点：${game.locations.map((l) => `${l.id}:${l.name}`).join(' / ')}
- 当前数值：${game.stats.map((s) => `${s.id}(${s.label})=${s.value}`).join(', ')}
- 当前背包：${game.inventory.map((i) => `${i.name}x${i.qty}`).join('、') || '空'}
- 当前目标：${game.objective}

请严格只输出 JSON（不要加多余解释）：
{
  "narration": "1-2句简洁客观的画面与神态旁白",
  "speaker": "${game.characterName}",
  "speech": "角色说出口的自然中文口语台词（1-3句，绝不复述场景）",
  "locationId": "若切换场景则填可用地点 id，否则留空或填当前 id",
  "timeLabel": "可选：更新后的简短时间/回合标签",
  "objective": "可选：更新后的当前目标",
  "statChanges": { "${game.stats[0]?.id || 'affection'}": 5 },
  "addItems": [{ "id": "item-x", "name": "物品名", "description": "简短说明", "qty": 1 }],
  "choices": [
    { "id": "c1", "label": "具体有趣的行动选项1", "hint": "2-4字提示" },
    { "id": "c2", "label": "具体有趣的行动选项2", "hint": "2-4字提示" },
    { "id": "c3", "label": "具体有趣的行动选项3", "hint": "2-4字提示" }
  ]
}`;

  try {
    const content = await callChatCompletion(
      apiConfig,
      [
        { role: 'system', content: systemPrompt },
        {
          role: 'user',
          content: `近期剧情：\n${recentHistory}\n\n玩家本回合行动：${actionText}`,
        },
      ],
      900
    );

    const parsed = parseJsonLoose(content);
    const nextTurn = game.turn + 1;
    const rawStatChanges =
      parsed.statChanges && typeof parsed.statChanges === 'object'
        ? (parsed.statChanges as Record<string, number>)
        : undefined;
    const { stats, deltas, deltaRecord } = applyStatChanges(game, rawStatChanges);

    const candidateLocId = typeof parsed.locationId === 'string' ? parsed.locationId : '';
    const nextLocId = game.locations.some((l) => l.id === candidateLocId)
      ? candidateLocId
      : game.currentLocationId;
    const nextLocObj = game.locations.find((l) => l.id === nextLocId) || currentLoc;

    const addItems = Array.isArray(parsed.addItems)
      ? (parsed.addItems as InventoryItem[]).filter((x) => x && x.name)
      : undefined;
    const removeItems = Array.isArray(parsed.removeItems)
      ? (parsed.removeItems as string[])
      : undefined;
    const inventory = mergeInventory(game.inventory, addItems, removeItems);

    const choices: ChoiceOption[] =
      Array.isArray(parsed.choices) && parsed.choices.length >= 2
        ? (parsed.choices as Array<Record<string, unknown>>).slice(0, 4).map((c, idx) => ({
            id: String(c.id || `ai-${nextTurn}-${idx + 1}`),
            label: String(c.label || `继续行动 ${idx + 1}`),
            hint: c.hint ? String(c.hint) : undefined,
          }))
        : game.choices;

    const narration = String(parsed.narration || `${game.characterName}看着你，眼神微动。`);
    const speaker = String(parsed.speaker || game.characterName);
    const speech = String(parsed.speech || '继续说，我在听。');

    const nextGame: GamePackage = {
      ...game,
      turn: nextTurn,
      timeLabel:
        typeof parsed.timeLabel === 'string' && parsed.timeLabel.trim()
          ? parsed.timeLabel.trim()
          : `第 ${nextTurn} 回合`,
      objective:
        typeof parsed.objective === 'string' && parsed.objective.trim()
          ? parsed.objective.trim()
          : game.objective,
      currentLocationId: nextLocId,
      stats,
      inventory,
      currentNarration: narration,
      currentSpeaker: speaker,
      currentSpeech: speech,
      choices,
      history: [
        ...game.history,
        {
          turn: nextTurn,
          playerAction: actionText,
          narration,
          speaker,
          speech,
          locationName: nextLocObj.name,
          statDeltas: Object.keys(deltaRecord).length ? deltaRecord : undefined,
          timestamp: Date.now(),
        },
      ],
    };

    return { nextGame, deltas, usedAi: true };
  } catch (err) {
    const fallback = runOfflineTurn(game, actionText);
    const msg = err instanceof Error ? err.message : '请求失败';
    return {
      ...fallback,
      notice: `实时 AI 暂时不可用（${msg}），已由本地引擎接管本回合。`,
    };
  }
}

export async function requestPixverseVisual(
  game: GamePackage,
  apiConfig: ApiConfig
): Promise<{ videoUrl?: string; message: string }> {
  const proxy = apiConfig.sponsorProxyUrl.trim();
  if (!proxy) {
    return {
      message:
        '动态画面由 PixVerse 按需生成（不自动烧额度）。请先在「API 设置 → 作者请客」填入已部署的 Cloudflare Worker 代理地址（仓库 worker/ 目录含三步部署指南）。',
    };
  }

  const currentLoc =
    game.locations.find((l) => l.id === game.currentLocationId) || game.locations[0];
  const prompt = `Cinematic atmospheric shot, ${game.characterName} (${game.characterRole}) in ${currentLoc.name}. ${currentLoc.atmosphere}. Subtle natural breathing and gentle gaze, refined editorial lighting, no exaggerated motion.`;

  const endpoint = proxy.replace(/\/+$/, '') + '/api/pixverse';
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt,
      aspect_ratio: '16:9',
      duration: 5,
    }),
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`PixVerse 代理返回 ${resp.status}${errText ? '：' + errText.slice(0, 120) : ''}`);
  }

  const data = (await resp.json()) as { video_url?: string; url?: string; message?: string };
  const videoUrl = data.video_url || data.url;
  if (!videoUrl) {
    return { message: data.message || 'PixVerse 任务已提交，请稍后刷新查看生成结果。' };
  }
  return { videoUrl, message: '动态画面已生成并加载到舞台！' };
}
