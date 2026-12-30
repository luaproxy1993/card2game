import React, { useEffect, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { parseUploadedCardFile } from '../lib/pngCardParser';
import { compileCardToGame, extractRawFromPromptText } from '../lib/compiler';
import {
  downloadTextFile,
  encodeGameToShareHash,
} from '../lib/storage';
import { buildStandaloneHtml } from '../lib/htmlExporter';
import { ensurePortraitHostedOnR2, publishGameToCloud } from '../lib/cloudSync';
import {
  applyComicPanelImageToGame,
  canUsePixverse,
  generateComicPanelImage,
  fuseCharacterIntoAllLocations,
  generateAllLocationBackdrops,
  generateAllLocationLoops,
  findIncompleteLocations,
  LocationAssetError,
  isComicSceneCandidate,
  PixverseQuotaError,
} from '../lib/pixverseIdle';
import { FEATURED_THEMES, HUD_THEMES } from '../lib/themes';
import type {
  ApiConfig,
  GamePackage,
  GameShellMode,
  HudThemeId,
  ImportedCardRaw,
} from '../types';

interface Props {
  shellMode: GameShellMode;
  hudTheme: HudThemeId;
  libraryCount: number;
  apiConfig: ApiConfig;
  isLiveApi: boolean;
  onChangeShell: (mode: GameShellMode) => void;
  onChangeTheme: (theme: HudThemeId) => void;
  onGameCreated: (game: GamePackage, cloud?: { id: string; editToken: string }) => void;
  onOpenPlay: (game: GamePackage, opts?: { fresh?: boolean }) => void;
  onOpenStudio: (game: GamePackage, cloud?: { id: string; editToken: string }) => void;
  onOpenLibrary: () => void;
  onOpenApi: () => void;
  nav?: React.ReactNode;
}

interface BuildStep {
  code: string;
  label: string;
  detail: string;
  status: 'pending' | 'active' | 'done' | 'error';
}

interface BuiltResult {
  game: GamePackage;
  playUrl: string;
  studioUrl: string;
  isShortLink: boolean;
  cloudId?: string;
  cloudEditToken?: string;
}

const INITIAL_STEPS: BuildStep[] = [
  { code: '01', label: '解析角色卡 / 设定', detail: '读取角色名、立绘与设定文本', status: 'pending' },
  { code: '02', label: 'AI 编译剧情与三幕分镜', detail: '生成场景、数值、开场白与分幕脚本', status: 'pending' },
  { code: '03', label: '绘制三幕开场漫画与全部场景画面', detail: '并发绘制三幕剧情分镜与每个地点的专属场景图', status: 'pending' },
  { code: '04', label: '每个场景的固定机位动态循环', detail: '为每个地点分别生成无缝动态循环', status: 'pending' },
  { code: '05', label: '打包托管素材并生成游玩短链', detail: '固化全部 R2 素材，就绪后开放 100% 即刻游玩', status: 'pending' },
];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Percentage window for each of the 5 steps. */
const STEP_RANGE: Array<{ from: number; to: number }> = [
  { from: 2, to: 12 },
  { from: 12, to: 28 },
  { from: 28, to: 62 },
  { from: 62, to: 92 },
  { from: 92, to: 99 },
];

/** Minimum time each fast local step stays visible. */
const STEP_MIN_MS = [240, 320, 200, 200, 280];

async function holdStep(stepIndex: number, startedAt: number) {
  const left = (STEP_MIN_MS[stepIndex] ?? 240) - (performance.now() - startedAt);
  if (left > 0) await sleep(left);
}

export const CreatorView: React.FC<Props> = ({
  shellMode,
  hudTheme,
  libraryCount,
  apiConfig,
  isLiveApi,
  onChangeShell,
  onChangeTheme,
  onGameCreated,
  onOpenPlay,
  onOpenStudio,
  onOpenLibrary,
  onOpenApi,
  nav,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [metaWarning, setMetaWarning] = useState<string | null>(null);
  // Plain image without SillyTavern metadata: kept as the portrait while the user pastes the setting text.
  const [pendingPortrait, setPendingPortrait] = useState<{ dataUrl: string; fileName: string } | null>(null);
  const [portraitNotice, setPortraitNotice] = useState<string | null>(null);
  const [copyErr, setCopyErr] = useState<string | null>(null);
  const [steps, setSteps] = useState<BuildStep[] | null>(null);
  const [result, setResult] = useState<BuiltResult | null>(null);
  const [copiedWhich, setCopiedWhich] = useState<'play' | 'studio' | null>(null);
  const [percent, setPercent] = useState(0);
  const [activeStep, setActiveStep] = useState(0);
  const [runId, setRunId] = useState(0);
  const progressCardRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef(0);
  const percentRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const runningRef = useRef(false);
  const lastLoaderRef = useRef<{ loader: () => Promise<{ raw: ImportedCardRaw; summary: string }>; fileName?: string } | null>(null);
  const resumeGameRef = useRef<GamePackage | null>(null);
  const [retryKind, setRetryKind] = useState<'resume' | 'restart' | null>(null);

  const stopPercentTimer = () => {
    if (timerRef.current != null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const startPercentTimer = () => {
    stopPercentTimer();
    timerRef.current = window.setInterval(() => {
      const stage = stageRef.current;
      if (stage < 0 || stage > 4) return;
      const { from, to } = STEP_RANGE[stage];
      let cur = percentRef.current;
      if (cur < from) cur = from;
      let next: number;
      if (stage === 1 || stage === 2 || stage === 3) {
        // Ease asymptotically during AI compilation & PixVerse rendering so progress stays smooth without stalling.
        const rate = stage === 1 ? 0.045 : 0.012;
        next = cur + Math.max(0.03, (to - cur) * rate);
        next = Math.min(next, to - 0.5);
      } else {
        next = Math.min(to, cur + Math.max(0.35, (to - cur) * 0.16));
      }
      percentRef.current = next;
      setPercent(next);
    }, 70);
  };

  useEffect(() => () => stopPercentTimer(), []);

  useEffect(() => {
    if (!err) return;
    const id = window.requestAnimationFrame(() => {
      const card = progressCardRef.current;
      if (!card) return;
      const rect = card.getBoundingClientRect();
      const parent = card.closest('.scroll')?.getBoundingClientRect();
      const top = Math.max(0, parent?.top ?? 0);
      const bottom = Math.min(window.innerHeight, parent?.bottom ?? window.innerHeight);
      if (rect.top < top || rect.top > bottom - 160) {
        card.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
    return () => window.cancelAnimationFrame(id);
  }, [err]);

  // Mobile: bring the live percentage + spinner into view as soon as generation starts.
  useEffect(() => {
    if (runId === 0) return;
    const id = window.requestAnimationFrame(() => {
      progressCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    return () => window.cancelAnimationFrame(id);
  }, [runId]);

  const setStep = (idx: number, status: BuildStep['status'], detail?: string) => {
    setSteps((prev) =>
      prev
        ? prev.map((s, i) => (i === idx ? { ...s, status, detail: detail ?? s.detail } : s))
        : prev
    );
  };

  const runPipeline = async (
    loader: () => Promise<{ raw: ImportedCardRaw; summary: string }>,
    opts: { fileName?: string; resume?: boolean } = {}
  ) => {
    if (runningRef.current) return;
    if (!opts.resume) {
      lastLoaderRef.current = { loader, fileName: opts.fileName };
      resumeGameRef.current = null;
    }
    setRetryKind(null);
    runningRef.current = true;
    setBusy(true);
    setErr(null);
    setMetaWarning(null);
    setCopyErr(null);
    setResult(null);
    setSteps(INITIAL_STEPS.map((s, i) => ({ ...s, status: i === 0 ? 'active' : 'pending' })));
    stageRef.current = 0;
    percentRef.current = 4;
    setActiveStep(0);
    setPercent(4);
    setRunId((n) => n + 1);
    startPercentTimer();

    try {
      const step0At = performance.now();
      // Paint the initial progress before starting to read and decode the card.
      await sleep(0);
      const resumeGame = opts.resume ? resumeGameRef.current : null;
      let parseTimer: number | undefined;
      let loaded: { raw: ImportedCardRaw; summary: string } = {
        raw: null as unknown as ImportedCardRaw,
        summary: '',
      };
      if (!resumeGame) {
      try {
        loaded = await Promise.race([
          loader(),
          new Promise<never>((_, reject) => {
            parseTimer = window.setTimeout(
              () => reject(new Error('解析角色卡超时，请重新上传或改用粘贴设定。')),
              25000
            );
          }),
        ]);
      } finally {
        if (parseTimer !== undefined) window.clearTimeout(parseTimer);
      }
      }
      const { raw, summary } = loaded;
      if (!resumeGame && raw.metadataMissing) {
        // Stop at step 0: never compile (no DeepSeek, no PixVerse) from a filename like mmexport…
        stopPercentTimer();
        setSteps(null);
        setPercent(0);
        setResult(null);
        const fileName = opts.fileName || '';
        const looksWechat =
          /^mmexport/i.test(fileName) ||
          /\.(jpe?g|webp)$/i.test(fileName);
        setPendingPortrait(raw.portraitDataUrl ? { dataUrl: raw.portraitDataUrl, fileName } : null);
        setPortraitNotice(
          looksWechat
            ? '检测到这张图片不含 SillyTavern 角色卡元数据（微信直接发图或保存到相册会重压图片并抹掉 PNG 隐藏设定，常见特征就是 mmexport... 文件名或 .jpg 格式）。请改用「原文件」发送原始 .png / .json 角色卡再上传，或直接保留这张立绘并在下方粘贴完整角色/游戏设定文本。'
            : '检测到这张图片不含 SillyTavern 角色卡元数据，已停止生成，不会凭文件名编造剧情。你可以重新上传原始 .png / .json 角色卡，或直接保留这张立绘并在下方粘贴完整角色/游戏设定文本。'
        );
        setPasteOpen(true);
        return;
      }
      if (!resumeGame) {
        setPendingPortrait(null);
        setPortraitNotice(null);
        await holdStep(0, step0At);
        setStep(0, 'done', summary);
      } else {
        setStep(0, 'done', '已保留上次解析结果');
      }

      const bumpPercent = (val: number) => {
        if (val > percentRef.current) {
          percentRef.current = val;
          setPercent(val);
        }
      };

      // Step 2 (12% -> 28%): DeepSeek compile + host PNG portrait to R2 early
      stageRef.current = 1;
      bumpPercent(STEP_RANGE[1].from);
      setActiveStep(1);
      setStep(
        1,
        'active',
        apiConfig.mode === 'offline' ? '本地骨架编译器构建中…' : '正在调用 DeepSeek 编译玩法骨架与三幕分镜…'
      );
      const step1At = performance.now();
      let workingGame: GamePackage;
      let usedAi = true;
      if (resumeGame) {
        workingGame = resumeGame;
        setStep(1, 'done', `沿用已编译剧情 · ${workingGame.locations.length} 场景 · 继续补齐缺失的场景素材`);
      } else {
      const compiled = await compileCardToGame(raw, shellMode, hudTheme, apiConfig);
      workingGame = compiled.game;
      usedAi = compiled.usedAi;
      if (workingGame.portraitUrl && workingGame.portraitUrl.startsWith('data:image/') && apiConfig.sponsorProxyUrl.trim()) {
        setStep(1, 'active', '剧情编译完成，正在将原卡立绘托管至 R2…');
        try {
          workingGame = await ensurePortraitHostedOnR2(workingGame, apiConfig);
        } catch {
          // keep dataUrl; publishGameToCloud will retry
        }
      }
      await holdStep(1, step1At);
      setStep(
        1,
        'done',
        `${usedAi ? 'AI 完整编译' : '本地编译'} · ${workingGame.locations.length} 场景 · ${workingGame.stats.length} 数值 · ${workingGame.comicIntro?.length || 0} 幕分镜`
      );
      }
      bumpPercent(STEP_RANGE[2].from);

      const pixverseEnabled = canUsePixverse(apiConfig);

      // Step 3 (28% -> 62%): 3-act comic scene art + a dedicated 9:16 image for EVERY declared location
      stageRef.current = 2;
      setActiveStep(2);
      const locationCount = workingGame.locations?.length || 0;
      if (pixverseEnabled && workingGame.sourceKind !== 'showcase') {
        const pendingComicIndices = isComicSceneCandidate(workingGame)
          ? (workingGame.comicIntro || [])
              .map((p, idx) => (!p.imageGenerated && (p.visualPrompt || p.caption || '').trim() ? idx : -1))
              .filter((idx) => idx >= 0)
          : [];
        let comicDone = 0;
        let comicFailed = 0;
        let locDone = workingGame.locations.filter((l) => l.backdropGenerated && l.backdropUrl).length;
        const formatStep3Status = () => {
          const parts: string[] = [];
          if (pendingComicIndices.length > 0) {
            parts.push(`三幕漫画 ${comicDone}/${pendingComicIndices.length}${comicFailed > 0 ? `（${comicFailed} 幕未完成）` : ''}`);
          }
          parts.push(`${locDone}/${locationCount} 场景画面`);
          return parts.join(' · ');
        };
        setStep(2, 'active', formatStep3Status());

        // Comic results are collected and merged AFTER location art finishes, so a late comic
        // callback can never overwrite freshly generated per-location backdrops.
        const comicResults: Array<{ idx: number; imageUrl: string; visualPrompt: string }> = [];
        const comicPromise = Promise.allSettled(
          pendingComicIndices.map((actIdx) =>
            generateComicPanelImage(workingGame, actIdx, apiConfig)
              .then(({ imageUrl, visualPrompt }) => {
                comicResults.push({ idx: actIdx, imageUrl, visualPrompt });
                comicDone += 1;
                setStep(2, 'active', formatStep3Status());
              })
              .catch(() => {
                comicFailed += 1;
                setStep(2, 'active', formatStep3Status());
              })
          )
        );

        let backdropError: unknown = null;
        const backdropPromise = generateAllLocationBackdrops(workingGame, apiConfig, (p) => {
          locDone = p.done;
          const frac = (comicDone + p.done) / Math.max(1, pendingComicIndices.length + p.total);
          bumpPercent(STEP_RANGE[2].from + frac * (STEP_RANGE[2].to - STEP_RANGE[2].from - 1));
          setStep(2, 'active', formatStep3Status());
        })
          .then((g) => {
            workingGame = g;
          })
          .catch((err) => {
            backdropError = err;
            const partial = (err as LocationAssetError)?.partialGame;
            if (partial) workingGame = partial;
          });

        await Promise.all([comicPromise, backdropPromise]);
        for (const c of comicResults) {
          workingGame = applyComicPanelImageToGame(workingGame, c.idx, c.imageUrl, c.visualPrompt);
        }
        if (backdropError) {
          resumeGameRef.current = workingGame;
          if (backdropError instanceof PixverseQuotaError) {
            throw new Error('PixVerse 额度已用完，无法为每个地点生成专属场景画面。本次不会标记为 100% 可玩。');
          }
          throw backdropError;
        }
        const missingBg = findIncompleteLocations(workingGame).backdrops;
        if (missingBg.length > 0) {
          resumeGameRef.current = workingGame;
          throw new LocationAssetError('backdrop', missingBg);
        }
        locDone = locationCount;
        setStep(2, 'done', formatStep3Status());
      } else {
        setStep(2, 'done', '已跳过（当前模式未启用 PixVerse 代理）');
      }
      bumpPercent(STEP_RANGE[3].from);

      // Step 4 (62% -> 92%): PNG cards fuse the character into EVERY location, then a locked-camera loop per location
      stageRef.current = 3;
      setActiveStep(3);
      if (pixverseEnabled && workingGame.sourceKind !== 'showcase') {
        if (workingGame.sourceKind === 'png' && workingGame.portraitUrl) {
          setStep(3, 'active', '正在把主角融入各个场景…');
          try {
            workingGame = await fuseCharacterIntoAllLocations(workingGame, apiConfig, (p) => {
              setStep(3, 'active', `主角融入场景 ${p.done}/${p.total}`);
              bumpPercent(STEP_RANGE[3].from + (p.done / Math.max(1, p.total)) * 8);
            });
          } catch (err) {
            if (err instanceof PixverseQuotaError) {
              resumeGameRef.current = workingGame;
              throw new Error('PixVerse 额度已用完，无法完成场景融合与动态循环。本次不会标记为 100% 可玩。');
            }
          }
        }

        let loopDone = workingGame.locations.filter((l) => l.idleLoopGenerated && l.idleLoopUrl).length;
        setStep(3, 'active', `${loopDone}/${locationCount} 场景动态循环`);
        try {
          workingGame = await generateAllLocationLoops(workingGame, apiConfig, (p) => {
            loopDone = p.done;
            setStep(3, 'active', `${p.done}/${p.total} 场景动态循环`);
            bumpPercent(Math.max(percentRef.current, 72 + (p.done / Math.max(1, p.total)) * 19));
          });
        } catch (err) {
          const partial = (err as LocationAssetError)?.partialGame;
          if (partial) workingGame = partial;
          resumeGameRef.current = workingGame;
          if (err instanceof PixverseQuotaError) {
            throw new Error('PixVerse 额度已用完，无法为每个地点生成专属动态循环。本次不会标记为 100% 可玩。');
          }
          throw err;
        }
        const missingLoops = findIncompleteLocations(workingGame).loops;
        if (missingLoops.length > 0) {
          resumeGameRef.current = workingGame;
          throw new LocationAssetError('loop', missingLoops);
        }
        setStep(3, 'done', `${locationCount}/${locationCount} 场景动态循环已托管至 R2`);
      } else {
        setStep(3, 'done', '已跳过（当前模式未启用 PixVerse 代理）');
      }
      bumpPercent(STEP_RANGE[4].from);

      // Step 5 (92% -> 100%): Publish asset-complete package ONCE to Cloud KV/R2 & unlock 100% instant play!
      stageRef.current = 4;
      setActiveStep(4);
      setStep(4, 'active', '正在打包全部 R2 素材并生成即开游玩短链…');
      const step4At = performance.now();

      if (pixverseEnabled && workingGame.sourceKind !== 'showcase') {
        const gate = findIncompleteLocations(workingGame);
        if (gate.backdrops.length > 0 || gate.loops.length > 0) {
          resumeGameRef.current = workingGame;
          throw gate.backdrops.length > 0
            ? new LocationAssetError('backdrop', gate.backdrops)
            : new LocationAssetError('loop', gate.loops);
        }
      }

      let finalGame = workingGame;
      let playUrl = '';
      let studioUrl = '';
      let isShortLink = false;
      let cloudId: string | undefined;
      let cloudEditToken: string | undefined;

      try {
        const cloud = await publishGameToCloud(workingGame, apiConfig);
        if (cloud) {
          finalGame = cloud.game;
          playUrl = cloud.playUrl;
          studioUrl = cloud.studioUrl;
          isShortLink = true;
          cloudId = cloud.id;
          cloudEditToken = cloud.editToken;
        }
      } catch {
        // seamlessly fall back to instant local links
      }

      onGameCreated(
        finalGame,
        cloudId && cloudEditToken ? { id: cloudId, editToken: cloudEditToken } : undefined
      );

      if (!playUrl) {
        const base = window.location.origin + window.location.pathname;
        const encoded = await encodeGameToShareHash(finalGame);
        playUrl = base + encoded.hash;
        studioUrl = `${base}#studio=${encodeURIComponent(finalGame.id)}`;
      }

      await holdStep(4, step4At);
      setStep(
        4,
        'done',
        isShortLink ? `全部素材已托管 · 云端短链已生成（#${cloudId}）` : '全部素材已就绪 · 已生成即开游玩链接'
      );
      stopPercentTimer();
      stageRef.current = 5;
      percentRef.current = 100;
      setPercent(100);
      setResult({ game: finalGame, playUrl, studioUrl, isShortLink, cloudId, cloudEditToken });
    } catch (e) {
      stopPercentTimer();
      const message =
        (e instanceof Error && e.message) ||
        (typeof e === 'string' && e) ||
        '导入失败，请换一张角色卡或改用粘贴设定。';
      const failedStep = Math.max(0, Math.min(INITIAL_STEPS.length - 1, stageRef.current));
      setSteps((prev) =>
        prev
          ? prev.map((s, i) =>
              i === failedStep
                ? { ...s, status: 'error', detail: message }
                : s.status === 'active'
                  ? { ...s, status: 'pending' }
                  : s
            )
          : prev
      );
      setErr(message);
      setRetryKind(resumeGameRef.current ? 'resume' : lastLoaderRef.current ? 'restart' : null);
    } finally {
      stopPercentTimer();
      runningRef.current = false;
      setBusy(false);
    }
  };

  const handleFile = (file?: File) => {
    if (!file || busy) return;
    void runPipeline(async () => {
      const raw = await parseUploadedCardFile(file);
      const len = (raw.description.length + raw.personality.length + raw.scenario.length);
      return {
        raw,
        summary: `${/\.docx$/i.test(file.name) ? 'Word 文档设定' : /\.(txt|md)$/i.test(file.name) ? '文本设定' : /\.jpe?g$/i.test(file.name) ? 'JPEG 图片' : /\.webp$/i.test(file.name) ? 'WebP 图片' : raw.sourceKind === 'png' ? 'PNG 角色卡' : 'JSON 角色卡'}「${raw.name}」· ${raw.portraitDataUrl ? '含立绘' : '无图'} · ${len} 字设定`,
      };
    }, { fileName: file.name });
  };

  const handlePasteRun = () => {
    if (!pasteText.trim() || busy) return;
    const attached = pendingPortrait;
    setPendingPortrait(null);
    setPortraitNotice(null);
    void runPipeline(async () => {
      const raw = extractRawFromPromptText(pasteText.trim());
      if (attached?.dataUrl) raw.portraitDataUrl = attached.dataUrl;
      return {
        raw,
        summary: `文游设定「${raw.name}」· 共 ${pasteText.trim().length} 字${attached?.dataUrl ? ' · 已附上刚才的立绘' : ''}`,
      };
    });
  };

  const copyText = async (which: 'play' | 'studio', text: string) => {
    try {
      setCopyErr(null);
      await navigator.clipboard.writeText(text);
      setCopiedWhich(which);
      window.setTimeout(() => setCopiedWhich(null), 2000);
    } catch {
      setCopyErr('复制失败，请长按链接或导出单文件 HTML。');
    }
  };

  const exportOfflineHtml = (g: GamePackage) => {
    const html = buildStandaloneHtml(g);
    const safeName = g.title.replace(/[\\/:*?"<>|]/g, '_') || 'card2game';
    downloadTextFile(`${safeName}.html`, html, 'text/html;charset=utf-8');
  };

  return (
    <div className="studio">
      {nav ?? (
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
            <span className="brand-page">Creator</span>
          </div>
  
          <div className="topbar-right">
            <button type="button" className="navlink" onClick={onOpenApi}>
              <span className={`status-dot ${isLiveApi ? 'live' : ''}`} />
              <span>API 设置</span>
            </button>
            <button type="button" className="navlink" onClick={onOpenLibrary}>
              <span>示范游戏</span>
              <span className="pill-count">{libraryCount}</span>
              <ChevronRight size={14} />
            </button>
          </div>
        </header>
      )}

      <div className="scroll">
        <div className="column">
          <div className="drop-wrap">
            <h1 className="headline">把角色卡拖进来</h1>
            <p className="sub">
              手机或电脑上传 PNG / JSON 角色卡，或直接拖入 .docx / .txt / .md 小红书文游文档，一键生成带画面与动效的「游玩链接」和「线上后台修改页」。
            </p>

            {portraitNotice && (
              <div className="progress-error" role="alert" style={{ borderColor: '#d9a441', width: '100%', marginBottom: 14, textAlign: 'left' }}>
                <div className="progress-error-message">{portraitNotice}</div>
              </div>
            )}

            {/* Progress Rail + Dual-Link Result Card */}
            {steps && (
              <section className={`progress-card${err ? ' has-error' : ''}`} aria-live="polite" ref={progressCardRef}>
                <div className="progress-head">
                  <div>
                    <div className="progress-kicker">
                      {err ? '导入中断' : result ? '全部素材已备齐 · 100% 开箱即玩' : '正在将角色卡编译成可玩游戏'}
                    </div>
                    <h2 className="progress-title">
                      {err ? '未能完成解析或编译' : result ? result.game.title : '正在构建你的专属作品…'}
                    </h2>
                  </div>
                  <span className={`progress-badge ${err ? 'error' : result ? 'done' : 'running'}`}>
                    {err ? '失败' : result ? '已完成 · 100%' : `${Math.min(98, Math.round(percent))}%`}
                  </span>
                </div>

                {metaWarning && (
                  <div className="progress-error" role="alert" style={{ borderColor: '#d9a441' }}>
                    <div className="progress-error-message">{metaWarning}</div>
                  </div>
                )}

                {err && (
                  <div className="progress-error" role="alert">
                    <div className="progress-error-message">{err}</div>
                    <div className="progress-error-hint">可以在下方重新选择文件，或改用粘贴设定。</div>
                    {retryKind && (
                      <button
                        type="button"
                        className="btn primary"
                        style={{ marginTop: 10 }}
                        disabled={busy}
                        onClick={() => {
                          const last = lastLoaderRef.current;
                          if (!last) return;
                          void runPipeline(last.loader, {
                            fileName: last.fileName,
                            resume: retryKind === 'resume' && Boolean(resumeGameRef.current),
                          });
                        }}
                      >
                        {retryKind === 'resume' ? '重试补齐缺失的场景素材' : '重试'}
                      </button>
                    )}
                  </div>
                )}

                <div className="progress-meter">
                  <div className="progress-meter-head">
                    <span className="progress-meter-label">
                      {result
                        ? '05 全部开场漫画、舞台动效与短链已就绪'
                        : `${steps[activeStep]?.code ?? '01'} ${steps[activeStep]?.label ?? '解析角色卡 / 设定'}`}
                    </span>
                    <span className="progress-meter-pct">
                      {err ? '失败' : result ? '已完成 · 100%' : `${Math.min(98, Math.round(percent))}%`}
                    </span>
                  </div>
                  <div
                    className="progress-meter-track"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={result ? 100 : Math.min(98, Math.round(percent))}
                  >
                    <div
                      className={`progress-meter-fill ${err ? 'error' : result ? 'done' : 'running'}`}
                      style={{ width: `${result ? 100 : Math.min(98, percent)}%` }}
                    />
                  </div>
                </div>

                <div className="progress-rail" aria-hidden="true">
                  {steps.map((step, idx) => (
                    <React.Fragment key={step.code}>
                      <div className={`rail-node ${err && step.status === 'active' ? 'error' : step.status}`}>
                        {!err && !result && step.status === 'active' && <span className="rail-spinner" aria-hidden="true" />}
                        <span className="rail-node-label">{step.status === 'done' ? '✓' : step.status === 'error' ? '!' : step.code}</span>
                      </div>
                      {idx < steps.length - 1 && (
                        <div className={`rail-line ${step.status === 'done' ? 'done' : ''}`} />
                      )}
                    </React.Fragment>
                  ))}
                </div>

                <ol className="progress-steps">
                  {steps.map((step) => (
                    <li key={step.code} className={`progress-step ${err && step.status === 'active' ? 'error' : step.status}`}>
                      <span className="step-code">{step.code}</span>
                      <div className="step-body">
                        <div className="step-label">{step.label}</div>
                        <div className="step-detail">{step.detail}</div>
                        {step.status === 'active' && !result && !err && (
                          <div className="step-live">正在处理中…</div>
                        )}
                      </div>
                      {step.status === 'active' && !result && !err && (
                        <span className="step-spinner" aria-hidden="true" />
                      )}
                    </li>
                  ))}
                </ol>

                {result && (
                  <div className="result-dual-card">
                    <div className="result-link-box">
                      <div className="result-link-head">
                        <span className="result-tag play">游玩链接</span>
                        <span className="result-hint">
                          {result.isShortLink ? '云端短链 · 手机直开' : '免服务器直开链接'}
                        </span>
                      </div>
                      <div className="result-url-preview">{result.playUrl}</div>
                      <div className="result-btn-row">
                        <button
                          type="button"
                          className="btn primary"
                          onClick={() => onOpenPlay(result.game, { fresh: true })}
                        >
                          立即游玩
                        </button>
                        <button
                          type="button"
                          className="btn secondary"
                          onClick={() => copyText('play', result.playUrl)}
                        >
                          {copiedWhich === 'play' ? '已复制 ✓' : '复制游玩链接'}
                        </button>
                      </div>
                    </div>

                    <div className="result-link-box">
                      <div className="result-link-head">
                        <span className="result-tag edit">线上修改与后台拆解页</span>
                        <span className="result-hint">查看人设提示词、场景底图、数值与 JSON 源码</span>
                      </div>
                      <div className="result-url-preview">{result.studioUrl}</div>
                      <div className="result-btn-row">
                        <button
                          type="button"
                          className="btn secondary"
                          onClick={() =>
                            onOpenStudio(
                              result.game,
                              result.cloudId && result.cloudEditToken
                                ? { id: result.cloudId, editToken: result.cloudEditToken }
                                : undefined
                            )
                          }
                        >
                          打开后台修改页
                        </button>
                        <button
                          type="button"
                          className="btn secondary"
                          onClick={() => copyText('studio', result.studioUrl)}
                        >
                          {copiedWhich === 'studio' ? '已复制 ✓' : '复制修改链接'}
                        </button>
                      </div>
                    </div>

                    <div className="result-footer-row">
                      <button
                        type="button"
                        className="btn secondary"
                        onClick={() => exportOfflineHtml(result.game)}
                      >
                        导出单文件 HTML（离线备份）
                      </button>
                      <button
                        type="button"
                        className="btn quiet"
                        onClick={() => {
                          setSteps(null);
                          setResult(null);
                          setErr(null);
                        }}
                      >
                        继续上传下一张卡
                      </button>
                    </div>
                  </div>
                )}
              </section>
            )}

            {!result && (
              <>
                <div
                  className={`drop ${dragging ? 'over' : ''}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => !busy && inputRef.current?.click()}
                  onKeyDown={(e) => {
                    if ((e.key === 'Enter' || e.key === ' ') && !busy) {
                      e.preventDefault();
                      inputRef.current?.click();
                    }
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragging(false);
                    handleFile(e.dataTransfer.files?.[0]);
                  }}
                >
                  <input
                    ref={inputRef}
                    type="file"
                    accept=".png,.json,.docx,.txt,.md,.jpg,.jpeg,.webp,image/png,application/json,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown,image/jpeg,image/webp"
                    hidden
                    onChange={(e) => {
                      handleFile(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                  <div className="drop-icon" aria-hidden="true">
                    {busy ? '…' : '+'}
                  </div>
                  <div className="drop-title">
                    {busy ? '正在编译角色卡 / 文档…' : '拖入角色卡或 .docx 小红书文游文档'}
                  </div>
                  <div className="drop-hint">支持 PNG / JSON 角色卡、.docx / .txt / .md 小红书文游指令（纯文游自动补图并加动效）</div>
                </div>

                <button
                  type="button"
                  className="textlink"
                  onClick={() => {
                    if (pasteOpen && pendingPortrait) {
                      setPendingPortrait(null);
                      setPortraitNotice(null);
                    }
                    setPasteOpen((v) => !v);
                  }}
                >
                  {pasteOpen ? '收起文本输入' : '或粘贴小红书 / 文游指令'}
                </button>

                {pasteOpen && (
                  <div className="paste-box">
                    {pendingPortrait && (
                      <div
                        className="pending-portrait"
                        style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8, fontSize: 13 }}
                      >
                        <img
                          src={pendingPortrait.dataUrl}
                          alt="已保留的立绘"
                          style={{ width: 44, height: 44, objectFit: 'cover', borderRadius: 8 }}
                        />
                        <span style={{ flex: 1 }}>
                          已保留「{pendingPortrait.fileName || '这张图片'}」作为立绘，粘贴设定后会和它一起生成。
                        </span>
                        <button
                          type="button"
                          className="textlink"
                          onClick={() => {
                            setPendingPortrait(null);
                            setPortraitNotice(null);
                          }}
                        >
                          移除立绘
                        </button>
                      </div>
                    )}
                    <textarea
                      placeholder="粘贴小红书文游指令、角色设定、世界书或故事开头……"
                      value={pasteText}
                      onChange={(e) => setPasteText(e.target.value)}
                    />
                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                      <button
                        type="button"
                        className="btn primary"
                        disabled={busy || !pasteText.trim()}
                        onClick={handlePasteRun}
                      >
                        {busy ? '生成中…' : '开始生成'}
                      </button>
                    </div>
                  </div>
                )}

                <details className="adv">
                  <summary>高级选项</summary>
                  <div className="adv-grid">
                    <div>
                      <div className="adv-label">玩法壳子</div>
                      <div className="chip-row">
                        {(
                          [
                            ['theater', '剧情对话'],
                            ['adventure', '探索解谜'],
                            ['raising', '养成日程'],
                          ] as const
                        ).map(([id, label]) => (
                          <button
                            key={id}
                            type="button"
                            className={`ins-chip ${shellMode === id ? 'active' : ''}`}
                            onClick={() => onChangeShell(id)}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <div className="adv-label">界面风格</div>
                      <div className="chip-row">
                        {FEATURED_THEMES.map((id) => (
                          <button
                            key={id}
                            type="button"
                            className={`ins-chip ${hudTheme === id ? 'active' : ''}`}
                            onClick={() => onChangeTheme(id)}
                          >
                            {HUD_THEMES[id].name}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </details>
              </>
            )}

            {(copyErr || (err && !steps)) && (
              <div className="inspector-error" style={{ width: '100%', marginTop: 14 }}>{copyErr || err}</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
