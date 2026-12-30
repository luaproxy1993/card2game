import { parseTurnResponse } from './turnParser';
import { sanitizeCardText } from './cardSanitizer';
import { callChatCompletion, NATURAL_SPOKEN_CHINESE_RULE } from './compiler';
import { inspectSponsorResponse, sponsorHeaders } from './usageLedger';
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
): { stats: GamePackage['stats']; deltas: StatDeltaToast[] } {
  const deltas: StatDeltaToast[] = [];
  if (!changes) return { stats: game.stats, deltas };
  const nextStats = game.stats.map((s) => {
    const rawDelta = changes[s.id] ?? changes[s.label];
    if (typeof rawDelta !== 'number' || !Number.isFinite(rawDelta) || rawDelta === 0) {
      return s;
    }
    const nextVal = clamp(s.value + rawDelta, s.min, s.max);
    const actual = nextVal - s.value;
    if (actual !== 0) {
      deltas.push({
        id: `${s.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label: s.label,
        delta: actual,
      });
    }
    return { ...s, value: nextVal };
  });
  return { stats: nextStats, deltas };
}

function mergeInventory(
  current: InventoryItem[],
  addItems?: InventoryItem[]
): InventoryItem[] {
  if (!addItems || addItems.length === 0) return current;
  const next = [...current];
  for (const item of addItems) {
    if (!item || !item.name) continue;
    const idx = next.findIndex((x) => x.id === item.id || x.name === item.name);
    if (idx >= 0) next[idx] = { ...next[idx], qty: next[idx].qty + (item.qty || 1) };
    else next.push({ id: item.id || `inv-${Date.now().toString(36)}`, name: item.name, description: item.description || '', qty: item.qty || 1 });
  }
  return next;
}

function runOfflineTurn(game: GamePackage, actionText: string): TurnResult {
  const nextTurn = game.turn + 1;
  const activeCast =
    game.cast.find((c) => c.id === game.activeCastId) ||
    game.cast[0] || { id: 'main', name: game.characterName, role: game.characterRole, personality: '', bustUrl: game.portraitUrl };

  // Check if player wants to travel to another location mentioned by name
  let nextLocId = game.currentLocationId;
  for (const loc of game.locations) {
    if (loc.id !== game.currentLocationId && actionText.includes(loc.name)) {
      nextLocId = loc.id;
      break;
    }
  }
  const locObj = game.locations.find((l) => l.id === nextLocId) || game.locations[0];

  // Check if another cast member is in that scene or mentioned
  let nextCast = activeCast;
  for (const c of game.cast) {
    if (actionText.includes(c.name) || (nextLocId !== game.currentLocationId && c.homeScene === nextLocId)) {
      nextCast = c;
      break;
    }
  }

  const statChanges: Record<string, number> = {};
  if (game.stats[0]) statChanges[game.stats[0].id] = 4 + (nextTurn % 5);
  if (game.stats[1] && nextTurn % 2 === 0) statChanges[game.stats[1].id] = 3;
  const { stats, deltas } = applyStatChanges(game, statChanges);

  const otherLoc = game.locations.find((l) => l.id !== nextLocId) || game.locations[0];
  const otherCast = game.cast.find((c) => c.id !== nextCast.id);

  const beats = [
    {
      narration: `${nextCast.name}停下手里的事，抬眼看了你两秒，神色比刚才松了些。`,
      speech: '行，既然你开口了，那就坐近点说。别客气，这边平时也没什么外人。',
    },
    {
      narration: `「${locObj.name}」里一时安静下来，${nextCast.name}顺手把桌上的东西往你这边推了半寸。`,
      speech: '你观察得挺仔细。刚才那点小事其实只是开头，真想往下听，先说说你怎么看？',
    },
    {
      narration: `${nextCast.name}轻笑了一声，语气自然地接住你的话头。`,
      speech: '算你说对了。接下来去哪、怎么查，这次由你来定，我配合你。',
    },
  ];
  const picked = beats[nextTurn % beats.length];

  const nextChoices: ChoiceOption[] = [
    { id: `o-${nextTurn}-1`, label: `追问${nextCast.name}刚才没说完的事` },
    { id: `o-${nextTurn}-2`, label: `仔细观察${locObj.name}` },
    ...(otherLoc && otherLoc.id !== nextLocId
      ? [{ id: `o-${nextTurn}-3`, label: `前往${otherLoc.name}` }]
      : []),
    ...(otherCast
      ? [{ id: `o-${nextTurn}-4`, label: `去找${otherCast.name}聊聊` }]
      : [{ id: `o-${nextTurn}-4`, label: '先停一下' }]),
  ].slice(0, 4);

  const nextGame: GamePackage = {
    ...game,
    turn: nextTurn,
    currentLocationId: nextLocId,
    backdropUrl: locObj.backdropUrl || game.backdropUrl,
    activeCastId: nextCast.id,
    characterName: nextCast.name,
    characterRole: nextCast.role,
    portraitUrl: nextCast.bustUrl || game.portraitUrl,
    stats,
    currentNarration: picked.narration,
    currentSpeaker: nextCast.name,
    currentSpeech: picked.speech,
    choices: nextChoices,
    log: [
      ...game.log,
      {
        id: `p-${nextTurn}-${Date.now()}`,
        role: 'player',
        speaker: '你',
        paragraphs: [actionText],
        turn: nextTurn,
        locationName: locObj.name,
        timestamp: Date.now(),
      },
      {
        id: `n-${nextTurn}-${Date.now()}`,
        role: 'narrator',
        speaker: nextCast.name,
        paragraphs: [picked.narration, `“${picked.speech}”`],
        turn: nextTurn,
        locationName: locObj.name,
        timestamp: Date.now() + 1,
      },
    ],
  };

  return { nextGame, deltas, usedAi: false };
}

export async function runGameTurn(
  game: GamePackage,
  actionText: string,
  apiConfig: ApiConfig
): Promise<TurnResult> {
  if (apiConfig.mode === 'sponsor' && !apiConfig.sponsorProxyUrl.trim()) {
    return {
      nextGame: game,
      deltas: [],
      usedAi: false,
      notice: '「作者请客」还没有配置代理地址，本回合未推进。请在「API 设置」填入代理地址，或改用自己的 Key。',
    };
  }

  if (apiConfig.mode === 'offline' || (apiConfig.mode === 'byok' && !apiConfig.apiKey.trim())) {
    return runOfflineTurn(game, actionText);
  }

  const currentLoc =
    game.locations.find((l) => l.id === game.currentLocationId) || game.locations[0];
  const recentLog = game.log
    .slice(-8)
    .map((e) => `[${e.speaker || '旁白'}] ${e.paragraphs.join(' ')}`)
    .join('\n');

  const src = game.cardSource;
  const originalCard = src
    ? [
        src.systemPrompt ? `【原卡系统指令 system_prompt】\n${src.systemPrompt}` : '',
        src.description ? `【角色设定 description】\n${src.description}` : '',
        src.personality ? `【性格 personality】\n${src.personality}` : '',
        src.scenario ? `【场景 scenario】\n${src.scenario}` : '',
        src.mesExample ? `【对话示例 mes_example】\n${src.mesExample}` : '',
        src.firstMes ? `【原卡开场 first_mes】\n${src.firstMes}` : '',
        src.loreEntries?.length ? `【世界书（全部 ${src.loreEntries.length} 条）】\n${src.loreEntries.join('\n\n')}` : '',
        src.postHistoryInstructions ? `【历史后指令 post_history_instructions】\n${src.postHistoryInstructions}` : '',
      ]
        .filter(Boolean)
        .join('\n\n')
    : '';
  // game.systemPrompt already embeds the original card; append cardSource only if it is missing there.
  const missingOriginal =
    originalCard && src && ![src.description, src.systemPrompt, src.firstMes].some((t) => t && game.systemPrompt.includes(t.trim()));

  const systemPrompt = `${game.systemPrompt}${missingOriginal ? `\n\n${originalCard}` : ''}

${NATURAL_SPOKEN_CHINESE_RULE}

【原卡指令优先】若原卡的 system_prompt、post_history_instructions 或 description 规定了输出格式（例如每次回复末尾附状态栏、特定标记或固定段落），必须照做，并原样写进 narration 或 speech 中；原卡要求的篇幅优先于默认的句数建议。所有内容仍须放进本回合的 JSON 对象字段中，最终只返回一个合法的 JSON 对象。

【当前状态】
- 游戏：《${game.title}》
- 当前地点：${currentLoc.name}（id: ${currentLoc.id}）
- 可用地点：${game.locations.map((l) => `${l.id}:${l.name}`).join(' / ')}
- 出场角色：${game.cast.map((c) => `${c.id}:${c.name}`).join(' / ')}
- 当前数值：${game.stats.map((s) => `${s.id}=${s.value}`).join(', ')}

严格只输出 JSON：
{
  "narration": "画面与动作旁白（可按原卡指令要求的篇幅书写）",
  "speaker": "${game.characterName}",
  "castId": "${game.activeCastId}",
  "speech": "角色自然口语台词（绝不复述场景；篇幅遵循原卡指令，没有规定时 1-3 句）",
  "locationId": "若移动则填目标地点 id，否则留空",
  "statChanges": { "${game.stats[0]?.id || '信任'}": 5 },
  "addItems": [],
  "choices": [
    { "id": "c1", "label": "短选项1" },
    { "id": "c2", "label": "短选项2" },
    { "id": "c3", "label": "短选项3" }
  ]
}`;

  try {
    const content = await callChatCompletion(
      apiConfig,
      [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: `近期剧情：\n${recentLog}\n\n玩家行动：${actionText}\n\n请严格只输出一个 JSON 对象，包含 narration、speaker、castId、speech、locationId、statChanges、addItems、choices。不要在 JSON 之外输出任何正文。` },
      ],
      3200,
      true
    );
    const parsed = parseTurnResponse(content, game);
    const nextTurn = game.turn + 1;
    const rawChanges =
      parsed.statChanges && typeof parsed.statChanges === 'object'
        ? (parsed.statChanges as Record<string, number>)
        : undefined;
    const { stats, deltas } = applyStatChanges(game, rawChanges);

    const candLoc = typeof parsed.locationId === 'string' ? parsed.locationId : '';
    const nextLoc = game.locations.find((l) => l.id === candLoc) || currentLoc;

    const candCast = typeof parsed.castId === 'string' ? parsed.castId : '';
    const nextCast =
      game.cast.find((c) => c.id === candCast || c.name === parsed.speaker) ||
      game.cast.find((c) => c.id === game.activeCastId) ||
      game.cast[0];

    const speaker = sanitizeCardText(String(parsed.speaker || nextCast?.name || game.characterName), game.characterName) || game.characterName;
    const narration = sanitizeCardText(String(parsed.narration || ''), speaker);
    const proseFallback = parsed.proseFallback === true;
    const speech = proseFallback
      ? sanitizeCardText(String(parsed.speech || ''), speaker)
      : sanitizeCardText(String(parsed.speech || '继续说，我在听。'), speaker) || '继续说，我在听。';
    const parsedChoices: ChoiceOption[] = Array.isArray(parsed.choices)
      ? (parsed.choices as unknown[]).slice(0, 4).flatMap((choice, idx) => {
          if (typeof choice === 'string' && choice.trim()) {
            return [{ id: `ai-${nextTurn}-${idx + 1}`, label: sanitizeCardText(choice, speaker) }];
          }
          if (!choice || typeof choice !== 'object') return [];
          const c = choice as Record<string, unknown>;
          if (typeof c.label !== 'string' || !c.label.trim()) return [];
          const label = sanitizeCardText(c.label, speaker);
          return label ? [{ id: String(c.id || `ai-${nextTurn}-${idx + 1}`), label }] : [];
        }).filter((c) => c.label)
      : [];
    const choices: ChoiceOption[] = parsedChoices.length >= 2 ? parsedChoices : game.choices;

    const inventory = mergeInventory(
      game.inventory,
      Array.isArray(parsed.addItems) ? (parsed.addItems as InventoryItem[]) : undefined
    );

    const nextGame: GamePackage = {
      ...game,
      turn: nextTurn,
      currentLocationId: nextLoc.id,
      backdropUrl: nextLoc.backdropUrl || game.backdropUrl,
      activeCastId: nextCast?.id || game.activeCastId,
      characterName: speaker,
      characterRole: nextCast?.role || game.characterRole,
      portraitUrl: nextCast?.bustUrl || game.portraitUrl,
      stats,
      inventory,
      currentNarration: narration,
      currentSpeaker: speaker,
      currentSpeech: speech,
      choices,
      log: [
        ...game.log,
        {
          id: `p-${nextTurn}-${Date.now()}`,
          role: 'player',
          speaker: '你',
          paragraphs: [actionText],
          turn: nextTurn,
          locationName: nextLoc.name,
          timestamp: Date.now(),
        },
        {
          id: `n-${nextTurn}-${Date.now()}`,
          role: 'narrator',
          speaker,
          paragraphs: [narration, speech ? `“${speech}”` : ''].filter(Boolean),
          turn: nextTurn,
          locationName: nextLoc.name,
          timestamp: Date.now() + 1,
        },
      ],
    };

    return { nextGame, deltas, usedAi: true };
  } catch (err) {
    const reason = err instanceof Error ? err.message : '请求失败';
    if (apiConfig.mode === 'sponsor') {
      // Do not silently swap in the canned offline script: keep the turn unchanged and say so.
      return {
        nextGame: game,
        deltas: [],
        usedAi: false,
        notice: `「作者请客」实时 AI 请求失败（${reason}）。本回合未推进，显示的不是 AI 回复，请稍后重试。`,
      };
    }
    const fallback = runOfflineTurn(game, actionText);
    return {
      ...fallback,
      notice: `实时 AI 暂时不可用（${reason}），已由本地引擎接管本回合（非 AI 回复）。`,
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
        '动态画面由 PixVerse 按需生成（不自动烧额度）。请先在「API 设置 → 作者请客」填入已部署的 Worker 代理地址。',
    };
  }
  const loc = game.locations.find((l) => l.id === game.currentLocationId) || game.locations[0];
  const endpoint = proxy.replace(/\/+$/, '') + '/api/pixverse';
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: sponsorHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      prompt: `Atmospheric editorial scene: ${game.characterName} in ${loc.name}, ${loc.atmosphere}. Subtle gentle breathing, natural lighting.`,
      aspect_ratio: '16:9',
      duration: 5,
      source: 'web',
      gameId: game.id || '',
    }),
  });
  await inspectSponsorResponse(resp);
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`PixVerse 代理返回 ${resp.status}${errText ? '：' + errText.slice(0, 120) : ''}`);
  }
  const data = (await resp.json()) as { video_url?: string; url?: string; message?: string };
  const videoUrl = data.video_url || data.url;
  return {
    videoUrl,
    message: videoUrl ? '动态画面已加载到舞台！' : data.message || 'PixVerse 任务已提交。',
  };
}
