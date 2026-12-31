import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiSettingsModal } from './components/ApiSettingsModal';
import { CreatorView } from './components/CreatorView';
import { EditorDrawer } from './components/EditorDrawer';
import { LibraryView } from './components/LibraryView';
import { ExternalPlayStage } from './components/ExternalPlayStage';
import { loadExternalDemos, type ExternalDemo } from './lib/externalDemos';
import { MyWorksView } from './components/MyWorksView';
import { QuotaExhaustedModal } from './components/QuotaExhaustedModal';
import { SiteNav, type SiteTab } from './components/SiteNav';
import { UsageLedgerModal } from './components/UsageLedgerModal';
import { PlayView } from './components/PlayView';
import { SaveManagerModal } from './components/SaveManagerModal';
import { ShareModal } from './components/ShareModal';
import { StudioInspectorView } from './components/StudioInspectorView';
import { fetchGameFromCloud, updateGameInCloud } from './lib/cloudSync';
import { runGameTurn } from './lib/engine';
import {
  applyComicPanelImageToGame,
  applyKeyArtToGame,
  applySceneBackdropToGame,
  canUsePixverse,
  fuseCharacterIntoScene,
  generateComicActImages,
  generateKeyArtFromVisualPrompt,
  generateSceneBackdrop,
  isComicSceneCandidate,
  isIdleLoopCandidate,
  isKeyArtCandidate,
  isSceneBackdropCandidate,
  PixverseQuotaError,
  runIdleLoopJob,
  type ComicGenState,
  type IdleLoopState,
} from './lib/pixverseIdle';
import { buildStandaloneHtml } from './lib/htmlExporter';
import { loadShowcaseGames } from './lib/showcaseLoader';
import { migrateHogwartsAssets } from './lib/hogwartsMigration';
import {
  buildSaveFile,
  deletePlaySave,
  deleteWork,
  getPlaySave,
  getWork,
  listPlaySaves,
  listWorks,
  migrateLegacyLocalStorage,
  parseSaveFile,
  putPlaySave,
  putPlaySaveState,
  putWork,
  touchWork,
  type LocalWork,
  type PlaySaveState,
} from './lib/localDb';
import {
  fetchUsageLedger,
  GLOBAL_CAP_EVENT,
  QUOTA_EVENT,
  USAGE_EVENT,
  type QuotaEventDetail,
  type UsageLedger,
} from './lib/usageLedger';
import {
  decodeGameFromShareHash,
  deleteSaveSlot,
  downloadTextFile,
  encodeGameToShareHash,
  loadApiConfig,
  loadSaveSlots,
  loadUserGames,
  saveApiConfig,
  saveToSlot,
  upsertUserGame,
} from './lib/storage';
import type {
  ApiConfig,
  GamePackage,
  GameShellMode,
  HudThemeId,
  SaveSlot,
  StatDeltaToast,
} from './types';

type ViewName = 'creator' | 'works' | 'library' | 'play' | 'studio';

export const App: React.FC = () => {
  const [view, setView] = useState<ViewName>('creator');
  const [shellMode, setShellMode] = useState<GameShellMode>('theater');
  const [hudTheme, setHudTheme] = useState<HudThemeId>('obsidian_gold');

  const [showcaseGames, setShowcaseGames] = useState<GamePackage[]>([]);
  const [userGames, setUserGames] = useState<GamePackage[]>(() => loadUserGames());
  const [loadingLibrary, setLoadingLibrary] = useState(true);
  const [externalDemos, setExternalDemos] = useState<ExternalDemo[]>([]);
  const [activeExternalDemo, setActiveExternalDemo] = useState<ExternalDemo | null>(null);

  const [activeGame, setActiveGameState] = useState<GamePackage | null>(null);
  const setActiveGame = useCallback((action: React.SetStateAction<GamePackage | null>) => {
    setActiveGameState((prev) => {
      const next = typeof action === 'function' ? action(prev) : action;
      return next ? migrateHogwartsAssets(next) : next;
    });
  }, []);
  const [cloudContext, setCloudContext] = useState<{ id: string; editToken: string } | null>(null);
  const [apiConfig, setApiConfig] = useState<ApiConfig>(() => loadApiConfig());
  const [saveSlots, setSaveSlots] = useState<SaveSlot[]>(() => loadSaveSlots());

  const [turnBusy, setTurnBusy] = useState(false);
  const [idleLoopByGame, setIdleLoopByGame] = useState<Record<string, IdleLoopState>>({});
  const [comicGenByGame, setComicGenByGame] = useState<Record<string, ComicGenState>>({});
  const runningLoopGamesRef = useRef<Set<string>>(new Set());
  const runningComicGamesRef = useRef<Set<string>>(new Set());
  const persistQueueRef = useRef<Map<string, Promise<void>>>(new Map());
  const idleLoopState = activeGame ? idleLoopByGame[activeGame.id] || null : null;
  const comicGenState = activeGame ? comicGenByGame[activeGame.id] || null : null;
  const pixverseBusy = Boolean(
    idleLoopState &&
      (idleLoopState.phase === 'art' ||
        idleLoopState.phase === 'backdrop' ||
        idleLoopState.phase === 'composite' ||
        idleLoopState.phase === 'generating')
  );
  const setGameIdleLoopState = useCallback((gameId: string, state: IdleLoopState) => {
    setIdleLoopByGame((prev) => ({ ...prev, [gameId]: state }));
  }, []);
  const apiConfigRef = useRef(apiConfig);
  apiConfigRef.current = apiConfig;
  const [recentDeltas, setRecentDeltas] = useState<Record<string, number>>({});
  const [deltaToasts, setDeltaToasts] = useState<StatDeltaToast[]>([]);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const [editorOpen, setEditorOpen] = useState(false);
  const [savesOpen, setSavesOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [apiOpen, setApiOpen] = useState(false);

  const [works, setWorks] = useState<LocalWork[]>([]);
  const [playSaves, setPlaySaves] = useState<Record<string, PlaySaveState>>({});
  const [worksLoading, setWorksLoading] = useState(true);
  const [ledger, setLedger] = useState<UsageLedger | null>(null);
  const [ledgerOpen, setLedgerOpen] = useState(false);
  const [quotaOpen, setQuotaOpen] = useState(false);
  const [quotaService, setQuotaService] = useState<'deepseek' | 'pixverse' | null>(null);
  const [quotaCliFirst, setQuotaCliFirst] = useState(false);
  const returnViewRef = useRef<ViewName>('library');
  const activeGameRef = useRef<GamePackage | null>(null);
  const resumePendingRef = useRef<string | null>(null);
  const [resumeTick, setResumeTick] = useState(0);
  activeGameRef.current = activeGame;

  const notify = (msg: string) => setToastMsg(msg);

  const isLiveApi =
    (apiConfig.mode === 'sponsor' && Boolean(apiConfig.sponsorProxyUrl.trim())) ||
    (apiConfig.mode === 'byok' && Boolean(apiConfig.apiKey.trim()));

  // Merge user-created & user-edited games on top of showcase games (by id)
  const allLibraryGames = useMemo(() => {
    const workMap = new Map<string, GamePackage>([
      ...userGames.map((g) => [g.id, g] as [string, GamePackage]),
      ...works.map((w) => [w.id, w.game] as [string, GamePackage]),
    ]);
    const showcaseMerged = showcaseGames.map((g) => workMap.get(g.id) || g);
    const showcaseIds = new Set(showcaseGames.map((g) => g.id));
    const userOnly = [...workMap.values()].filter((g) => !showcaseIds.has(g.id));
    return [...userOnly, ...showcaseMerged];
  }, [userGames, works, showcaseGames]);

  useEffect(() => {
    void loadExternalDemos()
      .then((list) => setExternalDemos(list))
      .catch(() => setExternalDemos([]));
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const t = window.setTimeout(() => setToastMsg(null), 3000);
    return () => window.clearTimeout(t);
  }, [toastMsg]);

  useEffect(() => {
    void loadShowcaseGames()
      .then((list) => setShowcaseGames(list))
      .catch(() => notify('示范游戏加载失败，请刷新重试'))
      .finally(() => setLoadingLibrary(false));
  }, []);

  const refreshLocal = useCallback(async () => {
    const [w, sv] = await Promise.all([listWorks(), listPlaySaves()]);
    setWorks(w);
    const map: Record<string, PlaySaveState> = {};
    for (const s of sv) map[s.gameId] = s;
    setPlaySaves(map);
  }, []);

  useEffect(() => {
    void migrateLegacyLocalStorage()
      .then(() => refreshLocal())
      .finally(() => setWorksLoading(false));
  }, [refreshLocal]);

  const refreshLedger = useCallback(() => {
    if (apiConfig.mode !== 'sponsor' || !apiConfig.sponsorProxyUrl.trim()) return;
    void fetchUsageLedger(apiConfig.sponsorProxyUrl).then((l) => {
      if (l) setLedger(l);
    });
  }, [apiConfig.mode, apiConfig.sponsorProxyUrl]);

  useEffect(() => {
    refreshLedger();
  }, [refreshLedger]);

  useEffect(() => {
    const onUsage = () => window.setTimeout(refreshLedger, 400);
    const onQuota = (e: Event) => {
      const detail = (e as CustomEvent<QuotaEventDetail>).detail;
      setQuotaService(detail?.service || 'deepseek');
      if (detail?.ledger) setLedger(detail.ledger);
      setQuotaCliFirst(false);
      setQuotaOpen(true);
      refreshLedger();
    };
    const onCap = (e: Event) => {
      const msg = (e as CustomEvent<string>).detail;
      setToastMsg(msg || '今日全站免费体验额度已达安全上限，请明天再试，或填入自己的 API Key / 使用本地 CLI。');
    };
    window.addEventListener(USAGE_EVENT, onUsage);
    window.addEventListener(QUOTA_EVENT, onQuota);
    window.addEventListener(GLOBAL_CAP_EVENT, onCap);
    return () => {
      window.removeEventListener(USAGE_EVENT, onUsage);
      window.removeEventListener(QUOTA_EVENT, onQuota);
      window.removeEventListener(GLOBAL_CAP_EVENT, onCap);
    };
  }, [refreshLedger]);

  // Lightweight auto-save: persist play progress locally whenever the active game changes in play.
  useEffect(() => {
    if (view !== 'play' || !activeGame) return;
    if (resumePendingRef.current === activeGame.id) return;
    const g = activeGame;
    const t = window.setTimeout(() => {
      void putPlaySave(g).then(() => refreshLocal());
    }, 250);
    return () => window.clearTimeout(t);
  }, [activeGame, view, refreshLocal, resumeTick]);

  // Handle URL routes: ?g=<id>, ?studio=<id>&token=<token>, #c2g=..., #studio=<id>
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const cloudPlayId = params.get('g');
    const cloudStudioId = params.get('studio');
    const cloudToken = params.get('token') || '';

    if (cloudPlayId) {
      void fetchGameFromCloud(cloudPlayId, apiConfig).then((g) => {
        if (g) {
          if (g.turn === 0) {
            try { localStorage.removeItem(`c2g:comic-seen:${g.id}`); } catch { /* ignore */ }
          }
          setActiveGame(structuredClone(g));
          setView('play');
          notify(`已从云端短链加载《${g.title}》`);
        } else {
          notify('未能加载该短链作品，请检查代理地址是否正确');
        }
      });
      return;
    }

    if (cloudStudioId) {
      void fetchGameFromCloud(cloudStudioId, apiConfig).then((g) => {
        if (g) {
          setActiveGame(structuredClone(g));
          setCloudContext({ id: cloudStudioId, editToken: cloudToken });
          setView('studio');
          notify(`已载入云端修改页《${g.title}》`);
        }
      });
      return;
    }

    if (window.location.hash.startsWith('#c2g=')) {
      void decodeGameFromShareHash(window.location.hash).then((partial) => {
        if (!partial || !partial.title || !partial.locations) return;
        const hydrated: GamePackage = {
          id: partial.id || `shared-${Date.now().toString(36)}`,
          title: partial.title,
          subtitle: partial.subtitle || '好友分享的游戏',
          sourceLabel: partial.sourceLabel || '分享链接',
          shellMode: (partial.shellMode as GameShellMode) || 'theater',
          hudTheme: (partial.hudTheme as HudThemeId) || 'obsidian_gold',
          coverUrl: partial.coverUrl || partial.backdropUrl || '',
          characterName: partial.characterName || '主角',
          characterRole: partial.characterRole || '',
          activeCastId: partial.activeCastId || partial.cast?.[0]?.id || 'main',
          cast: partial.cast || [],
          portraitUrl: partial.portraitUrl || '',
          backdropUrl: partial.backdropUrl || partial.locations[0]?.backdropUrl || '',
          worldSummary: partial.worldSummary || '',
          speechStyle: partial.speechStyle || '',
          systemPrompt: partial.systemPrompt || '',
          turn: partial.turn || 0,
          timeLabel: partial.timeLabel || '序幕',
          objective: partial.objective || '推进故事',
          currentLocationId: partial.currentLocationId || partial.locations[0]?.id || 'start',
          locations: partial.locations,
          stats: partial.stats || [],
          statusTags: partial.statusTags || [],
          inventory: partial.inventory || [],
          currentNarration: partial.currentNarration || '',
          currentSpeaker: partial.currentSpeaker || partial.characterName || '主角',
          currentSpeech: partial.currentSpeech || '',
          choices: partial.choices || [],
          log: partial.log || [],
          createdAt: partial.createdAt || Date.now(),
          sourceKind: partial.sourceKind || 'prompt',
        };
        setActiveGame(hydrated);
        setView('play');
        notify(`已加载分享作品：《${hydrated.title}》`);
      });
    }
  }, []);

  // Support #studio=<id> once library games are ready
  useEffect(() => {
    const hash = window.location.hash;
    if (!hash.startsWith('#studio=')) return;
    const targetId = decodeURIComponent(hash.slice('#studio='.length));
    const found = allLibraryGames.find((g) => g.id === targetId);
    if (found && (!activeGame || activeGame.id !== found.id || view !== 'studio')) {
      setActiveGame(structuredClone(found));
      setView('studio');
    }
  }, [allLibraryGames]);

  const handlePlayGame = (g: GamePackage, opts?: { fresh?: boolean }) => {
    if (window.location.hash.startsWith('#studio=')) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    if (view !== 'play' && view !== 'studio') returnViewRef.current = view;
    const opened = structuredClone(g);
    if (opts?.fresh) {
      try { localStorage.removeItem(`c2g:comic-seen:${opened.id}`); } catch { /* ignore */ }
    }
    setActiveGame(opened);
    setView('play');
    if (opened.sourceKind !== 'showcase') {
      // Background PixVerse comic scenes, backdrop, composite, or loop may have finished after this copy was created.
      void getWork(opened.id).then((work) => {
        const wg = work?.game;
        if (!wg || activeGameRef.current?.id !== opened.id) return;
        const live = activeGameRef.current;
        let changed = false;
        const next: GamePackage = { ...live };
        if (wg.pixverseVideoUrl && !live.pixverseVideoUrl) {
          next.pixverseVideoUrl = wg.pixverseVideoUrl;
          next.pixverseVideoKind = wg.pixverseVideoKind;
          next.pixverseLocationId = wg.pixverseLocationId;
          changed = true;
        }
        if (wg.stageCompositeUrl && !live.stageCompositeUrl) {
          next.stageCompositeUrl = wg.stageCompositeUrl;
          changed = true;
        }
        if (wg.locations?.length && live.locations?.length) {
          const mergedLocs = live.locations.map((loc, idx) => {
            const wLoc = wg.locations[idx];
            if (wLoc?.backdropGenerated && !loc.backdropGenerated && wLoc.backdropUrl) {
              changed = true;
              return { ...loc, backdropUrl: wLoc.backdropUrl, backdropGenerated: true };
            }
            return loc;
          });
          if (changed) {
            next.locations = mergedLocs;
            if (mergedLocs[0]?.backdropGenerated && mergedLocs[0]?.backdropUrl) {
              next.backdropUrl = mergedLocs[0].backdropUrl;
            }
          }
        }
        if (wg.comicIntro?.length && live.comicIntro?.length) {
          let comicChanged = false;
          const mergedComic = live.comicIntro.map((p, idx) => {
            const wp = wg.comicIntro?.[idx];
            if (wp?.imageGenerated && !p.imageGenerated && wp.image) {
              comicChanged = true;
              return { ...p, image: wp.image, imageGenerated: true, visualPrompt: wp.visualPrompt || p.visualPrompt };
            }
            return p;
          });
          if (comicChanged) {
            next.comicIntro = mergedComic;
            changed = true;
          }
        }
        if (changed) {
          activeGameRef.current = next;
          setActiveGame(next);
        }
      });
    }
    void touchWork(g.id, { lastPlayedAt: Date.now() }).then(() => listWorks().then(setWorks));
    if (!opts?.fresh) {
      // Resume locally saved progress, if any. Auto-save waits until this settles.
      resumePendingRef.current = g.id;
      void getPlaySave(g.id)
        .then((save) => {
          if (save?.snapshot && activeGameRef.current?.id === g.id) {
            const snap = structuredClone(save.snapshot);
            const live = activeGameRef.current;
            // Keep a PixVerse loop that finished while the saved progress was loading.
            if (!snap.pixverseVideoUrl && live.pixverseVideoUrl) {
              snap.pixverseVideoUrl = live.pixverseVideoUrl;
              snap.pixverseVideoKind = live.pixverseVideoKind;
            }
            setActiveGame(snap);
          }
        })
        .finally(() => {
          if (resumePendingRef.current === g.id) resumePendingRef.current = null;
          setResumeTick((n) => n + 1);
        });
    } else {
      resumePendingRef.current = null;
    }
  };

  const handleOpenStudio = (
    g: GamePackage,
    cloud?: { id: string; editToken: string }
  ) => {
    setActiveGame(structuredClone(g));
    setCloudContext(cloud || null);
    setView('studio');
    try {
      window.history.replaceState(null, '', `#studio=${encodeURIComponent(g.id)}`);
    } catch {
      // ignore
    }
  };

  const handleSaveFromStudio = (updated: GamePackage) => {
    setActiveGame(structuredClone(updated));
    setUserGames(upsertUserGame(updated));
    void putWork(updated, { origin: 'edited' }).then(setWorks);
  };

  const handleExportHtml = (g: GamePackage) => {
    const html = buildStandaloneHtml(g);
    const safeName = g.title.replace(/[\\/:*?"<>|]/g, '_') || 'card2game';
    downloadTextFile(`${safeName}.html`, html, 'text/html;charset=utf-8');
    notify(`已导出《${g.title}》单文件 HTML`);
  };

  const handleCopyShareLink = async (g: GamePackage) => {
    try {
      const encoded = await encodeGameToShareHash(g);
      const url = window.location.origin + window.location.pathname + encoded.hash;
      await navigator.clipboard.writeText(url);
      notify('已复制游玩分享链接');
    } catch {
      notify('复制失败，可改为导出单文件 HTML');
    }
  };

  const handleAction = async (text: string) => {
    if (!activeGame || turnBusy) return;
    setTurnBusy(true);
    try {
      const res = await runGameTurn(activeGame, text, apiConfig);
      setActiveGame(res.nextGame);
      const deltaMap: Record<string, number> = {};
      for (const d of res.deltas) {
        deltaMap[d.id] = d.delta;
        deltaMap[d.label] = d.delta;
      }
      setRecentDeltas(deltaMap);
      setDeltaToasts(res.deltas);
      if (res.notice) notify(res.notice);
    } catch (err) {
      notify(err instanceof Error ? err.message : '本回合推进失败，请重试');
    } finally {
      setTurnBusy(false);
    }
  };

  const handleSwitchLocation = (locId: string) => {
    if (!activeGame) return;
    const loc = activeGame.locations.find((l) => l.id === locId);
    if (!loc) return;
    const sceneCast =
      activeGame.cast.find((c) => c.homeScene === loc.id) ||
      activeGame.cast.find((c) => c.id === activeGame.activeCastId) ||
      activeGame.cast[0];
    const otherLoc = activeGame.locations.find((l) => l.id !== loc.id);
    const sceneChoices = [
      ...(sceneCast ? [{ id: `sc-talk-${Date.now()}`, label: `和${sceneCast.name}聊聊眼下的情况`, intent: 'talk' }] : []),
      { id: `sc-look-${Date.now()}`, label: `仔细观察「${loc.name}」周围`, intent: 'inspect' },
      ...(otherLoc ? [{ id: `sc-go-${Date.now()}`, label: `前往${otherLoc.name}`, intent: 'travel' }] : []),
    ];
    setActiveGame({
      ...activeGame,
      currentLocationId: loc.id,
      backdropUrl:
        loc.stageCompositeUrl ||
        loc.backdropUrl ||
        (loc.id === activeGame.locations[0]?.id ? activeGame.backdropUrl : '') ||
        (activeGame.locations.some((l) => l.backdropGenerated) ? '' : activeGame.backdropUrl),
      activeCastId: sceneCast?.id || activeGame.activeCastId,
      characterName: sceneCast?.name || activeGame.characterName,
      characterRole: sceneCast?.role || activeGame.characterRole,
      portraitUrl: sceneCast?.bustUrl || activeGame.portraitUrl,
      choices: sceneChoices,
      log: [
        ...activeGame.log,
        {
          id: `move-${Date.now()}`,
          role: 'narrator',
          speaker: loc.name,
          paragraphs: [`你来到了「${loc.name}」。${loc.description || ''}`],
          turn: activeGame.turn,
          locationName: loc.name,
          timestamp: Date.now(),
        },
      ],
    });
  };

  const handleSelectCast = (castId: string) => {
    if (!activeGame) return;
    const c = activeGame.cast.find((m) => m.id === castId);
    if (!c) return;
    setActiveGame({
      ...activeGame,
      activeCastId: c.id,
      characterName: c.name,
      characterRole: c.role,
      portraitUrl: c.bustUrl || activeGame.portraitUrl,
    });
    notify(`已切换到角色：${c.name}`);
  };

  const persistGameVisualUpdate = (
    gameId: string,
    updater: (g: GamePackage) => GamePackage
  ): Promise<void> => {
    if (activeGameRef.current?.id === gameId) {
      const next = updater(activeGameRef.current);
      activeGameRef.current = next;
      setActiveGame(next);
    }
    const prev = persistQueueRef.current.get(gameId) || Promise.resolve();
    const task = prev
      .catch(() => {})
      .then(async () => {
        try {
          const work = await getWork(gameId);
          if (work) {
            await putWork(updater(work.game));
            setWorks(await listWorks());
          }
          const save = await getPlaySave(gameId);
          if (save?.snapshot) {
            await putPlaySaveState({ ...save, snapshot: updater(save.snapshot) });
          }
          if (work?.cloudId && work.editToken) {
            const cfg = apiConfigRef.current;
            const remote = await fetchGameFromCloud(work.cloudId, cfg);
            await updateGameInCloud(work.cloudId, work.editToken, updater(remote || work.game), cfg);
          }
        } catch {
          // Local state already updated; persistence failures are non-blocking.
        }
      });
    persistQueueRef.current.set(gameId, task);
    return task;
  };

  const startComicScenes = async (game: GamePackage, force = false) => {
    const cfg = apiConfigRef.current;
    if (!canUsePixverse(cfg)) return;
    if (game.sourceKind === 'showcase' && !force) return;
    if (!isComicSceneCandidate(game)) return;
    if (runningComicGamesRef.current.has(game.id)) return;

    const pending = (game.comicIntro || [])
      .map((p, idx) => ({ p, idx }))
      .filter(({ p }) => !p.imageGenerated && Boolean((p.visualPrompt || p.caption || '').trim()))
      .map(({ idx }) => idx);
    if (pending.length === 0) return;

    runningComicGamesRef.current.add(game.id);
    setComicGenByGame((prev) => ({
      ...prev,
      [game.id]: {
        gameId: game.id,
        pendingActs: pending,
        completedActs: [],
        failedActs: [],
      },
    }));

    try {
      await generateComicActImages(
        game,
        cfg,
        async (actIndex, imageUrl, visualPrompt) => {
          setComicGenByGame((prev) => {
            const cur = prev[game.id] || {
              gameId: game.id,
              pendingActs: [],
              completedActs: [],
              failedActs: [],
            };
            return {
              ...prev,
              [game.id]: {
                ...cur,
                pendingActs: cur.pendingActs.filter((i) => i !== actIndex),
                completedActs: [...cur.completedActs.filter((i) => i !== actIndex), actIndex],
              },
            };
          });
          await persistGameVisualUpdate(game.id, (g) =>
            applyComicPanelImageToGame(g, actIndex, imageUrl, visualPrompt)
          );
        },
        (actIndex) => {
          setComicGenByGame((prev) => {
            const cur = prev[game.id] || {
              gameId: game.id,
              pendingActs: [],
              completedActs: [],
              failedActs: [],
            };
            return {
              ...prev,
              [game.id]: {
                ...cur,
                pendingActs: cur.pendingActs.filter((i) => i !== actIndex),
                failedActs: [...cur.failedActs.filter((i) => i !== actIndex), actIndex],
              },
            };
          });
        }
      );
    } finally {
      runningComicGamesRef.current.delete(game.id);
    }
  };

  const startIdleLoop = async (game: GamePackage, force: boolean) => {
    const cfg = apiConfigRef.current;
    if (!canUsePixverse(cfg)) {
      if (force) notify('主视觉与动态循环需要「作者请客」代理，请在 API 设置中启用。');
      return;
    }
    const needsArt = isKeyArtCandidate(game);
    const needsBackdrop = isSceneBackdropCandidate(game);
    const needsLoop = isIdleLoopCandidate(game);
    if (!force && !needsArt && !needsBackdrop && !needsLoop) return;
    if (game.sourceKind === 'showcase' && !force) return;

    if (runningLoopGamesRef.current.has(game.id)) return;
    runningLoopGamesRef.current.add(game.id);
    let workingGame = game;
    try {
      if (!workingGame.portraitUrl && workingGame.sourceKind !== 'png') {
        setGameIdleLoopState(game.id, { gameId: game.id, phase: 'art' });
        const { imageUrl, visualPrompt } = await generateKeyArtFromVisualPrompt(workingGame, cfg, undefined, { force });
        workingGame = applyKeyArtToGame(workingGame, imageUrl, visualPrompt);
        await persistGameVisualUpdate(game.id, (g) => applyKeyArtToGame(g, imageUrl, visualPrompt));
      }
      if (!workingGame.portraitUrl) {
        if (force) notify('这部作品没有有效立绘，无法生成动态循环');
        return;
      }

      // Character-vs-Scene Split for PNG cards:
      // 1) Generate dedicated opening scene backdrop (locations[0].backdropUrl)
      // 2) Fuse PNG character cleanly into that scene (removing original card background)
      // 3) Run locked-camera transition loop on the fused character-in-scene keyframe
      if (workingGame.sourceKind === 'png' && workingGame.locations?.[0]) {
        if (!workingGame.locations[0].backdropGenerated || force) {
          setGameIdleLoopState(game.id, { gameId: game.id, phase: 'backdrop' });
          const { imageUrl: bgUrl, backdropPrompt } = await generateSceneBackdrop(
            workingGame,
            0,
            cfg,
            undefined,
            { force }
          );
          workingGame = applySceneBackdropToGame(workingGame, 0, bgUrl, backdropPrompt);
          await persistGameVisualUpdate(game.id, (g) =>
            applySceneBackdropToGame(g, 0, bgUrl, backdropPrompt)
          );
        }
        const openingBg = workingGame.locations[0].backdropUrl;
        if (openingBg && workingGame.locations[0].backdropGenerated && (!workingGame.stageCompositeUrl || force)) {
          setGameIdleLoopState(game.id, { gameId: game.id, phase: 'composite' });
          const compositeUrl = await fuseCharacterIntoScene(
            workingGame,
            workingGame.portraitUrl,
            openingBg,
            cfg,
            { force }
          );
          const locId = workingGame.locations[0].id;
          workingGame = {
            ...workingGame,
            stageCompositeUrl: compositeUrl,
            pixverseLocationId: locId,
          };
          await persistGameVisualUpdate(game.id, (g) => ({
            ...g,
            stageCompositeUrl: compositeUrl,
            pixverseLocationId: locId,
          }));
        }
      }

      setGameIdleLoopState(game.id, { gameId: game.id, phase: 'generating' });
      const loopSource = workingGame.stageCompositeUrl || workingGame.portraitUrl;
      const url = await runIdleLoopJob(workingGame, cfg, { force, sourceImageUrl: loopSource });
      const patch = {
        pixverseVideoUrl: url,
        pixverseVideoKind: 'full' as const,
        ...(workingGame.stageCompositeUrl && workingGame.locations?.[0]?.id
          ? { pixverseLocationId: workingGame.locations[0].id }
          : {}),
      };
      await persistGameVisualUpdate(game.id, (g) => ({ ...g, ...patch }));
      setGameIdleLoopState(game.id, { gameId: game.id, phase: 'ready', videoUrl: url });
    } catch (err) {
      const quota = err instanceof PixverseQuotaError;
      setGameIdleLoopState(game.id, {
        gameId: game.id,
        phase: quota ? 'quota' : 'failed',
        message: err instanceof Error ? err.message : 'PixVerse 主视觉或动态循环生成失败',
      });
    } finally {
      runningLoopGamesRef.current.delete(game.id);
    }
  };

  const handleTriggerPixverse = async () => {
    if (!activeGame || pixverseBusy) return;
    await startIdleLoop(activeGame, true);
  };

  // Resume / start auto key-art + backdrop/fusion + idle loop + per-act comic scenes when opened in play.
  useEffect(() => {
    if (view !== 'play' || !activeGame) return;
    if (
      isComicSceneCandidate(activeGame) &&
      !runningComicGamesRef.current.has(activeGame.id) &&
      !comicGenByGame[activeGame.id]
    ) {
      void startComicScenes(activeGame, false);
    }
    if (!isIdleLoopCandidate(activeGame) && !isKeyArtCandidate(activeGame) && !isSceneBackdropCandidate(activeGame)) return;
    if (idleLoopState?.gameId === activeGame.id && idleLoopState.phase !== 'idle') return;
    void startIdleLoop(activeGame, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, activeGame?.id, activeGame?.portraitUrl, activeGame?.pixverseVideoUrl]);

  const downloadSaveFile = (game: GamePackage, save?: PlaySaveState | null) => {
    const { filename, content } = buildSaveFile(game, save);
    downloadTextFile(filename, content, 'application/json');
  };

  const handleExportWork = async (work: LocalWork) => {
    const save = await getPlaySave(work.id);
    downloadSaveFile(work.game, save || null);
    notify(`已导出《${work.game.title}》轻存档`);
  };

  const handleExportActiveSave = async () => {
    if (!activeGame) return;
    const work = await getWork(activeGame.id);
    // Export the authored baseline plus the current play progress.
    downloadSaveFile(work?.game || activeGame, (await getPlaySave(activeGame.id)) || null);
    notify('已导出轻存档 .c2g.json');
  };

  const handleResetProgress = async () => {
    if (!activeGame) return;
    if (!window.confirm('重置进度会回到这部作品的开头，确定吗？')) return;
    const id = activeGame.id;
    await deletePlaySave(id);
    const work = await getWork(id);
    const base = work?.game || showcaseGames.find((g) => g.id === id) || activeGame;
    setActiveGame(structuredClone({ ...base, id }));
    await refreshLocal();
    notify('已重置进度');
  };

  const handleImportSaveFile = async (file: File) => {
    try {
      const text = await file.text();
      const { game, save } = parseSaveFile(text);
      await putWork(game, { origin: 'imported' });
      if (save) await putPlaySaveState({ ...save, gameId: game.id });
      await refreshLocal();
      setView('works');
      notify(`已导入《${game.title}》到我的作品${save ? `（已恢复到第 ${save.turnCount} 回合）` : ''}`);
    } catch (err) {
      notify(err instanceof Error ? `导入失败：${err.message}` : '导入失败，请检查文件');
    }
  };

  const handleDeleteWork = async (work: LocalWork) => {
    if (!window.confirm(`删除《${work.game.title}》？本机上的这部作品和进度都会移除。`)) return;
    setWorks(await deleteWork(work.id));
    await refreshLocal();
    notify('已删除作品');
  };

  const handleContinueWork = (work: LocalWork) => {
    returnViewRef.current = 'works';
    handlePlayGame(work.game);
    returnViewRef.current = 'works';
  };

  const navigate = (tab: SiteTab) => {
    setActiveExternalDemo(null);
    if (window.location.hash.startsWith('#studio=')) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    setView(tab);
  };

  const siteNav = (active: SiteTab | 'studio' | 'play', pageLabel?: string) => (
    <SiteNav
      active={active}
      pageLabel={pageLabel}
      worksCount={works.length}
      apiConfig={apiConfig}
      isLiveApi={isLiveApi}
      ledger={ledger}
      onNavigate={navigate}
      onOpenApi={() => setApiOpen(true)}
      onOpenLedger={() => setLedgerOpen(true)}
    />
  );

  return (
    <>
      {view === 'creator' && (
        <CreatorView
          shellMode={shellMode}
          hudTheme={hudTheme}
          libraryCount={allLibraryGames.length}
          apiConfig={apiConfig}
          isLiveApi={isLiveApi}
          onChangeShell={setShellMode}
          onChangeTheme={setHudTheme}
          onGameCreated={(g, cloud) => {
            setUserGames(upsertUserGame(g));
            void putWork(g, { origin: 'created', ...(cloud ? { cloudId: cloud.id, editToken: cloud.editToken } : {}) }).then(setWorks);
          }}
          onOpenPlay={handlePlayGame}
          onOpenStudio={handleOpenStudio}
          onOpenLibrary={() => setView('library')}
          onOpenApi={() => setApiOpen(true)}
          nav={siteNav('creator')}
        />
      )}

      {view === 'works' && (
        <MyWorksView
          nav={siteNav('works')}
          works={works}
          saves={playSaves}
          loading={worksLoading}
          onContinue={handleContinueWork}
          onEdit={(w) => {
            returnViewRef.current = 'works';
            handleOpenStudio(w.game);
          }}
          onExport={(w) => void handleExportWork(w)}
          onDelete={(w) => void handleDeleteWork(w)}
          onImportFile={(f) => void handleImportSaveFile(f)}
          onCreateNew={() => setView('creator')}
        />
      )}

      {view === 'library' && (
        <LibraryView
          games={showcaseGames}
          externalDemos={externalDemos}
          onPlayExternal={(d) => setActiveExternalDemo(d)}
          loading={loadingLibrary}
          isLiveApi={isLiveApi}
          onPlay={handlePlayGame}
          onExportHtml={handleExportHtml}
          onCopyLink={(g) => void handleCopyShareLink(g)}
          onOpenStudio={(g) => handleOpenStudio(g)}
          onBackToCreator={() => setView('creator')}
          onOpenApi={() => setApiOpen(true)}
          nav={siteNav('library')}
        />
      )}

      {view === 'studio' && activeGame && (
        <StudioInspectorView
          key={activeGame.id}
          game={activeGame}
          apiConfig={apiConfig}
          isLiveApi={isLiveApi}
          cloudId={cloudContext?.id || null}
          cloudEditToken={cloudContext?.editToken || null}
          onSave={handleSaveFromStudio}
          onPlay={handlePlayGame}
          onBackToLibrary={() => {
            window.history.replaceState(null, '', window.location.pathname + window.location.search);
            setView(returnViewRef.current === 'studio' || returnViewRef.current === 'play' ? 'works' : returnViewRef.current);
          }}
          onOpenCreator={() => {
            window.history.replaceState(null, '', window.location.pathname + window.location.search);
            setView('creator');
          }}
          onOpenApi={() => setApiOpen(true)}
        />
      )}

      {view === 'play' && activeGame && (
        <PlayView
          key={activeGame.id}
          game={activeGame}
          busy={turnBusy}
          pixverseBusy={pixverseBusy}
          idleLoopState={idleLoopState}
          comicGenState={comicGenState}
          recentDeltas={recentDeltas}
          deltaToasts={deltaToasts}
          onBack={() => setView(returnViewRef.current === 'play' || returnViewRef.current === 'studio' ? 'works' : returnViewRef.current)}
          onAction={handleAction}
          onSwitchLocation={handleSwitchLocation}
          onSelectCast={handleSelectCast}
          onChangeTheme={(t) => setActiveGame({ ...activeGame, hudTheme: t })}
          onTriggerPixverse={handleTriggerPixverse}
          onOpenEditor={() => setEditorOpen(true)}
          onOpenStudio={() => handleOpenStudio(activeGame, cloudContext || undefined)}
          onOpenSaves={() => setSavesOpen(true)}
          onExportLightSave={() => void handleExportActiveSave()}
          onResetProgress={() => void handleResetProgress()}
          onOpenShare={() => setShareOpen(true)}
          onOpenApi={() => setApiOpen(true)}
        />
      )}

      {activeGame && (
        <>
          <EditorDrawer
            open={editorOpen}
            game={activeGame}
            onChange={(next) => {
              setActiveGame(next);
              setUserGames(upsertUserGame(next));
              void putWork(next, { origin: 'edited' }).then(setWorks);
            }}
            onClose={() => setEditorOpen(false)}
            onNotify={notify}
          />
          <SaveManagerModal
            open={savesOpen}
            game={activeGame}
            slots={saveSlots}
            onSaveNew={(name) => {
              setSaveSlots(saveToSlot(activeGame, name));
              notify('已保存到本地存档槽');
            }}
            onOverwrite={(id) => {
              setSaveSlots(saveToSlot(activeGame, undefined, id));
              notify('已覆盖该存档槽');
            }}
            onLoadSlot={(slot) => {
              setActiveGame(structuredClone(slot.snapshot));
              notify(`已读取存档：${slot.name}`);
            }}
            onDeleteSlot={(id) => {
              setSaveSlots(deleteSaveSlot(id));
              notify('已删除存档');
            }}
            onImportJson={(pkg) => {
              setActiveGame(pkg);
              setView('play');
              notify(`已导入存档：《${pkg.title}》`);
            }}
            onClose={() => setSavesOpen(false)}
            onNotify={notify}
          />
          <ShareModal
            open={shareOpen}
            game={activeGame}
            onClose={() => setShareOpen(false)}
            onNotify={notify}
          />
        </>
      )}

      <UsageLedgerModal
        open={ledgerOpen}
        proxyUrl={apiConfig.sponsorProxyUrl}
        ledger={ledger}
        onLedger={setLedger}
        onOpenApi={() => {
          setLedgerOpen(false);
          setApiOpen(true);
        }}
        onOpenCli={() => {
          setLedgerOpen(false);
          setQuotaService(null);
          setQuotaCliFirst(true);
          setQuotaOpen(true);
        }}
        onClose={() => setLedgerOpen(false)}
      />

      <QuotaExhaustedModal
        open={quotaOpen}
        service={quotaService}
        cliFirst={quotaCliFirst}
        onUseOwnKey={() => {
          setQuotaOpen(false);
          setApiOpen(true);
        }}
        onClose={() => setQuotaOpen(false)}
      />

      <ApiSettingsModal
        open={apiOpen}
        config={apiConfig}
        onSave={(next) => {
          setApiConfig(next);
          saveApiConfig(next);
          notify('API 设置已保存');
        }}
        onClose={() => setApiOpen(false)}
      />

      {toastMsg && (
        <div className="c2g-toast" role="status">
          {toastMsg}
        </div>
      )}
      {activeExternalDemo && view === 'library' && (
        <ExternalPlayStage demo={activeExternalDemo} onBack={() => setActiveExternalDemo(null)} />
      )}
    </>
  );
};

export default App;
