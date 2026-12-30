import { parseTurnResponse } from './turnParser';
import { sanitizeCardText } from './cardSanitizer';
import { callChatCompletion, NATURAL_SPOKEN_CHINESE_RULE } from './compiler';
import { inspectSponsorResponse, sponsorHeaders } from './usageLedger';
import type {
  ApiConfig,
  ChoiceOption,
  GameEndingState,
  GamePackage,
  InventoryItem,
  PersistentState,
  StatDeltaToast,
  StatusTag,
} from '../types';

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
): { stats: GamePackage['stats']; deltas: StatDeltaToast[]; hiddenDeltas: Record<string, number> } {
  const deltas: StatDeltaToast[] = [];
  const hiddenDeltas: Record<string, number> = {};
  if (!changes) return { stats: game.stats, deltas, hiddenDeltas };

  const matchedKeys = new Set<string>();
  const nextStats = game.stats.map((s) => {
    let rawDelta: unknown = changes[s.id];
    if (rawDelta !== undefined) matchedKeys.add(s.id);
    if (rawDelta === undefined) {
      rawDelta = changes[s.label];
      if (rawDelta !== undefined) matchedKeys.add(s.label);
    }
    const num = Number(rawDelta);
    if (rawDelta === undefined || !Number.isFinite(num) || num === 0) {
      return s;
    }
    const nextVal = clamp(s.value + num, s.min, s.max);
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

  // Route any remaining numeric keys that match existing hiddenStats
  const existingHidden = game.persistentState?.hiddenStats || {};
  for (const [k, v] of Object.entries(changes)) {
    if (matchedKeys.has(k)) continue;
    const num = Number(v);
    if (!Number.isFinite(num) || num === 0) continue;
    if (k in existingHidden) {
      hiddenDeltas[k] = num;
    }
  }

  return { stats: nextStats, deltas, hiddenDeltas };
}

function mergeInventory(
  current: InventoryItem[],
  addItems?: InventoryItem[],
  removeItems?: string[],
  disableInventory?: boolean
): InventoryItem[] {
  if (disableInventory) return [];
  let next = [...current];
  if (Array.isArray(removeItems) && removeItems.length > 0) {
    for (const rawKey of removeItems) {
      const key = String(rawKey || '').trim();
      if (!key) continue;
      const idx = next.findIndex((x) => x.id === key || x.name === key || x.name.includes(key));
      if (idx >= 0) {
        if (next[idx].qty > 1) {
          next[idx] = { ...next[idx], qty: next[idx].qty - 1 };
        } else {
          next.splice(idx, 1);
        }
      }
    }
  }
  if (Array.isArray(addItems) && addItems.length > 0) {
    for (const item of addItems) {
      if (!item || !item.name) continue;
      const cleanName = String(item.name).trim();
      if (!cleanName) continue;
      const idx = next.findIndex((x) => x.id === item.id || x.name === cleanName);
      const qty = Number.isFinite(Number(item.qty)) && Number(item.qty) > 0 ? Math.round(Number(item.qty)) : 1;
      if (idx >= 0) next[idx] = { ...next[idx], qty: next[idx].qty + qty };
      else
        next.push({
          id: item.id || `inv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
          name: cleanName,
          description: String(item.description || '').trim(),
          qty,
        });
    }
  }
  return next;
}

const SEASONS = ['春', '夏', '秋', '冬'];
const WEEKDAYS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

export function advanceTimeLabelFallback(currentLabel: string, nextTurn: number, unit?: string): string {
  const cur = (currentLabel || '').trim();
  // Match "第N周·周X"
  const weekDayMatch = cur.match(/第s*(d+)s*周[·s]*(周[一二三四五六日])/);
  if (weekDayMatch) {
    const w = Number(weekDayMatch[1]);
    const dIdx = WEEKDAYS.indexOf(weekDayMatch[2]);
    if (dIdx >= 0) {
      const nextIdx = (dIdx + 1) % 7;
      const nextW = nextIdx === 0 ? w + 1 : w;
      return cur.replace(weekDayMatch[0], `第${nextW}周·${WEEKDAYS[nextIdx]}`);
    }
  }
  // Match "YYYY年[春夏秋冬]"
  const eraSeasonMatch = cur.match(/(d{4})年([春夏秋冬])/);
  if (eraSeasonMatch) {
    const yr = Number(eraSeasonMatch[1]);
    const sIdx = SEASONS.indexOf(eraSeasonMatch[2]);
    if (sIdx >= 0) {
      const nextIdx = (sIdx + 1) % 4;
      const nextYr = nextIdx === 0 ? yr + 1 : yr;
      return cur.replace(eraSeasonMatch[0], `${nextYr}年${SEASONS[nextIdx]}`);
    }
  }
  // Match "YYYY年M月"
  const ymMatch = cur.match(/(d{4})年(d{1,2})月/);
  if (ymMatch) {
    let yr = Number(ymMatch[1]);
    let mo = Number(ymMatch[2]) + 1;
    if (mo > 12) {
      mo = 1;
      yr += 1;
    }
    return cur.replace(ymMatch[0], `${yr}年${mo}月`);
  }
  // Match "第N(月|周|天|日|年|回合)"
  const numUnitMatch = cur.match(/第s*(d+)s*(月|周|天|日|年|回合)/);
  if (numUnitMatch) {
    const n = Number(numUnitMatch[1]) + 1;
    return cur.replace(numUnitMatch[0], `第${n}${numUnitMatch[2]}`);
  }
  const u = (unit || '').trim();
  if (u && ['月', '周', '天', '日', '年'].includes(u)) {
    return `第 ${nextTurn} ${u}`;
  }
  return `第 ${nextTurn} 回合`;
}

function mergePersistentState(
  prev: PersistentState | undefined,
  patch: unknown,
  hiddenDeltas: Record<string, number>,
  narration: string,
  nextTurn: number
): PersistentState {
  const base: PersistentState = {
    memorySummary: prev?.memorySummary || '',
    npcs: { ...(prev?.npcs || {}) },
    todos: [...(prev?.todos || [])],
    usedEvents: [...(prev?.usedEvents || [])],
    hiddenStats: { ...(prev?.hiddenStats || {}) },
    currencies: { ...(prev?.currencies || {}) },
    flags: { ...(prev?.flags || {}) },
  };

  for (const [k, d] of Object.entries(hiddenDeltas)) {
    base.hiddenStats![k] = (base.hiddenStats![k] || 0) + d;
  }

  if (patch && typeof patch === 'object' && !Array.isArray(patch)) {
    const p = patch as Record<string, unknown>;
    if (typeof p.memorySummary === 'string' && p.memorySummary.trim().length >= 8) {
      base.memorySummary = p.memorySummary.trim().slice(0, 420);
    }
    if (p.npcs && typeof p.npcs === 'object' && !Array.isArray(p.npcs)) {
      for (const [k, v] of Object.entries(p.npcs as Record<string, unknown>)) {
        const ks = k.trim();
        const vs = String(v ?? '').trim();
        if (ks && vs) base.npcs![ks] = vs;
      }
    }
    if (p.currencies && typeof p.currencies === 'object' && !Array.isArray(p.currencies)) {
      for (const [k, v] of Object.entries(p.currencies as Record<string, unknown>)) {
        const ks = k.trim();
        const vs = String(v ?? '').trim();
        if (ks && vs) base.currencies![ks] = vs;
      }
    }
    if (p.flags && typeof p.flags === 'object' && !Array.isArray(p.flags)) {
      for (const [k, v] of Object.entries(p.flags as Record<string, unknown>)) {
        const ks = k.trim();
        const vs = String(v ?? '').trim();
        if (ks && vs) base.flags![ks] = vs;
      }
    }
    if (p.hiddenStats && typeof p.hiddenStats === 'object' && !Array.isArray(p.hiddenStats)) {
      for (const [k, v] of Object.entries(p.hiddenStats as Record<string, unknown>)) {
        const ks = k.trim();
        const num = Number(v);
        if (ks && Number.isFinite(num)) base.hiddenStats![ks] = num;
      }
    }
    if (Array.isArray(p.doneTodos)) {
      const doneSet = new Set((p.doneTodos as unknown[]).map((x) => String(x || '').trim()).filter(Boolean));
      base.todos = (base.todos || []).filter((t) => !doneSet.has(t) && ![...doneSet].some((d) => t.includes(d)));
    }
    if (Array.isArray(p.addTodos)) {
      for (const rawT of p.addTodos as unknown[]) {
        const ts = String(rawT || '').trim();
        if (ts && !base.todos!.includes(ts)) base.todos!.push(ts);
      }
      base.todos = base.todos!.slice(-12);
    }
    if (Array.isArray(p.usedEvents)) {
      for (const rawE of p.usedEvents as unknown[]) {
        const es = String(rawE || '').trim();
        if (es && !base.usedEvents!.includes(es)) base.usedEvents!.push(es);
      }
      base.usedEvents = base.usedEvents!.slice(-24);
    }
  }

  // Keep memorySummary rolling even if a turn omitted it
  if (!base.memorySummary && narration) {
    base.memorySummary = `T${nextTurn}：${narration.replace(/\s+/g, ' ').slice(0, 90)}`;
  }
  return base;
}

function mergeStatusTags(current: StatusTag[], incoming: unknown): StatusTag[] {
  if (!Array.isArray(incoming) || incoming.length === 0) return current;
  const map = new Map<string, string>(current.map((t) => [t.key, t.value]));
  for (const item of incoming) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const k = String(obj.key || '').trim();
    const v = String(obj.value || '').trim();
    if (k && v) map.set(k, v);
  }
  return [...map.entries()].slice(-10).map(([key, value]) => ({ key, value }));
}

function resolveNextLocation(
  game: GamePackage,
  candLoc: string,
  actionText: string,
  currentLoc: GamePackage['locations'][number]
): GamePackage['locations'][number] {
  const cleanCand = (candLoc || '').trim();
  if (cleanCand) {
    const exact = game.locations.find(
      (l) => l.id === cleanCand || l.name === cleanCand || l.name.includes(cleanCand) || cleanCand.includes(l.name)
    );
    if (exact) return exact;
  }
  // Honor explicit player travel commands (e.g. "前往胡同私密会所", "去教室", "回到码头")
  if (/(?:前往|去往|去|回到|转去|走进|来到|切换)/.test(actionText)) {
    for (const loc of game.locations) {
      if (loc.id === currentLoc.id) continue;
      if (actionText.includes(loc.name)) return loc;
      // Match significant 2+ char segment of compound location names like "国贸80层大平层" or "胡同私密会所"
      const shortCore = loc.name.replace(/[（(][^）)]*[）)]/g, '').trim();
      if (shortCore.length >= 2 && actionText.includes(shortCore)) return loc;
    }
  }
  return currentLoc;
}

function synthesizeFreshChoices(
  game: GamePackage,
  nextLoc: GamePackage['locations'][number],
  nextTurn: number
): ChoiceOption[] {
  const otherLoc = game.locations.find((l) => l.id !== nextLoc.id);
  const firstNpc = Object.keys(game.persistentState?.npcs || {})[0];
  const base: ChoiceOption[] = [
    { id: `fresh-${nextTurn}-1`, label: `主动试探当下局势的破绽`, hint: '冒险·情报' },
    { id: `fresh-${nextTurn}-2`, label: firstNpc ? `私下找${firstNpc}探口风` : `稳住局面，先整理手头筹码`, hint: '稳妥·人脉' },
    { id: `fresh-${nextTurn}-3`, label: otherLoc ? `前往${otherLoc.name}另寻机会` : `换个角度应对眼前风波`, hint: '转场·新线' },
    { id: `fresh-${nextTurn}-4`, label: `反客为主，当场亮明底牌`, hint: '强硬·高风险' },
  ];
  return base;
}

function runOfflineTurn(game: GamePackage, actionText: string): TurnResult {
  const nextTurn = game.turn + 1;
  const activeCast =
    game.cast.find((c) => c.id === game.activeCastId) ||
    game.cast[0] || { id: 'main', name: game.characterName, role: game.characterRole, personality: '', bustUrl: game.portraitUrl };

  const currentLoc = game.locations.find((l) => l.id === game.currentLocationId) || game.locations[0];
  const locObj = resolveNextLocation(game, '', actionText, currentLoc);

  let nextCast = activeCast;
  for (const c of game.cast) {
    if (actionText.includes(c.name) || (locObj.id !== game.currentLocationId && c.homeScene === locObj.id)) {
      nextCast = c;
      break;
    }
  }

  const statChanges: Record<string, number> = {};
  if (game.stats[0]) statChanges[game.stats[0].id] = 4 + (nextTurn % 5);
  if (game.stats[1] && nextTurn % 2 === 0) statChanges[game.stats[1].id] = 3;
  const { stats, deltas } = applyStatChanges(game, statChanges);
  const nextTimeLabel = advanceTimeLabelFallback(game.timeLabel, nextTurn, game.timeSystem?.unit);

  const otherLoc = game.locations.find((l) => l.id !== locObj.id) || game.locations[0];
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
      narration: `外头传过一阵隐约的动静，${nextCast.name}眉梢微微一动，压低了声音。`,
      speech: '别急着下定论，有些话这会儿说透了反倒不好收场。你打算下一步怎么走？',
    },
  ];
  const picked = beats[nextTurn % beats.length];

  const choices: ChoiceOption[] = [
    { id: `off-${nextTurn}-1`, label: `追问${nextCast.name}刚才没说完的事`, hint: '深入·线索' },
    { id: `off-${nextTurn}-2`, label: `前往${otherLoc.name}`, hint: '转场' },
    otherCast
      ? { id: `off-${nextTurn}-3`, label: `去找${otherCast.name}打听`, hint: '人脉' }
      : { id: `off-${nextTurn}-3`, label: '亮出底牌，直接试探态度', hint: '冒险' },
    { id: `off-${nextTurn}-4`, label: '暂避锋芒，先稳住局面', hint: '稳妥' },
  ];

  const nextGame: GamePackage = {
    ...game,
    turn: nextTurn,
    timeLabel: nextTimeLabel,
    currentLocationId: locObj.id,
    backdropUrl: locObj.backdropUrl || game.backdropUrl,
    activeCastId: nextCast.id,
    characterName: nextCast.name,
    characterRole: nextCast.role,
    portraitUrl: nextCast.bustUrl || game.portraitUrl,
    stats,
    currentNarration: picked.narration,
    currentSpeaker: nextCast.name,
    currentSpeech: picked.speech,
    choices,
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

  const nextTurn = game.turn + 1;
  const currentLoc =
    game.locations.find((l) => l.id === game.currentLocationId) || game.locations[0];
  // S7: Keep 12 recent log entries (~6 turns) + rolling persistentState memorySummary for 50+ turn coherence
  const recentLog = game.log
    .slice(-12)
    .map((e) => `[T${e.turn} ${e.speaker || '旁白'}] ${e.paragraphs.join(' ')}`)
    .join('\n');

  const recentOpenings = game.log
    .filter((e) => e.role === 'narrator')
    .slice(-5)
    .map((e) => (e.paragraphs[0] || '').replace(/\s+/g, ' ').slice(0, 14))
    .filter(Boolean);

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
  const missingOriginal =
    originalCard && src && ![src.description, src.systemPrompt, src.firstMes].some((t) => t && game.systemPrompt.includes(t.trim()));

  const sg = game.styleGuide;
  const ts = game.timeSystem;
  const ps = game.persistentState;
  const targetChoices = sg?.choiceCount ? Math.max(4, Math.min(8, sg.choiceCount)) : 5;

  const styleBlock = sg
    ? [
        `【原作风格与篇幅硬要求（优先于通用句数建议）】`,
        `- 文风语感：${sg.tone}`,
        sg.minChars
          ? `- 正文篇幅：narration + speech 合计至少 ${sg.minChars} 字${sg.maxChars ? `，建议 ${sg.minChars}–${sg.maxChars} 字` : ''}，写足细节、氛围与戏剧张力，切忌敷衍缩水。${sg.minChars >= 500 ? '请写得丰满细腻、有层次感与画面感。' : ''}`
          : '',
        sg.specialSystems?.length
          ? `- 原作特色系统（须在剧情与面板中持续体现，轮流触发）：${sg.specialSystems.join('、')}`
          : '',
        sg.bannedElements?.length
          ? `- 绝对禁止出现：${sg.bannedElements.join('、')}`
          : '',
        sg.disableInventory ? '- 本作禁用物品栏：addItems 与 removeItems 始终留空数组 []。' : '',
      ]
        .filter(Boolean)
        .join('\n')
    : '';

  const timeBlock = ts
    ? [
        `【时间历法与节点】`,
        `- 当前时间：${game.timeLabel}（第 ${game.turn} 回合 → 即将进入第 ${nextTurn} 回合；单位：${ts.unit}${ts.stepLabel ? `；${ts.stepLabel}` : ''}）`,
        ts.milestones?.length
          ? `- 关键里程碑：${ts.milestones.map((m) => `${m.at}「${m.title}」${m.effect ? '(' + m.effect + ')' : ''}`).join('；')}`
          : '',
        `- 每回合必须在 JSON 的 "timeLabel" 中真实推进时间（例如 ${game.timeLabel} 推至下一${ts.unit}），到达里程碑时必须触发对应考核或大事件！`,
      ]
        .filter(Boolean)
        .join('\n')
    : `- 当前时间：${game.timeLabel}（即将进入第 ${nextTurn} 回合，请在 "timeLabel" 中按原作时间单位向前推进，不得停留在「第 0 回合」）`;

  const stateLines: string[] = [];
  if (ps?.memorySummary) stateLines.push(`- 长程剧情摘要：${ps.memorySummary}`);
  if (ps?.flags && Object.keys(ps.flags).length) {
    stateLines.push(`- 关键标记/身份/阶段：${Object.entries(ps.flags).map(([k, v]) => `${k}=${v}`).join('；')}`);
  }
  if (ps?.currencies && Object.keys(ps.currencies).length) {
    stateLines.push(`- 账簿/资金：${Object.entries(ps.currencies).map(([k, v]) => `${k}=${v}`).join('；')}`);
  }
  if (ps?.hiddenStats && Object.keys(ps.hiddenStats).length) {
    stateLines.push(`- 隐藏数值：${Object.entries(ps.hiddenStats).map(([k, v]) => `${k}=${v}`).join('；')}`);
  }
  if (ps?.npcs && Object.keys(ps.npcs).length) {
    stateLines.push(`- NPC 关系：${Object.entries(ps.npcs).map(([k, v]) => `${k}(${v})`).join('；')}`);
  }
  if (ps?.todos?.length) {
    stateLines.push(`- 未结待办/延迟后果：${ps.todos.join('；')}`);
  }
  if (ps?.usedEvents?.length) {
    stateLines.push(`- 已触发过的事件/项目（禁止重复）：${ps.usedEvents.join('、')}`);
  }

  const endingsBlock =
    game.endings && game.endings.length > 0
      ? `【多结局清单】${game.endings.map((e) => `[${e.id}]「${e.title}」(${e.trigger})`).join('；')}。\n当满足结局条件（或已进行到关键收官节点且剧情水到渠成，尤其第 35–50 回合收束期）时，可在 JSON 中返回 "ending": {"id","title","epilogue","rank","tone"} 完成收束；未满足结局时不要输出 ending 或设为 null。`
      : '';

  const systemPrompt = `${game.systemPrompt}${missingOriginal ? `\n\n${originalCard}` : ''}

${NATURAL_SPOKEN_CHINESE_RULE}

${styleBlock}

【付费级叙事节奏与防重复铁律】
1. 禁止重复近期开头或套话${recentOpenings.length ? `（最近已用开头：${recentOpenings.map((x) => `「${x}」`).join('、')}）` : ''}，绝不输出敷衍空话或套话模板。
2. 每回合必须有真实推进与戏剧张力：让玩家的选择带来立即可见的后果（舆论/传闻发酵、NPC 态度翻转、新危机或意外插曲、延迟后果入待办），并推动至少 1–3 项核心数值或资金/关系发生变化，避免原地踏步。
3. 选项设计：给出 ${targetChoices} 个风格迥异、带有明确风险与收益权衡的选项（如 稳妥/冒险/社交/暗手/情感），每个选项附带 4–12 字简短 hint（例如「高风险·人脉+」「耗心力·学识↑」）；若处于开局捏人/选出身阶段，必须给齐原作所有候选项（最多 8 个）。
4. 地点切换：若玩家明确要求前往某地点，或剧情转场到另一地点，必须在 locationId 中准确填入目标地点的 id。
5. 严格遵守所有原卡指令、格式要求与特色系统（若原作要求输出面板/账簿/骰子判定/热搜/先辈有言等，请自然融入 narration 中）。所有内容须放进单个合法 JSON 对象内，不要在 JSON 外输出任何文字。

【当前完整状态】
- 游戏：《${game.title}》
${timeBlock}
- 当前地点：${currentLoc.name}（id: ${currentLoc.id}）
- 可用地点：${game.locations.map((l) => `${l.id}:${l.name}`).join(' / ')}
- 出场角色：${game.cast.map((c) => `${c.id}:${c.name}`).join(' / ')}
- 核心数值：${game.stats.map((s) => `${s.id}(${s.label})=${s.value}${s.unit || ''}[${s.min}..${s.max}]`).join('，')}
${!sg?.disableInventory && game.inventory.length ? `- 当前物品/信物：${game.inventory.map((i) => `${i.name}x${i.qty}`).join('、')}` : ''}
${stateLines.join('\n')}
${endingsBlock}

严格只输出单个 JSON 对象：
{
  "timeLabel": "推进后的时间标签（必填，不得停留在旧时间）",
  "narration": "画面、动作、系统面板与剧情推进正文（严格遵循原作篇幅与文风）",
  "speaker": "${game.characterName}",
  "castId": "${game.activeCastId}",
  "speech": "角色台词（若本回合为纯旁白推进可留空字符串，绝不填敷衍模板）",
  "locationId": "若转场则填目标地点 id，否则留空",
  "statChanges": { "${game.stats[0]?.id || 'stat-1'}": 5 },
  "addItems": [],
  "removeItems": [],
  "statusTags": [{"key":"状态名","value":"值"}],
  "statePatch": {
    "memorySummary": "用120-260字更新至今的关键选择、承诺、人物关系与主线进度（保持长程记忆不失忆）",
    "npcs": {"NPC名": "最新关系与好感"},
    "currencies": {"资金/银钱": "最新余额"},
    "hiddenStats": {"隐藏值名": 10},
    "flags": {"关键标记": "值"},
    "addTodos": ["新产生的未结待办或延迟后果"],
    "doneTodos": ["本回合已解决的待办"],
    "usedEvents": ["本回合已消耗的项目/事件名"]
  },
  "choices": [
    { "id": "c1", "label": "具体且有张力的选项1", "hint": "风格·收益/代价" }
  ],
  "ending": null
}`;

  const userPrompt = `近期剧情（最近 12 条）：\n${recentLog}\n\n玩家第 ${nextTurn} 回合行动：${actionText}\n\n请严格只输出一个完整合法的 JSON 对象，推进时间与剧情，体现原作特色系统与数值/状态变化，并给出 ${targetChoices} 个有明确权衡的行动选项。`;

  let parsed: Record<string, unknown> | null = null;
  let lastErr: unknown = null;

  // S12: Automatic 1x retry on transient network error or truncated/unparseable JSON
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const messages =
        attempt === 0
          ? [
              { role: 'system' as const, content: systemPrompt },
              { role: 'user' as const, content: userPrompt },
            ]
          : [
              { role: 'system' as const, content: systemPrompt },
              {
                role: 'user' as const,
                content: `${userPrompt}\n\n注意：上一次输出未能完整解析为 JSON，请务必输出完整闭合的合法 JSON 对象，确保 narration、timeLabel、statChanges、choices 字段完整。`,
              },
            ];
      const content = await callChatCompletion(apiConfig, messages, 4500, true);
      const candidate = parseTurnResponse(content, game);
      if (candidate && (candidate.narration || candidate.speech)) {
        parsed = candidate;
        break;
      }
      lastErr = new Error('AI 返回正文为空');
    } catch (err) {
      lastErr = err;
    }
  }

  if (!parsed) {
    const reason = lastErr instanceof Error ? lastErr.message : '请求失败';
    if (apiConfig.mode === 'sponsor') {
      return {
        nextGame: game,
        deltas: [],
        usedAi: false,
        notice: `「作者请客」实时 AI 请求失败（${reason}，已自动重试 1 次）。本回合未推进，请稍后重试。`,
      };
    }
    const fallback = runOfflineTurn(game, actionText);
    return {
      ...fallback,
      notice: `实时 AI 暂时不可用（${reason}），已由本地引擎接管本回合（非 AI 回复）。`,
    };
  }

  const rawChanges =
    parsed.statChanges && typeof parsed.statChanges === 'object'
      ? (parsed.statChanges as Record<string, number>)
      : undefined;
  const { stats, deltas, hiddenDeltas } = applyStatChanges(game, rawChanges);

  const candLoc = typeof parsed.locationId === 'string' ? parsed.locationId : '';
  const nextLoc = resolveNextLocation(game, candLoc, actionText, currentLoc);

  const candCast = typeof parsed.castId === 'string' ? parsed.castId : '';
  const nextCast =
    game.cast.find((c) => c.id === candCast || c.name === parsed.speaker) ||
    game.cast.find((c) => c.id === game.activeCastId) ||
    game.cast[0];

  const speaker =
    sanitizeCardText(String(parsed.speaker || nextCast?.name || game.characterName), game.characterName) ||
    game.characterName;
  const narration = sanitizeCardText(String(parsed.narration || ''), speaker);
  const rawSpeech = typeof parsed.speech === 'string' ? sanitizeCardText(parsed.speech, speaker) : '';
  // Never inject canned filler like "继续说，我在听。"
  const speech = /^继续说[，,]?我在听[。.]?$/.test(rawSpeech) ? '' : rawSpeech;

  // S4: Dynamic time progression with guaranteed programmatic fallback
  const rawTimeLabel = typeof parsed.timeLabel === 'string' ? sanitizeCardText(parsed.timeLabel, speaker).trim() : '';
  const nextTimeLabel =
    rawTimeLabel && rawTimeLabel !== game.timeLabel && rawTimeLabel !== '第 0 回合'
      ? rawTimeLabel
      : advanceTimeLabelFallback(game.timeLabel, nextTurn, game.timeSystem?.unit);

  // S2 / S6: Up to 8 choices with hint, never recycle stale previous-turn choices
  const parsedChoices: ChoiceOption[] = Array.isArray(parsed.choices)
    ? (parsed.choices as unknown[])
        .slice(0, 8)
        .flatMap((choice, idx) => {
          if (typeof choice === 'string' && choice.trim()) {
            return [{ id: `ai-${nextTurn}-${idx + 1}`, label: sanitizeCardText(choice, speaker) }];
          }
          if (!choice || typeof choice !== 'object') return [];
          const c = choice as Record<string, unknown>;
          if (typeof c.label !== 'string' || !c.label.trim()) return [];
          const label = sanitizeCardText(c.label, speaker);
          const hint = typeof c.hint === 'string' && c.hint.trim() ? sanitizeCardText(c.hint, speaker) : undefined;
          return label
            ? [{ id: String(c.id || `ai-${nextTurn}-${idx + 1}`), label, ...(hint ? { hint } : {}) }]
            : [];
        })
        .filter((c) => c.label)
    : [];
  const choices: ChoiceOption[] =
    parsedChoices.length >= 2 ? parsedChoices : synthesizeFreshChoices(game, nextLoc, nextTurn);

  // S8: Inventory with add + remove + disableInventory
  const inventory = mergeInventory(
    game.inventory,
    Array.isArray(parsed.addItems) ? (parsed.addItems as InventoryItem[]) : undefined,
    Array.isArray(parsed.removeItems) ? (parsed.removeItems as string[]) : undefined,
    game.styleGuide?.disableInventory
  );

  // S3 / S7: Long-horizon persistentState & statusTags
  const persistentState = mergePersistentState(
    game.persistentState,
    parsed.statePatch,
    hiddenDeltas,
    narration,
    nextTurn
  );
  const statusTags = mergeStatusTags(game.statusTags, parsed.statusTags);

  // S5: Structured ending resolution
  let activeEnding: GameEndingState | null = game.activeEnding || null;
  if (parsed.ending && typeof parsed.ending === 'object' && !Array.isArray(parsed.ending)) {
    const e = parsed.ending as Record<string, unknown>;
    const title = sanitizeCardText(String(e.title || ''), speaker);
    const epilogue = sanitizeCardText(String(e.epilogue || ''), speaker);
    if (title) {
      activeEnding = {
        id: String(e.id || `end-${nextTurn}`),
        title,
        epilogue: epilogue || narration,
        rank: typeof e.rank === 'string' && e.rank.trim() ? e.rank.trim() : undefined,
        tone: (['good', 'neutral', 'bad', 'legendary'].includes(String(e.tone || ''))
          ? String(e.tone)
          : 'good') as GameEndingState['tone'],
        reachedAtTurn: nextTurn,
        timeLabel: nextTimeLabel,
      };
    }
  }

  const nextGame: GamePackage = {
    ...game,
    turn: nextTurn,
    timeLabel: nextTimeLabel,
    currentLocationId: nextLoc.id,
    backdropUrl: nextLoc.backdropUrl || game.backdropUrl,
    activeCastId: nextCast?.id || game.activeCastId,
    characterName: speaker,
    characterRole: nextCast?.role || game.characterRole,
    portraitUrl: nextCast?.bustUrl || game.portraitUrl,
    stats,
    statusTags,
    inventory,
    persistentState,
    activeEnding,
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
