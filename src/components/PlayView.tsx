import { buildThreeActsFromOpening, sanitizeCardText } from '../lib/cardSanitizer';
import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Compass,
  Download,
  Film,
  HeartPulse,
  Box,
  Menu,
  Play,
  RotateCcw,
  Save,
  Settings,
  Share2,
  Sliders,
  Users,
  X,
} from 'lucide-react';
import { buildThemeStyle, FEATURED_THEMES, HUD_THEMES } from '../lib/themes';
import {
  createPackedAlpha,
  frameBustElements,
  measureSbsBust,
  measureStillBust,
  type BustBounds,
} from '../lib/sbsAlpha';
import { mountStagePan } from '../lib/stagePan';
import type { SplatOrbitTarget } from './SplatStage';

const SplatStage = lazy(() => import('./SplatStage'));
const SPLAT_PREF_KEY = 'c2g:3dgs-enabled';
import type { GamePackage, HudThemeId, LogEntry, StatDeltaToast } from '../types';
import type { ComicGenState, IdleLoopState } from '../lib/pixverseIdle';

interface Props {
  game: GamePackage;
  busy: boolean;
  pixverseBusy: boolean;
  idleLoopState?: IdleLoopState | null;
  comicGenState?: ComicGenState | null;
  recentDeltas: Record<string, number>;
  deltaToasts: StatDeltaToast[];
  onBack: () => void;
  onAction: (text: string) => Promise<void>;
  onSwitchLocation: (locId: string) => void;
  onSelectCast: (castId: string) => void;
  onChangeTheme: (theme: HudThemeId) => void;
  onTriggerPixverse: () => Promise<void>;
  onOpenEditor: () => void;
  onOpenStudio: () => void;
  onOpenSaves: () => void;
  onExportLightSave?: () => void;
  onResetProgress?: () => void;
  onOpenShare: () => void;
  onOpenApi: () => void;
}

type OverlayKind = null | 'actions' | 'reply' | 'log' | 'menu';
type MenuSubView = 'home' | 'places' | 'status' | 'cast';

export const PlayView: React.FC<Props> = ({
  game,
  busy,
  pixverseBusy,
  idleLoopState,
  comicGenState,
  deltaToasts,
  onBack,
  onAction,
  onSwitchLocation,
  onSelectCast,
  onChangeTheme,
  onTriggerPixverse,
  onOpenEditor,
  onOpenStudio,
  onOpenSaves,
  onExportLightSave,
  onResetProgress,
  onOpenShare,
  onOpenApi,
}) => {
  const [overlay, setOverlay] = useState<OverlayKind>(null);
  const [endingDismissedTurn, setEndingDismissedTurn] = useState<number | null>(null);
  const [menuSub, setMenuSub] = useState<MenuSubView>('home');
  const [inputText, setInputText] = useState('');
  const [isComposing, setIsComposing] = useState(false);
  const [sbsReady, setSbsReady] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [visibleDeltas, setVisibleDeltas] = useState<StatDeltaToast[]>([]);
  const [comicIdx, setComicIdx] = useState(0);
  const [showComic, setShowComic] = useState<boolean>(() => {
    if (game.turn > 0) return false;
    if (!game.comicIntro || game.comicIntro.length === 0) return false;
    try {
      return localStorage.getItem(`c2g:comic-seen:${game.id}`) !== '1';
    } catch {
      return true;
    }
  });

  const sceneRef = useRef<HTMLDivElement | null>(null);
  const panHandleRef = useRef<HTMLButtonElement | null>(null);
  const splatOrbitRef = useRef<SplatOrbitTarget>({ yaw: 0, pitch: 0 });
  const [splatEnabled, setSplatEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SPLAT_PREF_KEY) !== '0';
    } catch {
      return true;
    }
  });
  const [splatFailed, setSplatFailed] = useState(false);
  const bgImgRef = useRef<HTMLImageElement | null>(null);
  const bgVideoRef = useRef<HTMLVideoElement | null>(null);
  const bustRef = useRef<HTMLImageElement | null>(null);
  const pixverseVideoRef = useRef<HTMLVideoElement | null>(null);
  const sbsCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sbsVideoRef = useRef<HTMLVideoElement | null>(null);
  const speechRef = useRef<HTMLDivElement | null>(null);
  const logBodyRef = useRef<HTMLDivElement | null>(null);
  const replyInputRef = useRef<HTMLTextAreaElement | null>(null);

  const currentLoc =
    game.locations.find((l) => l.id === game.currentLocationId) || game.locations[0];
  const isOpeningLoc = Boolean(currentLoc && game.locations[0] && currentLoc.id === game.locations[0].id);
  const bgUrl =
    currentLoc?.stageCompositeUrl ||
    currentLoc?.backdropUrl ||
    (isOpeningLoc ? game.stageCompositeUrl || game.backdropUrl : '') ||
    // Legacy saved games that never generated per-location art may still share the game backdrop.
    (game.locations.some((l) => l.backdropGenerated) ? '' : game.backdropUrl);
  const activeCast =
    game.cast.find((c) => c.id === game.activeCastId) || game.cast[0];
  const bustUrl = activeCast?.bustUrl || game.portraitUrl;
  // Pure-text games use a full-frame scene illustration as the "portrait"; never overlay it as a bust,
  // otherwise it covers every location with the opening scene.
  const bustIsSceneArt =
    Boolean(bustUrl) &&
    (game.sourceKind === 'prompt' ||
      game.locations.some((l) => l.backdropUrl === bustUrl || l.stageCompositeUrl === bustUrl));
  const sceneLoopUrl = currentLoc?.idleLoopUrl || '';
  const hasPerLocationLoops = game.locations.some((l) => Boolean(l.idleLoopUrl));
  const splatUrl = currentLoc?.splatUrl || '';
  const showSplat = Boolean(splatUrl && splatEnabled && !splatFailed);

  useEffect(() => {
    setSplatFailed(false);
    splatOrbitRef.current = { yaw: 0, pitch: 0 };
  }, [splatUrl, splatEnabled]);

  const toggleSplat = useCallback(() => {
    setSplatEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SPLAT_PREF_KEY, next ? '1' : '0');
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);
  const matchesLoopLocation = hasPerLocationLoops
    ? // Per-location loops exist: the game-level loop only belongs to the opening location.
      (!game.pixverseLocationId || game.pixverseLocationId === currentLoc?.id) && isOpeningLoc
    : !game.pixverseLocationId || !currentLoc?.id || game.pixverseLocationId === currentLoc.id;
  const fullFrameLoop =
    !sceneLoopUrl &&
    game.pixverseVideoUrl &&
    (game.pixverseVideoKind === 'full' || game.sourceKind !== 'showcase') &&
    matchesLoopLocation
      ? game.pixverseVideoUrl
      : '';
  const bustLoopUrl =
    !sceneLoopUrl && game.pixverseVideoUrl && !fullFrameLoop && matchesLoopLocation ? game.pixverseVideoUrl : '';
  const stageCompositeStill =
    !fullFrameLoop && game.stageCompositeUrl && matchesLoopLocation ? game.stageCompositeUrl : '';
  const sbsUrl =
    !game.pixverseVideoUrl && activeCast?.idleLoopUrl ? activeCast.idleLoopUrl : '';
  const idlePill =
    idleLoopState && idleLoopState.gameId === game.id && game.sourceKind !== 'showcase'
      ? idleLoopState
      : null;

  // Latest on-stage narrator/character beat (never show a raw player bubble on stage)
  const latestBeat: LogEntry | null = useMemo(() => {
    for (let i = game.log.length - 1; i >= 0; i--) {
      if (game.log[i].role !== 'player') return game.log[i];
    }
    return game.log[game.log.length - 1] || null;
  }, [game.log]);

  const stageSpeaker = useMemo(() => {
    if (latestBeat?.speaker && latestBeat.speaker !== '旁白') {
      return latestBeat.speaker;
    }
    if (!latestBeat && game.currentSpeaker && game.currentSpeaker !== '旁白') {
      return game.currentSpeaker;
    }
    return '';
  }, [latestBeat, game.currentSpeaker]);

  const comicPanels = useMemo(() => {
    if (game.comicIntro && game.comicIntro.length > 0) {
      return game.comicIntro.map((p, idx) => ({
        ...p,
        image: p.image || bustUrl || bgUrl || '',
        framing: p.framing || (['wide', 'mid', 'close'] as const)[idx] || 'mid',
      }));
    }
    if (game.sourceKind !== 'showcase' && game.log[0]?.paragraphs?.length) {
      return buildThreeActsFromOpening(
        sanitizeCardText(game.log[0].paragraphs.join('\n\n'), game.characterName),
        game.title,
        game.characterName,
        bustUrl || bgUrl
      );
    }
    return [];
  }, [game.comicIntro, game.sourceKind, game.log, game.title, game.characterName, bustUrl, bgUrl]);

  useEffect(() => {
    setComicIdx(0);
    if (game.turn > 0 || comicPanels.length === 0) {
      setShowComic(false);
      return;
    }
    try {
      setShowComic(localStorage.getItem(`c2g:comic-seen:${game.id}`) !== '1');
    } catch {
      setShowComic(true);
    }
  }, [game.id, game.turn, comicPanels.length]);

  const dismissComic = () => {
    setShowComic(false);
    try {
      localStorage.setItem(`c2g:comic-seen:${game.id}`, '1');
    } catch {
      // ignore
    }
    if (speechRef.current) speechRef.current.scrollTop = 0;
  };

  const stageText = useMemo(() => {
    const rawText =
      latestBeat && latestBeat.paragraphs.length > 0
        ? latestBeat.paragraphs.join('\n\n')
        : game.currentSpeech || game.currentNarration || '';
    return sanitizeCardText(rawText, stageSpeaker || game.characterName);
  }, [latestBeat, game.currentSpeech, game.currentNarration, stageSpeaker, game.characterName]);

  // Reset speech scroll to top when a new beat arrives
  useEffect(() => {
    if (speechRef.current) {
      speechRef.current.scrollTop = 0;
    }
  }, [latestBeat?.id, game.turn]);

  // Scroll log drawer to bottom when opened
  useEffect(() => {
    if (overlay === 'log' && logBodyRef.current) {
      logBodyRef.current.scrollTop = logBodyRef.current.scrollHeight;
    }
    if (overlay === 'reply') {
      window.setTimeout(() => replyInputRef.current?.focus(), 40);
    }
  }, [overlay, game.log.length]);

  // Transient stat delta toast (replaces mid-screen floating stat bar)
  useEffect(() => {
    if (!deltaToasts || deltaToasts.length === 0) return;
    setVisibleDeltas(deltaToasts);
    const timer = window.setTimeout(() => setVisibleDeltas([]), 3200);
    return () => window.clearTimeout(timer);
  }, [deltaToasts]);

  // Layer-by-layer Escape key handling
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (overlay === 'menu' && menuSub !== 'home') {
        e.preventDefault();
        setMenuSub('home');
        return;
      }
      if (overlay !== null) {
        e.preventDefault();
        setOverlay(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [overlay, menuSub]);

  // Reset SBS ready & autoplay flags on character/location change
  useEffect(() => {
    setSbsReady(false);
    setAutoplayBlocked(false);
  }, [sbsUrl, activeCast?.id, sceneLoopUrl]);

  // Attempt scene loop autoplay and detect autoplay block
  useEffect(() => {
    const v = bgVideoRef.current;
    if (!sceneLoopUrl || !v) return;
    const p = v.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => setAutoplayBlocked(true));
    }
  }, [sceneLoopUrl]);

  // Frame character bust & render SBS packed-alpha idle loop on 100dvh stage
  useEffect(() => {
    const stage = sceneRef.current;
    if (!stage) return;
    let bounds: BustBounds | null = null;
    let measuredSbs = false;
    const apply = () => {
      frameBustElements(stage, [bustRef.current, sbsCanvasRef.current], bounds);
    };
    const measureStill = () => {
      const img = bustRef.current;
      if (!img || measuredSbs) return;
      const next = measureStillBust(img);
      if (next) {
        bounds = next;
        apply();
      }
    };
    const img = bustRef.current;
    if (img) {
      if (img.complete) measureStill();
      else img.addEventListener('load', measureStill);
    }

    let raf = 0;
    let renderer: ReturnType<typeof createPackedAlpha> = null;
    const video = sbsVideoRef.current;
    const canvas = sbsCanvasRef.current;
    if (sbsUrl && video && canvas) {
      renderer = createPackedAlpha(canvas);
      const p = video.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => setAutoplayBlocked(true));
      }
      const tick = () => {
        if (renderer && video.readyState >= 2 && renderer.draw(video)) {
          if (!measuredSbs) {
            const next = measureSbsBust(video);
            if (next) bounds = next;
            measuredSbs = true;
            setSbsReady(true);
            setAutoplayBlocked(false);
            apply();
          }
        }
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }

    const ro = new ResizeObserver(() => apply());
    ro.observe(stage);
    apply();
    return () => {
      if (raf) cancelAnimationFrame(raf);
      if (img) img.removeEventListener('load', measureStill);
      ro.disconnect();
      renderer?.dispose();
    };
  }, [sbsUrl, bustUrl, game.id, activeCast?.id]);

  // Mount SDW-1828 drag-to-pan parallax
  useEffect(() => {
    const stage = sceneRef.current;
    const handle = panHandleRef.current;
    if (!stage || !handle) return;
    const pan = mountStagePan({
      stage,
      handle,
      roomKey: `${game.id}:${currentLoc?.id || 'default'}`,
      getBackgrounds: () => [bgImgRef.current, bgVideoRef.current],
      getActors: () => [bustRef.current, sbsCanvasRef.current, pixverseVideoRef.current],
      allowOrbit: showSplat,
      onOrbit: showSplat
        ? (yaw, pitch) => {
            splatOrbitRef.current.yaw = yaw;
            splatOrbitRef.current.pitch = pitch;
          }
        : undefined,
    });
    return () => pan.dispose();
  }, [game.id, currentLoc?.id, bgUrl, sceneLoopUrl, sbsUrl, bustUrl, game.pixverseVideoUrl, showSplat]);

  const themeVars = buildThemeStyle(game.hudTheme);

  const handleBackClick = () => {
    if (overlay === 'menu' && menuSub !== 'home') {
      setMenuSub('home');
      return;
    }
    if (overlay !== null) {
      setOverlay(null);
      return;
    }
    onBack();
  };

  const handleResumeAutoplay = () => {
    setAutoplayBlocked(false);
    bgVideoRef.current?.play().catch(() => {});
    sbsVideoRef.current?.play().catch(() => {});
    pixverseVideoRef.current?.play().catch(() => {});
  };

  const handleChoose = async (label: string) => {
    if (busy) return;
    setOverlay(null);
    await onAction(label);
  };

  const handleSubmitReply = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const val = inputText.trim();
    if (!val || busy) return;
    setInputText('');
    setOverlay(null);
    await onAction(val);
  };

  const handleReplyKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      // IME-safe: never send while composing Chinese/Japanese/Korean input
      if (isComposing || e.nativeEvent.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      void handleSubmitReply();
    }
  };

  const openMenu = () => {
    setMenuSub('home');
    setOverlay(overlay === 'menu' ? null : 'menu');
  };

  return (
    <div className="play-outer" style={themeVars as React.CSSProperties}>
      <div className={`play-scene${!bgUrl ? ' is-text-stage' : ''}`} ref={sceneRef}>
        {/* Layer 1: Full-screen 100dvh scene backdrop + scene loop video */}
        {bgUrl && (
          <img
            key={`${currentLoc?.id || ''}-${bgUrl}`}
            ref={bgImgRef}
            className="play-bg-media"
            src={bgUrl}
            alt={currentLoc?.name || game.title}
          />
        )}
        {sceneLoopUrl && (
          <video
            key={`${currentLoc?.id || ''}-${sceneLoopUrl}`}
            ref={bgVideoRef}
            className="play-bg-media play-bg-video"
            src={sceneLoopUrl}
            poster={bgUrl || undefined}
            autoPlay
            loop
            muted
            playsInline
            preload="auto"
          />
        )}

        {showSplat && (
          <Suspense fallback={null}>
            <SplatStage
              key={splatUrl}
              url={splatUrl}
              orbitRef={splatOrbitRef}
              onError={() => setSplatFailed(true)}
            />
          </Suspense>
        )}

        {stageCompositeStill && (
          <img
            className="play-bg-media play-pixverse-full"
            src={stageCompositeStill}
            alt={activeCast?.name || game.characterName}
          />
        )}

        {/* Full-frame PixVerse idle loop generated from an uploaded character card */}
        {fullFrameLoop && (
          <video
            key={fullFrameLoop}
            ref={pixverseVideoRef}
            className="play-bg-media play-pixverse-full"
            src={fullFrameLoop}
            poster={game.stageCompositeUrl || bustUrl || undefined}
            autoPlay
            loop
            muted
            playsInline
            preload="auto"
            onCanPlay={(e) => {
              const p = e.currentTarget.play();
              if (p && typeof p.catch === 'function') p.catch(() => setAutoplayBlocked(true));
            }}
          />
        )}

        {idlePill && idlePill.phase !== 'ready' && idlePill.phase !== 'idle' && (
          <div className={`play-idle-pill ${idlePill.phase}`} role="status" aria-live="polite">
            {idlePill.phase === 'art'
              ? '正在按原作设定绘制主视觉…'
              : idlePill.phase === 'backdrop'
                ? '正在绘制开场场景背景…'
                : idlePill.phase === 'composite'
                  ? '正在将主角融入开场场景…'
                  : idlePill.phase === 'generating'
                    ? 'PixVerse 固定机位动态循环生成中…'
                    : idlePill.message || 'PixVerse 动态循环暂未生成，保留静态立绘'}
          </div>
        )}

        {/* Layer 2: Character transparent bust / SBS packed-alpha video */}
        <div className="play-actor" id="play-actor">
          {bustLoopUrl ? (
            <video
              ref={pixverseVideoRef}
              className="play-bust"
              src={game.pixverseVideoUrl}
              autoPlay
              loop
              muted
              playsInline
            />
          ) : (
            <>
              {bustUrl && !fullFrameLoop && !stageCompositeStill && !bustIsSceneArt && (
                <img
                  ref={bustRef}
                  className="play-bust bust-transparent"
                  src={bustUrl}
                  alt={activeCast?.name || game.characterName}
                  style={sbsReady ? { visibility: 'hidden' } : undefined}
                />
              )}
              {sbsUrl && (
                <>
                  <video
                    key={sbsUrl}
                    ref={sbsVideoRef}
                    className="play-sbs-src"
                    src={sbsUrl}
                    autoPlay
                    loop
                    muted
                    playsInline
                    preload="auto"
                  />
                  <canvas
                    ref={sbsCanvasRef}
                    className="play-bust bust-transparent play-sbs-canvas"
                    style={sbsReady ? undefined : { visibility: 'hidden' }}
                  />
                </>
              )}
            </>
          )}
        </div>

        {/* SDW-1828 Drag-to-Pan interactive layer (sits behind header & reading window) */}
        <button
          ref={panHandleRef}
          type="button"
          className="play-pan-handle"
          aria-label="横拖角色或按左右键看景"
        />

        {/* Layer 3: Canonical Card2Game Mobile Stage UI reading gradient */}
        <div className="play-scrim" aria-hidden="true" />

        {/* Layer 4a: Minimal 3-item Top Bar (Back · Short Location + Star · Menu) */}
        <header className="play-topbar">
          <button
            type="button"
            className="play-round-btn"
            onClick={handleBackClick}
            aria-label="返回"
          >
            <ChevronLeft size={21} />
          </button>

          <div className="play-topbar-center">
            <span className="play-location-name">
              {currentLoc?.name || game.title}
            </span>
            <svg
              className="play-star"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                d="M12 1L14.6 9.4L23 12L14.6 14.6L12 23L9.4 14.6L1 12L9.4 9.4Z"
                fill="#ED8B2C"
              />
            </svg>
            {game.timeLabel && game.timeLabel !== '第 0 回合' && (
              <span className="play-time-pill">{game.timeLabel}</span>
            )}
          </div>

          <button
            type="button"
            className="play-round-btn"
            onClick={openMenu}
            aria-label="菜单"
          >
            <Menu size={20} />
          </button>
        </header>

        {/* Only show Play button if browser actually blocked video autoplay */}
        {autoplayBlocked && (sceneLoopUrl || sbsUrl || game.pixverseVideoUrl) && (
          <button
            type="button"
            className="play-autoplay-btn"
            onClick={handleResumeAutoplay}
          >
            <Play size={14} />
            <span>Play</span>
          </button>
        )}

        {/* Lightweight transient stat delta toast (fades out after ~3.2s) */}
        {visibleDeltas.length > 0 && (
          <div className="play-delta-toasts" role="status" aria-live="polite">
            {visibleDeltas.map((d) => (
              <span
                key={d.id}
                className={`play-delta-pill ${d.delta < 0 ? 'down' : 'up'}`}
              >
                {d.label} {d.delta > 0 ? `+${d.delta}` : d.delta}
              </span>
            ))}
          </div>
        )}

        {/* Layer 4b: Borderless Editorial Serif Dialogue Window + 3-Button Bottom Bar */}
        <article className="play-article">
          <div className="play-byline">
            {stageSpeaker ? <strong>{stageSpeaker}</strong> : <span />}
          </div>

          <div className="play-speech" id="play-speech" ref={speechRef}>
            {stageText}
            {busy && <div className="play-thinking">思考中…</div>}
          </div>

          <div className="play-tools">
            <button
              type="button"
              className="play-round-btn play-log-btn"
              onClick={() => setOverlay(overlay === 'log' ? null : 'log')}
              aria-label="对话记录"
            >
              记录
            </button>
            <button
              type="button"
              className="play-ghost-btn"
              disabled={busy}
              onClick={() => setOverlay(overlay === 'actions' ? null : 'actions')}
            >
              行动
            </button>
            <button
              type="button"
              className="play-ivory-btn"
              disabled={busy}
              onClick={() => setOverlay(overlay === 'reply' ? null : 'reply')}
            >
              回复
            </button>
          </div>
        </article>

        {/* Overlay: Actions Bottom Sheet */}
        {overlay === 'actions' && (
          <div className="play-backdrop" onClick={() => setOverlay(null)}>
            <div
              className="play-sheet"
              role="dialog"
              aria-label="选择行动"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="play-sheet-header">
                <h2>行动</h2>
                <button
                  type="button"
                  className="play-sheet-close"
                  onClick={() => setOverlay(null)}
                  aria-label="关闭"
                >
                  <X size={20} />
                </button>
              </div>
              <div className="play-sheet-body">
                {game.choices.length === 0 ? (
                  <p className="play-empty-note">当前没有预设行动，可点击「回复」自由输入。</p>
                ) : (
                  game.choices.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className="play-row"
                      disabled={busy}
                      onClick={() => void handleChoose(c.label)}
                    >
                      <span className="play-row-text">
                        <span>{c.label}</span>
                        {c.hint && <small className="play-choice-hint">{c.hint}</small>}
                        {c.hint && <small>{c.hint}</small>}
                      </span>
                      <ChevronRight size={18} className="play-row-arrow" />
                    </button>
                  ))
                )}
                {game.styleGuide?.allowCustomChoice !== false && (
                  <button
                    type="button"
                    className="play-row play-row-custom"
                    disabled={busy}
                    onClick={() => setOverlay('reply')}
                  >
                    <span className="play-row-text">
                      <span>自定义行动 / 自由回复…</span>
                      <small>按你自己的想法决定下一步</small>
                    </span>
                    <ChevronRight size={18} className="play-row-arrow" />
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Overlay: Reply Bottom Sheet (IME-safe) */}
        {overlay === 'reply' && (
          <div className="play-backdrop" onClick={() => setOverlay(null)}>
            <div
              className="play-sheet"
              role="dialog"
              aria-label="自由回复"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="play-sheet-header">
                <h2>回复 {activeCast?.name || game.characterName}</h2>
                <button
                  type="button"
                  className="play-sheet-close"
                  onClick={() => setOverlay(null)}
                  aria-label="关闭"
                >
                  <X size={20} />
                </button>
              </div>
              <form className="play-sheet-body" onSubmit={(e) => void handleSubmitReply(e)}>
                <textarea
                  ref={replyInputRef}
                  className="play-reply-textarea"
                  rows={3}
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  onCompositionStart={() => setIsComposing(true)}
                  onCompositionEnd={() => setIsComposing(false)}
                  onKeyDown={handleReplyKeyDown}
                  placeholder="写下你要说的话或行动…"
                  disabled={busy}
                />
                <p className="play-reply-hint">按 Enter 发送，Shift + Enter 换行</p>
                <button
                  type="submit"
                  className="play-primary-btn"
                  disabled={busy || !inputText.trim()}
                >
                  {busy ? '正在回应…' : '发送'}
                </button>
              </form>
            </div>
          </div>
        )}

        {/* Overlay: Conversation History Drawer (记录) */}
        {overlay === 'log' && (
          <div className="play-backdrop" onClick={() => setOverlay(null)}>
            <div
              className="play-drawer"
              role="dialog"
              aria-label="对话记录"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="play-sheet-header">
                <h2>记录 · 第 {game.turn} 回合</h2>
                <button
                  type="button"
                  className="play-sheet-close"
                  onClick={() => setOverlay(null)}
                  aria-label="关闭"
                >
                  <X size={20} />
                </button>
              </div>
              <div className="play-sheet-body play-log-body" ref={logBodyRef}>
                {game.log.map((entry) => (
                  <div
                    key={entry.id}
                    className={`play-log-entry ${entry.role === 'player' ? 'is-player' : ''}`}
                  >
                    <div className="play-log-meta">
                      <strong>
                        {entry.role === 'player'
                          ? '你'
                          : entry.speaker || '旁白'}
                      </strong>
                      {entry.locationName && <small>{entry.locationName}</small>}
                    </div>
                    {entry.paragraphs.map((p, idx) => (
                      <p key={idx}>{p}</p>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Overlay: Menu Drawer (地点 / 状态 / 人物 / 存档 / API / Studio / 导出 / 主题) */}
        {overlay === 'menu' && (
          <div className="play-backdrop" onClick={() => setOverlay(null)}>
            <div
              className="play-sheet play-menu-sheet"
              role="dialog"
              aria-label="菜单"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="play-sheet-header">
                <div className="play-sheet-title-wrap">
                  {menuSub !== 'home' && (
                    <button
                      type="button"
                      className="play-sheet-close"
                      onClick={() => setMenuSub('home')}
                      aria-label="返回菜单"
                    >
                      <ChevronLeft size={20} />
                    </button>
                  )}
                  <h2>
                    {menuSub === 'home'
                      ? game.title
                      : menuSub === 'places'
                        ? '切换地点'
                        : menuSub === 'status'
                          ? '状态与背包'
                          : '出场人物'}
                  </h2>
                </div>
                <button
                  type="button"
                  className="play-sheet-close"
                  onClick={() => setOverlay(null)}
                  aria-label="关闭"
                >
                  <X size={20} />
                </button>
              </div>

              <div className="play-sheet-body">
                {menuSub === 'home' && (
                  <>
                    {splatUrl && (
                      <button
                        type="button"
                        className="play-row"
                        onClick={toggleSplat}
                      >
                        <span className="play-row-icon">
                          <Box size={18} />
                        </span>
                        <span className="play-row-text">
                          <span>3DGS 空间场景：{splatEnabled && !splatFailed ? '开' : '关'}</span>
                          <small>
                            {splatFailed
                              ? '当前设备不支持 WebGL2 或资源加载失败，已自动回退 2D'
                              : splatEnabled
                                ? '拖动画面可环顾 3D 空间，低配设备可切回 2D'
                                : '已切回 2D 静图/循环模式，点击重新开启 3DGS'}
                          </small>
                        </span>
                        <ChevronRight size={18} className="play-row-arrow" />
                      </button>
                    )}

                    <button
                      type="button"
                      className="play-row"
                      onClick={() => setMenuSub('places')}
                    >
                      <span className="play-row-icon">
                        <Compass size={18} />
                      </span>
                      <span className="play-row-text">
                        <span>切换地点</span>
                        <small>当前：{currentLoc?.name || '默认场景'}</small>
                      </span>
                      <ChevronRight size={18} className="play-row-arrow" />
                    </button>

                    <button
                      type="button"
                      className="play-row"
                      onClick={() => setMenuSub('status')}
                    >
                      <span className="play-row-icon">
                        <HeartPulse size={18} />
                      </span>
                      <span className="play-row-text">
                        <span>状态与背包</span>
                        <small>
                          第 {game.turn} 回合
                          {game.stats.length > 0
                            ? ` · ${game.stats
                                .slice(0, 3)
                                .map((s) => `${s.label} ${s.value}${s.unit || ''}`)
                                .join(' / ')}`
                            : ''}
                        </small>
                      </span>
                      <ChevronRight size={18} className="play-row-arrow" />
                    </button>

                    <button
                      type="button"
                      className="play-row"
                      onClick={() => setMenuSub('cast')}
                    >
                      <span className="play-row-icon">
                        <Users size={18} />
                      </span>
                      <span className="play-row-text">
                        <span>出场人物</span>
                        <small>当前：{activeCast?.name || game.characterName}</small>
                      </span>
                      <ChevronRight size={18} className="play-row-arrow" />
                    </button>

                    <button
                      type="button"
                      className="play-row"
                      onClick={() => {
                        setOverlay(null);
                        onOpenSaves();
                      }}
                    >
                      <span className="play-row-icon">
                        <Save size={18} />
                      </span>
                      <span className="play-row-text">
                        <span>本地存档 / 读档</span>
                        <small>保存当前进度或恢复历史存档</small>
                      </span>
                      <ChevronRight size={18} className="play-row-arrow" />
                    </button>

                    {onExportLightSave && (
                      <button
                        type="button"
                        className="play-row"
                        onClick={() => {
                          setOverlay(null);
                          onExportLightSave();
                        }}
                      >
                        <span className="play-row-icon">
                          <Download size={18} />
                        </span>
                        <span className="play-row-text">
                          <span>导出轻存档</span>
                          <small>下载 .c2g.json，可在「我的作品」导入恢复</small>
                        </span>
                        <ChevronRight size={18} className="play-row-arrow" />
                      </button>
                    )}

                    {onResetProgress && (
                      <button
                        type="button"
                        className="play-row"
                        onClick={() => {
                          setOverlay(null);
                          onResetProgress();
                        }}
                      >
                        <span className="play-row-icon">
                          <RotateCcw size={18} />
                        </span>
                        <span className="play-row-text">
                          <span>重置进度</span>
                          <small>回到这部作品的开头</small>
                        </span>
                        <ChevronRight size={18} className="play-row-arrow" />
                      </button>
                    )}

                    <button
                      type="button"
                      className="play-row"
                      onClick={() => {
                        setOverlay(null);
                        onOpenApi();
                      }}
                    >
                      <span className="play-row-icon">
                        <Settings size={18} />
                      </span>
                      <span className="play-row-text">
                        <span>API 设置</span>
                        <small>作者请客 / 填自己的 Key / 离线模式</small>
                      </span>
                      <ChevronRight size={18} className="play-row-arrow" />
                    </button>

                    <button
                      type="button"
                      className="play-row"
                      onClick={() => {
                        setOverlay(null);
                        onOpenStudio();
                      }}
                    >
                      <span className="play-row-icon">
                        <Sliders size={18} />
                      </span>
                      <span className="play-row-text">
                        <span>编辑蓝图（Studio）</span>
                        <small>调整世界观、角色设定、地点与数值</small>
                      </span>
                      <ChevronRight size={18} className="play-row-arrow" />
                    </button>

                    <button
                      type="button"
                      className="play-row"
                      onClick={() => {
                        setOverlay(null);
                        onOpenEditor();
                      }}
                    >
                      <span className="play-row-icon">
                        <Sliders size={18} />
                      </span>
                      <span className="play-row-text">
                        <span>快速编辑器</span>
                        <small>快速微调角色与提示词</small>
                      </span>
                      <ChevronRight size={18} className="play-row-arrow" />
                    </button>

                    <button
                      type="button"
                      className="play-row"
                      onClick={() => {
                        setOverlay(null);
                        onOpenShare();
                      }}
                    >
                      <span className="play-row-icon">
                        <Share2 size={18} />
                      </span>
                      <span className="play-row-text">
                        <span>导出单文件 HTML / 分享链接</span>
                        <small>生成短链或离线独立 HTML</small>
                      </span>
                      <ChevronRight size={18} className="play-row-arrow" />
                    </button>

                    {comicPanels.length > 0 && (
                      <button
                        type="button"
                        className="play-row"
                        onClick={() => {
                          setOverlay(null);
                          setComicIdx(0);
                          setShowComic(true);
                        }}
                      >
                        <span className="play-row-icon">
                          <BookOpen size={18} />
                        </span>
                        <span className="play-row-text">
                          <span>重看三幕式开场漫画</span>
                          <small>回顾开局前期交代的三幕剧情</small>
                        </span>
                        <ChevronRight size={18} className="play-row-arrow" />
                      </button>
                    )}

                    <button
                      type="button"
                      className="play-row"
                      disabled={pixverseBusy}
                      onClick={() => {
                        setOverlay(null);
                        void onTriggerPixverse();
                      }}
                    >
                      <span className="play-row-icon">
                        <Film size={18} />
                      </span>
                      <span className="play-row-text">
                        <span>
                          {pixverseBusy
                            ? 'PixVerse 动态循环生成中…'
                            : game.pixverseVideoUrl
                              ? '重绘动态循环'
                              : '生成 PixVerse 动态循环'}
                        </span>
                        <small>用 PixVerse 让当前立绘动起来，生成后自动循环播放</small>
                      </span>
                      <ChevronRight size={18} className="play-row-arrow" />
                    </button>

                    <div className="play-theme-block">
                      <div className="play-theme-label">舞台主题</div>
                      <div className="play-theme-chips">
                        {FEATURED_THEMES.map((tid) => (
                          <button
                            key={tid}
                            type="button"
                            className={`play-theme-chip ${game.hudTheme === tid ? 'active' : ''}`}
                            onClick={() => onChangeTheme(tid)}
                          >
                            {HUD_THEMES[tid].name}
                          </button>
                        ))}
                      </div>
                    </div>
                  </>
                )}

                {menuSub === 'places' &&
                  game.locations.map((loc) => (
                    <button
                      key={loc.id}
                      type="button"
                      className={`play-row ${loc.id === game.currentLocationId ? 'current' : ''}`}
                      onClick={() => {
                        onSwitchLocation(loc.id);
                        setOverlay(null);
                      }}
                    >
                      {(loc.stageCompositeUrl || loc.backdropUrl || game.portraitUrl) && (
                        <img
                          className="play-thumb"
                          src={loc.stageCompositeUrl || loc.backdropUrl || game.portraitUrl}
                          alt={loc.name}
                        />
                      )}
                      <span className="play-row-text">
                        <span>{loc.name}</span>
                        {loc.description && <small>{loc.description.slice(0, 72)}</small>}
                      </span>
                    </button>
                  ))}

                {menuSub === 'status' && (
                  <div className="play-status-panel">
                    {game.objective && (
                      <div className="play-objective-box">
                        <small>当前目标</small>
                        <p>{game.objective}</p>
                      </div>
                    )}

                    <div className="play-status-meta">
                      <span>回合：{game.turn}</span>
                      {game.timeLabel && <span>时间：{game.timeLabel}</span>}
                      {game.statusTags.map((t) => (
                        <span key={t.key}>
                          {t.key}：{t.value}
                        </span>
                      ))}
                    </div>

                    {game.stats.map((s) => {
                      const pct = Math.max(
                        0,
                        Math.min(100, ((s.value - s.min) / Math.max(1, s.max - s.min)) * 100)
                      );
                      return (
                        <div className="play-meter" key={s.id}>
                          <div className="play-meter-top">
                            <span>{s.label}</span>
                            <strong>
                              {s.value}
                              {s.unit || ''}
                            </strong>
                          </div>
                          <div className="play-meter-bar">
                            <div className="play-meter-fill" style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      );
                    })}

                    {game.persistentState?.currencies && Object.keys(game.persistentState.currencies).length > 0 && (
                      <div className="play-inv-section">
                        <div className="play-theme-label">账簿与资金</div>
                        <div className="play-state-pills">
                          {Object.entries(game.persistentState.currencies).map(([k, v]) => (
                            <span key={k} className="play-state-pill">
                              {k}：{v}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {game.persistentState?.hiddenStats && Object.keys(game.persistentState.hiddenStats).length > 0 && (
                      <div className="play-inv-section">
                        <div className="play-theme-label">隐藏指标</div>
                        <div className="play-state-pills">
                          {Object.entries(game.persistentState.hiddenStats).map(([k, v]) => (
                            <span key={k} className="play-state-pill">
                              {k}：{v}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {game.persistentState?.flags && Object.keys(game.persistentState.flags).length > 0 && (
                      <div className="play-inv-section">
                        <div className="play-theme-label">身份与阶段</div>
                        <div className="play-state-pills">
                          {Object.entries(game.persistentState.flags).map(([k, v]) => (
                            <span key={k} className="play-state-pill">
                              {k}：{v}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {game.persistentState?.npcs && Object.keys(game.persistentState.npcs).length > 0 && (
                      <div className="play-inv-section">
                        <div className="play-theme-label">人物关系</div>
                        {Object.entries(game.persistentState.npcs).map(([k, v]) => (
                          <div className="play-inv-item" key={k}>
                            <div className="play-meter-top">
                              <strong>{k}</strong>
                              <span>{v}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {game.persistentState?.todos && game.persistentState.todos.length > 0 && (
                      <div className="play-inv-section">
                        <div className="play-theme-label">未结待办与悬念</div>
                        {game.persistentState.todos.map((t, idx) => (
                          <div className="play-inv-item" key={idx}>
                            <small>• {t}</small>
                          </div>
                        ))}
                      </div>
                    )}

                    {!game.styleGuide?.disableInventory && game.inventory.length > 0 && (
                      <div className="play-inv-section">
                        <div className="play-theme-label">随身物品</div>
                        {game.inventory.map((it) => (
                          <div className="play-inv-item" key={it.id}>
                            <div className="play-meter-top">
                              <strong>{it.name}</strong>
                              <span>×{it.qty}</span>
                            </div>
                            {it.description && <small>{it.description}</small>}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {menuSub === 'cast' &&
                  game.cast.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className={`play-row ${c.id === game.activeCastId ? 'current' : ''}`}
                      onClick={() => {
                        onSelectCast(c.id);
                        setOverlay(null);
                      }}
                    >
                      {c.bustUrl && (
                        <img
                          className="play-thumb play-thumb-cast"
                          src={c.bustUrl}
                          alt={c.name}
                        />
                      )}
                      <span className="play-row-text">
                        <span>{c.name}</span>
                        <small>{c.role}</small>
                      </span>
                    </button>
                  ))}
              </div>
            </div>
          </div>
        )}
      </div>
    
        {/* 3-Act Opening Intro Comic (ported from hub-v0.9.1) */}
        {showComic && comicPanels.length > 0 && (() => {
          const panel = comicPanels[comicIdx] || comicPanels[0];
          const isLast = comicIdx >= comicPanels.length - 1;
          return (
            <div className="play-comic-overlay" role="dialog" aria-modal="true" aria-label="三幕式开场漫画">
              <div className="play-comic-card">
                <div className="play-comic-media">
                  {(() => {
                    const comicImgSrc = panel.image || bustUrl || game.portraitUrl || game.coverUrl || bgUrl;
                    if (comicImgSrc) {
                      return (
                        <img
                          key={comicImgSrc}
                          className={`play-comic-img ${panel.imageGenerated ? 'is-scene' : `framing-${panel.framing || 'mid'}`}`}
                          src={comicImgSrc}
                          alt={panel.title}
                          onError={(e) => {
                            const fallback = bustUrl || game.portraitUrl || game.coverUrl || bgUrl;
                            if (fallback && e.currentTarget.src !== fallback) {
                              e.currentTarget.src = fallback;
                            }
                          }}
                        />
                      );
                    }
                    return (
                      <div className={`play-comic-poster framing-${panel.framing || 'mid'}`} aria-hidden="true">
                        <div className="play-comic-poster-frame">
                          <span className="play-comic-poster-num">0{comicIdx + 1}</span>
                          <div className="play-comic-poster-kicker">
                            {currentLoc?.name || game.sourceLabel || '互动剧场'}
                          </div>
                          <div className="play-comic-poster-title">{game.title}</div>
                          <div className="play-comic-poster-rule" />
                          <div className="play-comic-poster-sub">{panel.title}</div>
                        </div>
                      </div>
                    );
                  })()}
                  <span className="play-comic-act-pill">
                    ACT {comicIdx + 1} / {comicPanels.length}
                  </span>
                  {!panel.imageGenerated && comicGenState?.pendingActs?.includes(comicIdx) && (
                    <span className="play-comic-gen-badge" aria-live="polite">
                      <span className="play-comic-gen-dot" />
                      正在绘制分幕场景…
                    </span>
                  )}
                  <div className="play-comic-dots">
                    {comicPanels.map((_, idx) => (
                      <span
                        key={idx}
                        className={`play-comic-dot ${idx <= comicIdx ? 'on' : ''}`}
                      />
                    ))}
                  </div>
                </div>
                <div className="play-comic-copy">
                  <h3>{panel.title}</h3>
                  <p>{panel.caption}</p>
                  <div className="play-comic-actions">
                    <button
                      type="button"
                      className="play-comic-next"
                      onClick={() => {
                        if (isLast) dismissComic();
                        else setComicIdx((i) => i + 1);
                      }}
                    >
                      {isLast ? '进入故事' : '下一幕'}
                    </button>
                    <button
                      type="button"
                      className="play-comic-skip"
                      onClick={dismissComic}
                    >
                      跳过
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Structured Multi-Ending Recap Card */}
        {game.activeEnding && endingDismissedTurn !== game.activeEnding.reachedAtTurn && (
          <div className="play-ending-overlay" role="dialog" aria-modal="true" aria-label="结局结算">
            <div className="play-ending-card">
              <div className="play-ending-kicker">
                ENDING · {game.activeEnding.timeLabel || game.timeLabel} · 第 {game.activeEnding.reachedAtTurn} 回合
              </div>
              <h2 className="play-ending-title">{game.activeEnding.title}</h2>
              {game.activeEnding.rank && (
                <div className="play-ending-rank">评定：{game.activeEnding.rank}</div>
              )}
              <p className="play-ending-epilogue">{game.activeEnding.epilogue}</p>
              <div className="play-ending-stats">
                {game.stats.map((s) => (
                  <span key={s.id} className="play-state-pill">
                    {s.label} {s.value}{s.unit || ''}
                  </span>
                ))}
              </div>
              <div className="play-ending-actions">
                {onResetProgress && (
                  <button
                    type="button"
                    className="play-comic-next"
                    onClick={() => {
                      setEndingDismissedTurn(null);
                      onResetProgress();
                    }}
                  >
                    重新开局
                  </button>
                )}
                <button
                  type="button"
                  className="play-comic-skip"
                  onClick={() => setEndingDismissedTurn(game.activeEnding?.reachedAtTurn ?? game.turn)}
                >
                  继续自由探索
                </button>
              </div>
            </div>
          </div>
        )}
</div>
  );
};
