import React, { useMemo, useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import type {
  ApiConfig,
  GamePackage,
  HudThemeId,
  LocationDef,
  StatDef,
} from '../types';
import { FEATURED_THEMES, HUD_THEMES, resolveHudTheme } from '../lib/themes';
import {
  downloadTextFile,
  encodeGameToShareHash,
} from '../lib/storage';
import { buildStandaloneHtml } from '../lib/htmlExporter';
import { resizeImageFileToDataUrl } from '../lib/pngCardParser';
import { updateGameInCloud } from '../lib/cloudSync';

interface Props {
  game: GamePackage;
  apiConfig: ApiConfig;
  isLiveApi: boolean;
  cloudId?: string | null;
  cloudEditToken?: string | null;
  onSave: (updated: GamePackage) => void;
  onPlay: (game: GamePackage) => void;
  onBackToLibrary: () => void;
  onOpenCreator: () => void;
  onOpenApi: () => void;
}

type StudioTab = 'overview' | 'persona' | 'scenes' | 'rules' | 'json';

export const StudioInspectorView: React.FC<Props> = ({
  game,
  apiConfig,
  isLiveApi,
  cloudId,
  cloudEditToken,
  onSave,
  onPlay,
  onBackToLibrary,
  onOpenCreator,
  onOpenApi,
}) => {
  const [tab, setTab] = useState<StudioTab>('overview');
  const [draft, setDraft] = useState<GamePackage>(() => structuredClone(game));
  const [jsonText, setJsonText] = useState<string>(() => JSON.stringify(game, null, 2));
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [savingCloud, setSavingCloud] = useState(false);

  const cast0 = draft.cast[0] || {
    id: 'main',
    name: draft.characterName || '主角',
    role: draft.characterRole || '角色',
    personality: draft.worldSummary || '',
    speechStyle: draft.speechStyle || '',
    bustUrl: draft.portraitUrl || '',
  };

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2600);
  };

  const updateDraft = (updater: (prev: GamePackage) => GamePackage) => {
    setDraft((prev) => {
      const next = updater(prev);
      setJsonText(JSON.stringify(next, null, 2));
      setJsonError(null);
      return next;
    });
  };

  const buildPlayUrl = async (g: GamePackage) => {
    const base = window.location.origin + window.location.pathname;
    if (cloudId) return `${base}?g=${encodeURIComponent(cloudId)}`;
    const encoded = await encodeGameToShareHash(g);
    return base + encoded.hash;
  };

  const buildStudioUrl = (g: GamePackage) => {
    const base = window.location.origin + window.location.pathname;
    if (cloudId && cloudEditToken) {
      return `${base}?studio=${encodeURIComponent(cloudId)}&token=${encodeURIComponent(cloudEditToken)}`;
    }
    return `${base}#studio=${encodeURIComponent(g.id)}`;
  };

  const handleSave = async () => {
    const next: GamePackage = {
      ...draft,
      coverUrl: draft.coverUrl || draft.locations[0]?.backdropUrl || draft.backdropUrl || draft.portraitUrl,
      backdropUrl: draft.locations[0]?.backdropUrl || draft.backdropUrl,
    };
    onSave(next);

    if (cloudId && cloudEditToken && apiConfig.sponsorProxyUrl.trim()) {
      setSavingCloud(true);
      try {
        const ok = await updateGameInCloud(cloudId, cloudEditToken, next, apiConfig);
        showToast(ok ? '已保存并同步到云端短链' : '已保存到本地（云端同步失败）');
      } catch {
        showToast('已保存到本地（云端同步失败）');
      } finally {
        setSavingCloud(false);
      }
    } else {
      showToast('修改已保存，可直接试玩或分享');
    }
  };

  const handleCopyPlayLink = async () => {
    try {
      const url = await buildPlayUrl(draft);
      await navigator.clipboard.writeText(url);
      showToast(cloudId ? '已复制云端游玩短链' : '已复制当前版本游玩链接');
    } catch {
      showToast('复制失败，请使用导出单文件 HTML');
    }
  };

  const handleCopyStudioLink = async () => {
    try {
      await navigator.clipboard.writeText(buildStudioUrl(draft));
      showToast('已复制线上修改页链接');
    } catch {
      showToast('复制失败');
    }
  };

  const handleExportHtml = () => {
    const html = buildStandaloneHtml(draft);
    const safeName = draft.title.replace(/[\\/:*?"<>|]/g, '_') || 'card2game';
    downloadTextFile(`${safeName}.html`, html, 'text/html;charset=utf-8');
    showToast('已导出单文件 HTML');
  };

  const handlePortraitUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const dataUrl = await resizeImageFileToDataUrl(f, 760);
    updateDraft((prev) => {
      const nextCast = prev.cast.length > 0 ? [...prev.cast] : [cast0];
      nextCast[0] = { ...nextCast[0], bustUrl: dataUrl };
      return { ...prev, portraitUrl: dataUrl, cast: nextCast };
    });
    showToast('立绘已更新');
  };

  const handleSceneBgUpload = async (idx: number, e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const dataUrl = await resizeImageFileToDataUrl(f, 1100);
    updateDraft((prev) => {
      const locs = [...prev.locations];
      locs[idx] = { ...locs[idx], backdropUrl: dataUrl };
      return {
        ...prev,
        locations: locs,
        backdropUrl: idx === 0 ? dataUrl : prev.backdropUrl,
        coverUrl: idx === 0 ? dataUrl : prev.coverUrl,
      };
    });
    showToast('场景底图已更新');
  };

  const updateScene = (idx: number, patch: Partial<LocationDef>) => {
    updateDraft((prev) => {
      const locs = [...prev.locations];
      locs[idx] = { ...locs[idx], ...patch };
      return { ...prev, locations: locs };
    });
  };

  const addScene = () => {
    const id = `loc_${Date.now().toString(36).slice(-4)}`;
    updateDraft((prev) => ({
      ...prev,
      locations: [
        ...prev.locations,
        {
          id,
          name: `新场景 ${prev.locations.length + 1}`,
          description: '在这里写下场景画面、物件与可调查线索。',
          atmosphere: '微光安静',
          backdropUrl: prev.locations[0]?.backdropUrl || prev.backdropUrl || '',
        },
      ],
    }));
  };

  const removeScene = (idx: number) => {
    if (draft.locations.length <= 1) return;
    updateDraft((prev) => {
      const locs = prev.locations.filter((_, i) => i !== idx);
      const currentLocationId = locs.some((l) => l.id === prev.currentLocationId)
        ? prev.currentLocationId
        : locs[0].id;
      return { ...prev, locations: locs, currentLocationId };
    });
  };

  const updateStat = (idx: number, patch: Partial<StatDef>) => {
    updateDraft((prev) => {
      const stats = [...prev.stats];
      stats[idx] = { ...stats[idx], ...patch };
      return { ...prev, stats };
    });
  };

  const addStat = () => {
    updateDraft((prev) => ({
      ...prev,
      stats: [
        ...prev.stats,
        { id: `stat_${Date.now().toString(36).slice(-4)}`, label: '新数值', value: 50, min: 0, max: 100 },
      ],
    }));
  };

  const removeStat = (idx: number) => {
    updateDraft((prev) => ({ ...prev, stats: prev.stats.filter((_, i) => i !== idx) }));
  };

  const handleApplyJson = () => {
    try {
      const parsed = JSON.parse(jsonText) as GamePackage;
      if (!parsed || typeof parsed !== 'object' || !parsed.title || !Array.isArray(parsed.locations)) {
        setJsonError('JSON 必须包含 title 与 locations 数组。');
        return;
      }
      setDraft(parsed);
      setJsonError(null);
      showToast('已应用 JSON 蓝图，记得点击「保存修改」');
    } catch (err) {
      setJsonError(err instanceof Error ? `JSON 语法错误：${err.message}` : 'JSON 解析失败');
    }
  };

  const layers = useMemo(() => {
    const theme = resolveHudTheme(draft.hudTheme);
    return [
      {
        num: '01',
        title: '输入源 · 角色卡 / 文游指令',
        summary:
          draft.sourceKind === 'png'
            ? 'SillyTavern PNG 角色卡（自动解析 tEXt/iTXt 角色元数据 + 立绘）'
            : draft.sourceKind === 'json'
              ? 'JSON 角色卡（V1/V2/V3 结构字段）'
              : draft.sourceKind === 'showcase'
                ? '示范实图作品包（已开放全部后台结构供拆解改写）'
                : '小红书 / 文游自然语言指令',
        metric: `${draft.systemPrompt.length} 字设定`,
      },
      {
        num: '02',
        title: '规则骨架 · 场景 / 数值 / 道具',
        summary: '决定玩家能去哪些地点、底部 HUD 追踪哪些数值、背包初始有哪些道具',
        metric: `${draft.locations.length} 场景 · ${draft.stats.length} 数值 · ${draft.inventory.length} 道具`,
      },
      {
        num: '03',
        title: '表现层 · 主题 / 立绘 / 底图',
        summary: `当前皮肤「${theme.name}」，控制全局色调、全幅场景镜头与透明立绘层级`,
        metric: `${draft.cast.filter((c) => c.bustUrl).length} 立绘 · ${draft.locations.filter((l) => l.backdropUrl).length} 底图`,
      },
      {
        num: '04',
        title: 'AI 导演层 · System Prompt 与口语规范',
        summary: '每回合直接发给模型的导演提示词与自然中文口语协议，完全透明可改',
        metric: `${draft.choices.length} 开场选项`,
      },
    ];
  }, [draft]);

  return (
    <div className="studio">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
              <path
                d="M12 2L20 12L12 22L4 12L12 2Z"
                fill="currentColor"
                fillOpacity="0.12"
                stroke="currentColor"
                strokeWidth="1.8"
              />
              <circle cx="12" cy="12" r="2.6" fill="currentColor" />
            </svg>
          </div>
          <span className="brand-name">Card2Game</span>
          <span className="brand-sep" />
          <span className="brand-page">线上后台与结构拆解</span>
        </div>

        <div className="topbar-right">
          <button type="button" className="navlink" onClick={onOpenApi}>
            <span className={`status-dot ${isLiveApi ? 'live' : ''}`} />
            <span>API 设置</span>
          </button>
          <button type="button" className="navlink" onClick={onBackToLibrary}>
            <ChevronLeft size={14} />
            <span>示范游戏</span>
          </button>
          <button type="button" className="navlink" onClick={onOpenCreator}>
            <span>Creator</span>
          </button>
        </div>
      </header>

      <div className="scroll">
        <div className="studio-wide">
          <header className="inspector-head">
            <div>
              <div className="inspector-kicker">
                线上修改与后台拆解页 {cloudId ? `· 云端短链 #${cloudId}` : '· 本地即改即玩'}
              </div>
              <h1 className="inspector-title">{draft.title}</h1>
              <p className="inspector-sub">
                这个作品的完整组成全部透明暴露在这里——你可以随时改人设提示词、换立绘或场景底图、调数值与开场，或直接编辑原始 JSON 蓝图。
              </p>
            </div>
            <div className="inspector-actions">
              <button
                type="button"
                className="btn primary"
                disabled={savingCloud}
                onClick={handleSave}
              >
                {savingCloud ? '同步中…' : '保存修改'}
              </button>
              <button
                type="button"
                className="btn secondary"
                onClick={() => {
                  onSave(draft);
                  onPlay(draft);
                }}
              >
                试玩当前版本
              </button>
              <button type="button" className="btn secondary" onClick={handleCopyPlayLink}>
                复制游玩链接
              </button>
              <button type="button" className="btn secondary" onClick={handleExportHtml}>
                导出单文件 HTML
              </button>
            </div>
          </header>

          {toast && <div className="inspector-toast">{toast}</div>}

          <div className="inspector-tabs" role="tablist" aria-label="后台结构模块">
            {[
              ['overview', '1. 组成总览'],
              ['persona', '2. 人设与 AI 提示词'],
              ['scenes', '3. 场景与资产'],
              ['rules', '4. 数值、道具与开场'],
              ['json', '5. 原始蓝图 JSON'],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                className={`inspector-tab ${tab === key ? 'active' : ''}`}
                onClick={() => setTab(key as StudioTab)}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === 'overview' && (
            <section className="inspector-panel">
              <div className="inspector-sec-head">
                <h2>这个游戏是怎么组成的？</h2>
                <button type="button" className="btn secondary" onClick={handleCopyStudioLink}>
                  复制本修改页链接
                </button>
              </div>

              <div className="arch-grid">
                {layers.map((layer) => (
                  <div className="arch-card" key={layer.num}>
                    <div className="arch-top">
                      <span className="arch-num">{layer.num}</span>
                      <span className="arch-metric">{layer.metric}</span>
                    </div>
                    <h3>{layer.title}</h3>
                    <p>{layer.summary}</p>
                  </div>
                ))}
              </div>

              <div className="inspector-preview">
                <div className="preview-stage">
                  {(draft.locations[0]?.backdropUrl || draft.backdropUrl) ? (
                    <img
                      className="preview-bg"
                      src={draft.locations[0]?.backdropUrl || draft.backdropUrl}
                      alt={draft.title}
                    />
                  ) : (
                    <div className="preview-empty">暂无底图</div>
                  )}
                  {(cast0.bustUrl || draft.portraitUrl) && (
                    <img
                      className="preview-bust"
                      src={cast0.bustUrl || draft.portraitUrl}
                      alt={cast0.name}
                    />
                  )}
                </div>
                <div className="preview-info">
                  <h3>实时配置摘要</h3>
                  <ul>
                    <li>
                      <strong>主角：</strong>
                      {draft.characterName}（{draft.characterRole || '主角'}）
                    </li>
                    <li>
                      <strong>主线目标：</strong>
                      {draft.objective}
                    </li>
                    <li>
                      <strong>场景节点：</strong>
                      {draft.locations.map((l) => l.name).join(' / ')}
                    </li>
                    <li>
                      <strong>HUD 数值：</strong>
                      {draft.stats.map((s) => `${s.label} ${s.value}${s.unit || ''}`).join(' · ') || '无'}
                    </li>
                  </ul>
                  <div className="preview-links">
                    <button type="button" className="btn secondary" onClick={() => setTab('persona')}>
                      改人设与提示词
                    </button>
                    <button type="button" className="btn secondary" onClick={() => setTab('scenes')}>
                      换场景底图
                    </button>
                    <button type="button" className="btn secondary" onClick={() => setTab('json')}>
                      看完整 JSON
                    </button>
                  </div>
                </div>
              </div>
            </section>
          )}

          {tab === 'persona' && (
            <section className="inspector-panel">
              <div className="inspector-two-col">
                <div className="inspector-col">
                  <div className="ins-field">
                    <label>作品标题</label>
                    <input
                      value={draft.title}
                      onChange={(e) => updateDraft((p) => ({ ...p, title: e.target.value }))}
                    />
                  </div>
                  <div className="ins-field">
                    <label>副标题 / 简介</label>
                    <input
                      value={draft.subtitle}
                      onChange={(e) => updateDraft((p) => ({ ...p, subtitle: e.target.value }))}
                    />
                  </div>
                  <div className="ins-row">
                    <div className="ins-field">
                      <label>主角姓名</label>
                      <input
                        value={draft.characterName}
                        onChange={(e) =>
                          updateDraft((p) => {
                            const nextCast = p.cast.length ? [...p.cast] : [cast0];
                            nextCast[0] = { ...nextCast[0], name: e.target.value };
                            return { ...p, characterName: e.target.value, cast: nextCast };
                          })
                        }
                      />
                    </div>
                    <div className="ins-field">
                      <label>角色身份</label>
                      <input
                        value={draft.characterRole}
                        onChange={(e) =>
                          updateDraft((p) => {
                            const nextCast = p.cast.length ? [...p.cast] : [cast0];
                            nextCast[0] = { ...nextCast[0], role: e.target.value };
                            return { ...p, characterRole: e.target.value, cast: nextCast };
                          })
                        }
                      />
                    </div>
                  </div>
                  <div className="ins-field">
                    <label>世界观与人物小传</label>
                    <textarea
                      rows={3}
                      value={draft.worldSummary}
                      onChange={(e) => updateDraft((p) => ({ ...p, worldSummary: e.target.value }))}
                    />
                  </div>
                  <div className="ins-field">
                    <label>自然口语风格</label>
                    <textarea
                      rows={2}
                      value={draft.speechStyle}
                      onChange={(e) => updateDraft((p) => ({ ...p, speechStyle: e.target.value }))}
                    />
                  </div>
                  <div className="ins-field">
                    <label>界面视觉主题</label>
                    <div className="chip-row">
                      {FEATURED_THEMES.map((id) => {
                        const preset = HUD_THEMES[id];
                        return (
                          <button
                            key={id}
                            type="button"
                            className={`ins-chip ${draft.hudTheme === id ? 'active' : ''}`}
                            onClick={() => updateDraft((p) => ({ ...p, hudTheme: id as HudThemeId }))}
                          >
                            {preset.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="inspector-col">
                  <div className="ins-field">
                    <label>主角立绘（支持透明 PNG / WebP）</label>
                    <div className="asset-box">
                      {(cast0.bustUrl || draft.portraitUrl) ? (
                        <img
                          className="asset-bust"
                          src={cast0.bustUrl || draft.portraitUrl}
                          alt={draft.characterName}
                        />
                      ) : (
                        <div className="asset-empty">尚未上传立绘</div>
                      )}
                      <label className="btn secondary" style={{ cursor: 'pointer' }}>
                        上传 / 替换立绘
                        <input type="file" accept="image/*" hidden onChange={handlePortraitUpload} />
                      </label>
                    </div>
                  </div>

                  <div className="ins-field">
                    <label>完整暴露的 AI 导演 System Prompt & 口语规范</label>
                    <textarea
                      className="mono"
                      rows={11}
                      value={draft.systemPrompt}
                      onChange={(e) => updateDraft((p) => ({ ...p, systemPrompt: e.target.value }))}
                    />
                  </div>
                </div>
              </div>
            </section>
          )}

          {tab === 'scenes' && (
            <section className="inspector-panel">
              <div className="inspector-sec-head">
                <h2>场景底图与地点列表（{draft.locations.length} 个）</h2>
                <button type="button" className="btn primary" onClick={addScene}>
                  + 新增场景
                </button>
              </div>
              <div className="scene-list">
                {draft.locations.map((loc, idx) => (
                  <div className="scene-card" key={loc.id}>
                    <div className="scene-thumb-wrap">
                      {loc.backdropUrl ? (
                        <img className="scene-thumb" src={loc.backdropUrl} alt={loc.name} />
                      ) : (
                        <div className="scene-thumb empty">暂无底图</div>
                      )}
                      <label className="btn secondary" style={{ cursor: 'pointer', width: '100%' }}>
                        上传 / 替换底图
                        <input
                          type="file"
                          accept="image/*"
                          hidden
                          onChange={(e) => handleSceneBgUpload(idx, e)}
                        />
                      </label>
                    </div>
                    <div className="scene-meta">
                      <div className="ins-row">
                        <div className="ins-field">
                          <label>场景名称</label>
                          <input
                            value={loc.name}
                            onChange={(e) => updateScene(idx, { name: e.target.value })}
                          />
                        </div>
                        <div className="ins-field">
                          <label>氛围标签</label>
                          <input
                            value={loc.atmosphere}
                            onChange={(e) => updateScene(idx, { atmosphere: e.target.value })}
                          />
                        </div>
                      </div>
                      <div className="ins-field">
                        <label>场景描写</label>
                        <textarea
                          rows={2}
                          value={loc.description}
                          onChange={(e) => updateScene(idx, { description: e.target.value })}
                        />
                      </div>
                      <div className="ins-field">
                        <label>3DGS 场景地址（可选，支持 .spz / .splat / .ply）</label>
                        <input
                          placeholder="https://.../scene.spz 或 showcase/.../scene.splat"
                          value={loc.splatUrl || ''}
                          onChange={(e) =>
                            updateScene(idx, { splatUrl: e.target.value.trim() || undefined })
                          }
                        />
                      </div>
                      <div className="scene-foot">
                        <span>ID: {loc.id}</span>
                        {draft.locations.length > 1 && (
                          <button
                            type="button"
                            className="btn secondary"
                            onClick={() => removeScene(idx)}
                          >
                            删除此场景
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {tab === 'rules' && (
            <section className="inspector-panel">
              <div className="inspector-two-col">
                <div className="inspector-col">
                  <div className="inspector-sec-head">
                    <h2>HUD 数值规则</h2>
                    <button type="button" className="btn secondary" onClick={addStat}>
                      + 新增数值
                    </button>
                  </div>
                  <div className="stat-rows">
                    {draft.stats.map((s, idx) => (
                      <div className="stat-row" key={s.id}>
                        <input
                          value={s.label}
                          placeholder="名称"
                          onChange={(e) => updateStat(idx, { label: e.target.value })}
                        />
                        <input
                          type="number"
                          className="short"
                          value={s.value}
                          onChange={(e) => updateStat(idx, { value: Number(e.target.value) || 0 })}
                        />
                        <input
                          type="number"
                          className="short"
                          value={s.max}
                          placeholder="上限"
                          onChange={(e) => updateStat(idx, { max: Number(e.target.value) || 100 })}
                        />
                        <input
                          className="short"
                          value={s.unit || ''}
                          placeholder="单位"
                          onChange={(e) => updateStat(idx, { unit: e.target.value })}
                        />
                        <button
                          type="button"
                          className="btn secondary"
                          onClick={() => removeStat(idx)}
                        >
                          删
                        </button>
                      </div>
                    ))}
                  </div>

                  <div className="ins-field" style={{ marginTop: 14 }}>
                    <label>初始道具（用逗号分隔）</label>
                    <input
                      value={draft.inventory.map((i) => i.name).join('，')}
                      onChange={(e) => {
                        const names = e.target.value
                          .split(/[，,]/)
                          .map((x) => x.trim())
                          .filter(Boolean);
                        updateDraft((p) => ({
                          ...p,
                          inventory: names.map((name, i) => ({
                            id: `item_${i}`,
                            name,
                            description: '随身携带物品',
                            qty: 1,
                          })),
                        }));
                      }}
                    />
                  </div>
                  <div className="ins-field">
                    <label>当前主线目标</label>
                    <input
                      value={draft.objective}
                      onChange={(e) => updateDraft((p) => ({ ...p, objective: e.target.value }))}
                    />
                  </div>
                </div>

                <div className="inspector-col">
                  <div className="ins-field">
                    <label>开场旁白（画面与动作）</label>
                    <textarea
                      rows={3}
                      value={draft.currentNarration}
                      onChange={(e) =>
                        updateDraft((p) => ({ ...p, currentNarration: e.target.value }))
                      }
                    />
                  </div>
                  <div className="ins-field">
                    <label>开场角色口语台词</label>
                    <textarea
                      rows={3}
                      value={draft.currentSpeech}
                      onChange={(e) =>
                        updateDraft((p) => ({ ...p, currentSpeech: e.target.value }))
                      }
                    />
                  </div>
                  <div className="ins-field">
                    <label>开场快捷选项（每行一条）</label>
                    <textarea
                      rows={4}
                      value={draft.choices.map((c) => c.label).join('\n')}
                      onChange={(e) => {
                        const lines = e.target.value
                          .split(/\r?\n/)
                          .map((x) => x.trim())
                          .filter(Boolean);
                        updateDraft((p) => ({
                          ...p,
                          choices: lines.map((label, i) => ({
                            id: `c_${i + 1}`,
                            label,
                          })),
                        }));
                      }}
                    />
                  </div>
                </div>
              </div>
            </section>
          )}

          {tab === 'json' && (
            <section className="inspector-panel">
              <div className="inspector-sec-head">
                <h2>原始蓝图 JSON（完整后台源码）</h2>
                <div className="json-bar">
                  <button
                    type="button"
                    className="btn secondary"
                    onClick={() => {
                      try {
                        setJsonText(JSON.stringify(JSON.parse(jsonText), null, 2));
                        setJsonError(null);
                      } catch (err) {
                        setJsonError(err instanceof Error ? err.message : 'JSON 格式有误');
                      }
                    }}
                  >
                    格式化
                  </button>
                  <button
                    type="button"
                    className="btn secondary"
                    onClick={async () => {
                      await navigator.clipboard.writeText(jsonText);
                      showToast('已复制完整 JSON');
                    }}
                  >
                    复制 JSON
                  </button>
                  <button type="button" className="btn primary" onClick={handleApplyJson}>
                    应用 JSON 修改
                  </button>
                </div>
              </div>
              {jsonError && <div className="inspector-error">{jsonError}</div>}
              <textarea
                className="mono json-box"
                rows={20}
                spellCheck={false}
                value={jsonText}
                onChange={(e) => setJsonText(e.target.value)}
              />
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
