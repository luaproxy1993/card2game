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
import {
  applyComicPanelImageToGame,
  applyKeyArtToGame,
  applySceneBackdropToGame,
  canUsePixverse,
  generateComicPanelImage,
  generateKeyArtFromVisualPrompt,
  generateSceneBackdrop,
  fuseCharacterIntoScene,
  locationWantsEmptyBackdrop,
  locationLoopSource,
  runIdleLoopJob,
  uploadCustomVisualToR2,
} from '../lib/pixverseIdle';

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

type StudioTab = 'overview' | 'visuals' | 'persona' | 'scenes' | 'rules' | 'json';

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
  const [visualBusy, setVisualBusy] = useState<'art' | 'loop' | 'upload' | null>(null);
  const [visualStatus, setVisualStatus] = useState<string | null>(null);
  const [visualErr, setVisualErr] = useState<string | null>(null);
  const [comicActBusy, setComicActBusy] = useState<number | null>(null);
  const [backdropBusy, setBackdropBusy] = useState<boolean>(false);
  const [locBusy, setLocBusy] = useState<string | null>(null);
  const customImgInputRef = React.useRef<HTMLInputElement | null>(null);
  const comicFileInputRef = React.useRef<HTMLInputElement | null>(null);
  const comicUploadTargetRef = React.useRef<number>(0);

  const persistVisualDraft = async (updated: GamePackage, successToast: string) => {
    setDraft(updated);
    setJsonText(JSON.stringify(updated, null, 2));
    setJsonError(null);
    onSave(updated);
    if (cloudId && cloudEditToken && apiConfig.sponsorProxyUrl.trim()) {
      setSavingCloud(true);
      try {
        const ok = await updateGameInCloud(cloudId, cloudEditToken, updated, apiConfig);
        showToast(ok ? `${successToast}（已同步云端短链）` : `${successToast}（已存本地）`);
      } catch {
        showToast(`${successToast}（已存本地）`);
      } finally {
        setSavingCloud(false);
      }
    } else {
      showToast(successToast);
    }
  };

  const handleRegenerateKeyArt = async () => {
    if (visualBusy) return;
    if (!canUsePixverse(apiConfig)) {
      setVisualErr('重绘画面需要开启「作者请客」PixVerse 代理，请在右上角 API 设置中启用。');
      return;
    }
    setVisualErr(null);
    setVisualBusy('art');
    setVisualStatus('正在按当前画面提示词通过 PixVerse 重绘 9:16 主视觉并托管到 R2…');
    try {
      const { imageUrl, visualPrompt } = await generateKeyArtFromVisualPrompt(
        draft,
        apiConfig,
        draft.visualPrompt,
        { force: true }
      );
      const updated = applyKeyArtToGame(draft, imageUrl, visualPrompt, true);
      await persistVisualDraft(updated, '主视觉重绘完成');
      setVisualStatus('主视觉已更新并同步到立绘、封面与三幕开场漫画。可点击「重新生成动态循环」为其加上动效。');
    } catch (e) {
      setVisualErr(e instanceof Error ? e.message : '主视觉重绘失败，请重试');
      setVisualStatus(null);
    } finally {
      setVisualBusy(null);
    }
  };

  const handleRegenerateLoop = async () => {
    if (visualBusy) return;
    if (!canUsePixverse(apiConfig)) {
      setVisualErr('动态循环需要开启「作者请客」PixVerse 代理，请在右上角 API 设置中启用。');
      return;
    }
    if (!draft.portraitUrl) {
      setVisualErr('当前还没有主视觉图片，请先点击「一键重绘画面」或上传一张自定义图片。');
      return;
    }
    setVisualErr(null);
    setVisualBusy('loop');
    setVisualStatus('正在生成 PixVerse v6 固定机位无缝动态循环（约 25–45 秒）…');
    try {
      const videoUrl = await runIdleLoopJob(draft, apiConfig, { force: true });
      const updated: GamePackage = {
        ...draft,
        pixverseVideoUrl: videoUrl,
        pixverseVideoKind: 'full',
      };
      await persistVisualDraft(updated, '动态循环已更新');
      setVisualStatus('固定机位无缝动态循环已就绪并托管至 R2。');
    } catch (e) {
      setVisualErr(e instanceof Error ? e.message : '动态循环生成失败，请重试');
      setVisualStatus(null);
    } finally {
      setVisualBusy(null);
    }
  };

  const handleUploadCustomKeyArt = async (file?: File) => {
    if (!file || visualBusy) return;
    setVisualErr(null);
    setVisualBusy('upload');
    setVisualStatus('正在压缩并上传自定义图片到 R2…');
    try {
      const imageUrl = await uploadCustomVisualToR2(file, apiConfig, draft.id);
      const updated = applyKeyArtToGame(draft, imageUrl, undefined, true);
      await persistVisualDraft(updated, '已替换为自定义主视觉');
      setVisualStatus('自定义图片已同步到舞台立绘、封面与三幕开场漫画。');
    } catch (e) {
      setVisualErr(e instanceof Error ? e.message : '自定义图片上传失败');
      setVisualStatus(null);
    } finally {
      setVisualBusy(null);
    }
  };


  const handleRegenerateComicAct = async (actIndex: number) => {
    if (comicActBusy !== null || visualBusy) return;
    if (!canUsePixverse(apiConfig)) {
      setVisualErr('重绘分幕漫画需要开启「作者请客」PixVerse 代理，请在右上角 API 设置中启用。');
      return;
    }
    const panel = draft.comicIntro?.[actIndex];
    if (!panel) return;
    setVisualErr(null);
    setComicActBusy(actIndex);
    setVisualStatus(`正在按第 ${actIndex + 1} 幕提示词重绘 4:3 分镜场景并托管至 R2…`);
    try {
      const { imageUrl, visualPrompt } = await generateComicPanelImage(
        draft,
        actIndex,
        apiConfig,
        panel.visualPrompt,
        { force: true }
      );
      const updated = applyComicPanelImageToGame(draft, actIndex, imageUrl, visualPrompt);
      await persistVisualDraft(updated, `第 ${actIndex + 1} 幕漫画分镜已重绘`);
      setVisualStatus(`第 ${actIndex + 1} 幕分镜场景已更新并同步云端（舞台主角立绘保持不变）。`);
    } catch (e) {
      setVisualErr(e instanceof Error ? e.message : `第 ${actIndex + 1} 幕分镜重绘失败`);
      setVisualStatus(null);
    } finally {
      setComicActBusy(null);
    }
  };

  const handleUploadComicActImage = async (actIndex: number, file?: File) => {
    if (!file || comicActBusy !== null || visualBusy) return;
    setVisualErr(null);
    setComicActBusy(actIndex);
    setVisualStatus(`正在上传第 ${actIndex + 1} 幕自定义分镜图至 R2…`);
    try {
      const imageUrl = await uploadCustomVisualToR2(file, apiConfig, draft.id);
      const updated = applyComicPanelImageToGame(draft, actIndex, imageUrl);
      await persistVisualDraft(updated, `第 ${actIndex + 1} 幕分镜已换图`);
      setVisualStatus(`第 ${actIndex + 1} 幕分镜已替换为自定义图片。`);
    } catch (e) {
      setVisualErr(e instanceof Error ? e.message : `第 ${actIndex + 1} 幕图片上传失败`);
      setVisualStatus(null);
    } finally {
      setComicActBusy(null);
    }
  };

  const handleRegenerateOpeningBackdrop = async () => {
    if (backdropBusy || visualBusy || !draft.locations?.[0]) return;
    if (!canUsePixverse(apiConfig)) {
      setVisualErr('重绘开场场景背景需要开启「作者请客」PixVerse 代理。');
      return;
    }
    setVisualErr(null);
    setBackdropBusy(true);
    setVisualStatus(`正在重绘开场场景「${draft.locations[0].name}」的 9:16 空镜背景…`);
    try {
      const { imageUrl, backdropPrompt } = await generateSceneBackdrop(
        draft,
        0,
        apiConfig,
        draft.locations[0].backdropPrompt,
        { force: true }
      );
      const updated = applySceneBackdropToGame(draft, 0, imageUrl, backdropPrompt);
      await persistVisualDraft(updated, '开场场景背景已重绘');
      setVisualStatus('开场场景背景已更新（主角原卡立绘保持不变）。如需更新融合动效可再点「重新生成动态循环」。');
    } catch (e) {
      setVisualErr(e instanceof Error ? e.message : '开场场景背景重绘失败');
      setVisualStatus(null);
    } finally {
      setBackdropBusy(false);
    }
  };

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

  const handleRegenerateLocationArt = async (idx: number) => {
    const loc = draft.locations[idx];
    if (!loc || locBusy) return;
    if (!canUsePixverse(apiConfig)) {
      setVisualErr('重绘场景画面需要开启「作者请客」PixVerse 代理。');
      return;
    }
    setVisualErr(null);
    setLocBusy(`art-${idx}`);
    setVisualStatus(`正在重绘「${loc.name}」的专属场景画面…`);
    try {
      const empty = locationWantsEmptyBackdrop(draft);
      const { imageUrl, backdropPrompt } = await generateSceneBackdrop(
        draft,
        idx,
        apiConfig,
        empty ? loc.backdropPrompt : loc.visualPrompt,
        { force: true, illustrated: !empty }
      );
      let next = applySceneBackdropToGame(draft, idx, imageUrl, empty ? backdropPrompt : undefined);
      let composite: string | undefined;
      if (empty) {
        try {
          composite = await fuseCharacterIntoScene(next, next.portraitUrl, imageUrl, apiConfig, { force: true });
        } catch {
          composite = undefined;
        }
      }
      next = {
        ...next,
        locations: next.locations.map((l, i) =>
          i === idx
            ? {
                ...l,
                ...(empty ? {} : { visualPrompt: backdropPrompt }),
                stageCompositeUrl: composite,
                idleLoopUrl: undefined,
                idleLoopGenerated: false,
              }
            : l
        ),
        ...(idx === 0 && composite ? { stageCompositeUrl: composite } : {}),
        ...(idx === 0 && !empty ? { portraitUrl: imageUrl, coverUrl: imageUrl } : {}),
      };
      await persistVisualDraft(next, `「${loc.name}」场景画面已重绘，请再为它重新生成动态循环`);
      setVisualStatus(`「${loc.name}」场景画面已更新。`);
    } catch (e) {
      setVisualErr(e instanceof Error ? e.message : '场景画面重绘失败，请重试');
      setVisualStatus(null);
    } finally {
      setLocBusy(null);
    }
  };

  const handleRegenerateLocationLoop = async (idx: number) => {
    const loc = draft.locations[idx];
    if (!loc || locBusy) return;
    if (!canUsePixverse(apiConfig)) {
      setVisualErr('动态循环需要开启「作者请客」PixVerse 代理。');
      return;
    }
    const source = locationLoopSource(draft, idx);
    if (!source) {
      setVisualErr(`「${loc.name}」还没有场景画面，请先重绘该场景画面。`);
      return;
    }
    setVisualErr(null);
    setLocBusy(`loop-${idx}`);
    setVisualStatus(`正在为「${loc.name}」生成固定机位无缝动态循环…`);
    try {
      const url = await runIdleLoopJob(draft, apiConfig, {
        force: true,
        sourceImageUrl: source,
        jobTag: `studio-loc-${idx}`,
      });
      const next: GamePackage = {
        ...draft,
        locations: draft.locations.map((l, i) =>
          i === idx ? { ...l, idleLoopUrl: url, idleLoopGenerated: true } : l
        ),
        ...(idx === 0 ? { pixverseVideoUrl: url, pixverseVideoKind: 'full' as const } : {}),
      };
      await persistVisualDraft(next, `「${loc.name}」动态循环已更新`);
      setVisualStatus(`「${loc.name}」动态循环已就绪。`);
    } catch (e) {
      setVisualErr(e instanceof Error ? e.message : '动态循环生成失败，请重试');
      setVisualStatus(null);
    } finally {
      setLocBusy(null);
    }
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
              ['visuals', '2. 画面与动效'],
              ['persona', '3. 人设与 AI 提示词'],
              ['scenes', '4. 场景与资产'],
              ['rules', '5. 数值、道具与开场'],
              ['json', '6. 原始蓝图 JSON'],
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
                    <button type="button" className="btn primary" onClick={() => setTab('visuals')}>
                      画面与动效（重绘 / 换图）
                    </button>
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

          {tab === 'visuals' && (
            <section className="inspector-panel">
              <div className="inspector-sec-head">
                <h2>画面与动效（主视觉重绘 · 固定机位循环 · 自定义换图）</h2>
                <span className="arch-metric">
                  {draft.pixverseVideoUrl
                    ? 'PixVerse 动态循环已就绪'
                    : draft.portraitUrl
                      ? '已有静态主视觉'
                      : '待生成主视觉'}
                </span>
              </div>

              <div className="inspector-two-col">
                <div className="inspector-col">
                  <div
                    style={{
                      aspectRatio: '9 / 16',
                      width: '100%',
                      maxWidth: 220,
                      margin: '0 auto',
                      position: 'relative',
                      overflow: 'hidden',
                      borderRadius: 12,
                      background: 'linear-gradient(160deg, #1b1712 0%, #0d0b09 100%)',
                      border: '1px solid rgba(217, 164, 65, 0.28)',
                    }}
                  >
                    {draft.pixverseVideoUrl ? (
                      <video
                        key={draft.pixverseVideoUrl}
                        src={draft.pixverseVideoUrl}
                        poster={draft.portraitUrl || undefined}
                        autoPlay
                        loop
                        muted
                        playsInline
                        style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                      />
                    ) : draft.portraitUrl ? (
                      <img
                        src={draft.portraitUrl}
                        alt={draft.title}
                        style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                      />
                    ) : (
                      <div
                        style={{
                          width: '100%',
                          height: '100%',
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          justifyContent: 'center',
                          padding: 18,
                          textAlign: 'center',
                          color: '#d9c49e',
                          gap: 8,
                        }}
                      >
                        <strong style={{ fontSize: 16 }}>{draft.title}</strong>
                        <span style={{ fontSize: 12, opacity: 0.78 }}>
                          暂无主视觉图片，可点击右侧「一键重绘画面」或上传自定义图片
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="inspector-col">
                  <div className="ins-field">
                    <label>画面提示词（Visual Prompt · 控制时代、场景、氛围与插画画风）</label>
                    <textarea
                      rows={5}
                      value={draft.visualPrompt || ''}
                      placeholder="例如：Vertical 9:16 warm nostalgic Chinese anime illustration of a sunlit September Chinese high school classroom back door..."
                      onChange={(e) =>
                        updateDraft((p) => ({ ...p, visualPrompt: e.target.value }))
                      }
                    />
                  </div>

                  <input
                    ref={customImgInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    hidden
                    onChange={(e) => {
                      void handleUploadCustomKeyArt(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 12 }}>
                    <button
                      type="button"
                      className="btn primary"
                      disabled={Boolean(visualBusy)}
                      onClick={() => void handleRegenerateKeyArt()}
                    >
                      {visualBusy === 'art' ? '正在重绘主视觉…' : '一键重绘画面'}
                    </button>
                    <button
                      type="button"
                      className="btn secondary"
                      disabled={Boolean(visualBusy) || !draft.portraitUrl}
                      onClick={() => void handleRegenerateLoop()}
                    >
                      {visualBusy === 'loop' ? '正在生成动态循环…' : '重新生成动态循环'}
                    </button>
                    <button
                      type="button"
                      className="btn secondary"
                      disabled={Boolean(visualBusy)}
                      onClick={() => customImgInputRef.current?.click()}
                    >
                      {visualBusy === 'upload' ? '正在上传图片…' : '上传 / 替换自定义图片'}
                    </button>
                  </div>

                  {visualStatus && (
                    <div
                      style={{
                        marginTop: 12,
                        padding: '10px 12px',
                        borderRadius: 8,
                        background: 'rgba(217, 164, 65, 0.1)',
                        border: '1px solid rgba(217, 164, 65, 0.35)',
                        fontSize: 13,
                        lineHeight: 1.5,
                      }}
                    >
                      {visualStatus}
                    </div>
                  )}

                  {visualErr && (
                    <div
                      role="alert"
                      style={{
                        marginTop: 12,
                        padding: '10px 12px',
                        borderRadius: 8,
                        background: 'rgba(220, 68, 55, 0.12)',
                        border: '1px solid rgba(220, 68, 55, 0.45)',
                        color: '#ff9b92',
                        fontSize: 13,
                        lineHeight: 1.5,
                      }}
                    >
                      {visualErr}
                    </div>
                  )}

                  <p style={{ marginTop: 12, fontSize: 12, opacity: 0.72, lineHeight: 1.6 }}>
                    说明：「一键重绘画面」和「上传 / 替换自定义图片」都会自动同步更新舞台立绘、作品封面与三幕式开场漫画，并保存到云端短链；随后点击「重新生成动态循环」即可用 PixVerse v6 首尾同帧技术生成固定机位无缝动效。
                  </p>

                  <input
                    ref={comicFileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    hidden
                    onChange={(e) => {
                      void handleUploadComicActImage(comicUploadTargetRef.current, e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </div>
              </div>

              {draft.locations?.[0] && (
                <div style={{ marginTop: 22, paddingTop: 18, borderTop: '1px solid rgba(255,255,255,0.08)' }}>
                  <div className="inspector-sec-head" style={{ marginBottom: 12 }}>
                    <h3 style={{ margin: 0, fontSize: 15 }}>开场场景背景（角色与场景拆分 · {draft.locations[0].name}）</h3>
                    <button
                      type="button"
                      className="btn secondary"
                      disabled={backdropBusy || Boolean(visualBusy)}
                      onClick={() => void handleRegenerateOpeningBackdrop()}
                    >
                      {backdropBusy ? '正在重绘场景背景…' : '重绘开场场景背景'}
                    </button>
                  </div>
                  <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start', flexWrap: 'wrap' }}>
                    {draft.locations[0].backdropUrl && (
                      <img
                        src={draft.locations[0].backdropUrl}
                        alt={draft.locations[0].name}
                        style={{
                          width: 96,
                          aspectRatio: '9 / 16',
                          objectFit: 'cover',
                          borderRadius: 8,
                          border: '1px solid rgba(217,164,65,0.28)',
                          flex: '0 0 auto',
                        }}
                      />
                    )}
                    <div className="ins-field" style={{ flex: '1 1 240px', marginBottom: 0 }}>
                      <label>场景空镜提示词（Backdrop Prompt · 9:16 仅环境无前景人物）</label>
                      <textarea
                        rows={3}
                        value={draft.locations[0].backdropPrompt || ''}
                        placeholder="Vertical 9:16 2D anime background illustration of an empty sunlit Chinese high school classroom..."
                        onChange={(e) =>
                          updateDraft((p) => ({
                            ...p,
                            locations: p.locations.map((loc, idx) =>
                              idx === 0 ? { ...loc, backdropPrompt: e.target.value } : loc
                            ),
                          }))
                        }
                      />
                    </div>
                  </div>
                </div>
              )}

              {draft.comicIntro && draft.comicIntro.length > 0 && (
                <div style={{ marginTop: 22, paddingTop: 18, borderTop: '1px solid rgba(255,255,255,0.08)' }}>
                  <div className="inspector-sec-head" style={{ marginBottom: 12 }}>
                    <h3 style={{ margin: 0, fontSize: 15 }}>三幕开场漫画分镜（每幕独立场景图 · 不覆盖主角立绘）</h3>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14 }}>
                    {draft.comicIntro.map((panel, idx) => (
                      <div
                        key={idx}
                        style={{
                          padding: 12,
                          borderRadius: 12,
                          background: 'rgba(255,255,255,0.03)',
                          border: '1px solid rgba(217,164,65,0.22)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 8,
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                          <strong style={{ fontSize: 13, color: '#ffda9e' }}>
                            ACT {idx + 1} · {panel.title}
                          </strong>
                          <span style={{ fontSize: 11, opacity: 0.72 }}>
                            {panel.imageGenerated ? '已生成分镜' : '占位图'}
                          </span>
                        </div>
                        <div
                          style={{
                            width: '100%',
                            aspectRatio: '4 / 3',
                            borderRadius: 8,
                            overflow: 'hidden',
                            background: '#12131a',
                            border: '1px solid rgba(255,255,255,0.08)',
                          }}
                        >
                          {panel.image ? (
                            <img
                              src={panel.image}
                              alt={panel.title}
                              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                            />
                          ) : (
                            <div style={{ width: '100%', height: '100%', display: 'grid', placeItems: 'center', fontSize: 12, opacity: 0.6 }}>
                              暂无分镜图
                            </div>
                          )}
                        </div>
                        <div style={{ fontSize: 12, opacity: 0.78, lineHeight: 1.45 }}>
                          {panel.caption.slice(0, 72)}{panel.caption.length > 72 ? '…' : ''}
                        </div>
                        <textarea
                          rows={2}
                          value={panel.visualPrompt || ''}
                          placeholder="输入该幕 4:3 场景分镜英文提示词…"
                          style={{ fontSize: 12 }}
                          onChange={(e) =>
                            updateDraft((p) => ({
                              ...p,
                              comicIntro: (p.comicIntro || []).map((cp, ci) =>
                                ci === idx ? { ...cp, visualPrompt: e.target.value } : cp
                              ),
                            }))
                          }
                        />
                        <div style={{ display: 'flex', gap: 8 }}>
                          <button
                            type="button"
                            className="btn primary"
                            style={{ flex: 1, padding: '6px 10px', fontSize: 12 }}
                            disabled={comicActBusy !== null || Boolean(visualBusy)}
                            onClick={() => void handleRegenerateComicAct(idx)}
                          >
                            {comicActBusy === idx ? '重绘中…' : '重绘此幕'}
                          </button>
                          <button
                            type="button"
                            className="btn secondary"
                            style={{ padding: '6px 10px', fontSize: 12 }}
                            disabled={comicActBusy !== null || Boolean(visualBusy)}
                            onClick={() => {
                              comicUploadTargetRef.current = idx;
                              comicFileInputRef.current?.click();
                            }}
                          >
                            换图
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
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
                      {loc.stageCompositeUrl || loc.backdropUrl ? (
                        <img className="scene-thumb" src={loc.stageCompositeUrl || loc.backdropUrl} alt={loc.name} />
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
                      <div className="ins-field">
                        <label>该场景专属画面提示词</label>
                        <textarea
                          rows={2}
                          value={(locationWantsEmptyBackdrop(draft) ? loc.backdropPrompt : loc.visualPrompt || loc.backdropPrompt) || ''}
                          placeholder="English 9:16 prompt describing this specific location"
                          onChange={(e) =>
                            updateScene(
                              idx,
                              locationWantsEmptyBackdrop(draft)
                                ? { backdropPrompt: e.target.value }
                                : { visualPrompt: e.target.value }
                            )
                          }
                        />
                      </div>
                      {loc.idleLoopUrl && (
                        <video
                          key={loc.idleLoopUrl}
                          src={loc.idleLoopUrl}
                          poster={loc.stageCompositeUrl || loc.backdropUrl || undefined}
                          autoPlay
                          loop
                          muted
                          playsInline
                          style={{ width: 120, aspectRatio: '9 / 16', objectFit: 'cover', borderRadius: 8 }}
                        />
                      )}
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '8px 0' }}>
                        <button
                          type="button"
                          className="btn secondary"
                          disabled={Boolean(locBusy)}
                          onClick={() => void handleRegenerateLocationArt(idx)}
                        >
                          {locBusy === `art-${idx}` ? '正在重绘…' : '重绘此场景画面'}
                        </button>
                        <button
                          type="button"
                          className="btn secondary"
                          disabled={Boolean(locBusy)}
                          onClick={() => void handleRegenerateLocationLoop(idx)}
                        >
                          {locBusy === `loop-${idx}` ? '正在生成循环…' : '重新生成此场景动态循环'}
                        </button>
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
