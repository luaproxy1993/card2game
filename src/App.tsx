import React, { useEffect, useMemo, useState } from 'react';
import { ApiSettingsModal } from './components/ApiSettingsModal';
import { CreatorView } from './components/CreatorView';
import { EditorDrawer } from './components/EditorDrawer';
import { LibraryView } from './components/LibraryView';
import { PlayView } from './components/PlayView';
import { SaveManagerModal } from './components/SaveManagerModal';
import { ShareModal } from './components/ShareModal';
import { StudioInspectorView } from './components/StudioInspectorView';
import { fetchGameFromCloud } from './lib/cloudSync';
import { requestPixverseVisual, runGameTurn } from './lib/engine';
import { buildStandaloneHtml } from './lib/htmlExporter';
import { loadShowcaseGames } from './lib/showcaseLoader';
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

type ViewName = 'creator' | 'library' | 'play' | 'studio';

export const App: React.FC = () => {
  const [view, setView] = useState<ViewName>('creator');
  const [shellMode, setShellMode] = useState<GameShellMode>('theater');
  const [hudTheme, setHudTheme] = useState<HudThemeId>('obsidian_gold');

  const [showcaseGames, setShowcaseGames] = useState<GamePackage[]>([]);
  const [userGames, setUserGames] = useState<GamePackage[]>(() => loadUserGames());
  const [loadingLibrary, setLoadingLibrary] = useState(true);

  const [activeGame, setActiveGame] = useState<GamePackage | null>(null);
  const [cloudContext, setCloudContext] = useState<{ id: string; editToken: string } | null>(null);
  const [apiConfig, setApiConfig] = useState<ApiConfig>(() => loadApiConfig());
  const [saveSlots, setSaveSlots] = useState<SaveSlot[]>(() => loadSaveSlots());

  const [turnBusy, setTurnBusy] = useState(false);
  const [pixverseBusy, setPixverseBusy] = useState(false);
  const [recentDeltas, setRecentDeltas] = useState<Record<string, number>>({});
  const [deltaToasts, setDeltaToasts] = useState<StatDeltaToast[]>([]);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const [editorOpen, setEditorOpen] = useState(false);
  const [savesOpen, setSavesOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [apiOpen, setApiOpen] = useState(false);

  const notify = (msg: string) => setToastMsg(msg);

  const isLiveApi =
    (apiConfig.mode === 'sponsor' && Boolean(apiConfig.sponsorProxyUrl.trim())) ||
    (apiConfig.mode === 'byok' && Boolean(apiConfig.apiKey.trim()));

  // Merge user-created & user-edited games on top of showcase games (by id)
  const allLibraryGames = useMemo(() => {
    const userMap = new Map(userGames.map((g) => [g.id, g]));
    const showcaseMerged = showcaseGames.map((g) => userMap.get(g.id) || g);
    const showcaseIds = new Set(showcaseGames.map((g) => g.id));
    const userOnly = userGames.filter((g) => !showcaseIds.has(g.id));
    return [...userOnly, ...showcaseMerged];
  }, [userGames, showcaseGames]);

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

  // Handle URL routes: ?g=<id>, ?studio=<id>&token=<token>, #c2g=..., #studio=<id>
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const cloudPlayId = params.get('g');
    const cloudStudioId = params.get('studio');
    const cloudToken = params.get('token') || '';

    if (cloudPlayId) {
      void fetchGameFromCloud(cloudPlayId, apiConfig).then((g) => {
        if (g) {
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

  const handlePlayGame = (g: GamePackage) => {
    if (window.location.hash.startsWith('#studio=')) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    setActiveGame(structuredClone(g));
    setView('play');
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
      backdropUrl: loc.backdropUrl || activeGame.backdropUrl,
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

  const handleTriggerPixverse = async () => {
    if (!activeGame || pixverseBusy) return;
    setPixverseBusy(true);
    try {
      const res = await requestPixverseVisual(activeGame, apiConfig);
      if (res.videoUrl) {
        setActiveGame({ ...activeGame, pixverseVideoUrl: res.videoUrl });
      }
      notify(res.message);
    } catch (err) {
      notify(err instanceof Error ? err.message : '动态画面生成失败');
    } finally {
      setPixverseBusy(false);
    }
  };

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
          onGameCreated={(g) => setUserGames(upsertUserGame(g))}
          onOpenPlay={handlePlayGame}
          onOpenStudio={handleOpenStudio}
          onOpenLibrary={() => setView('library')}
          onOpenApi={() => setApiOpen(true)}
        />
      )}

      {view === 'library' && (
        <LibraryView
          games={allLibraryGames}
          loading={loadingLibrary}
          isLiveApi={isLiveApi}
          onPlay={handlePlayGame}
          onExportHtml={handleExportHtml}
          onCopyLink={(g) => void handleCopyShareLink(g)}
          onOpenStudio={(g) => handleOpenStudio(g)}
          onBackToCreator={() => setView('creator')}
          onOpenApi={() => setApiOpen(true)}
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
            setView('library');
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
          game={activeGame}
          busy={turnBusy}
          pixverseBusy={pixverseBusy}
          recentDeltas={recentDeltas}
          deltaToasts={deltaToasts}
          onBack={() => setView('library')}
          onAction={handleAction}
          onSwitchLocation={handleSwitchLocation}
          onSelectCast={handleSelectCast}
          onChangeTheme={(t) => setActiveGame({ ...activeGame, hudTheme: t })}
          onTriggerPixverse={handleTriggerPixverse}
          onOpenEditor={() => setEditorOpen(true)}
          onOpenStudio={() => handleOpenStudio(activeGame, cloudContext || undefined)}
          onOpenSaves={() => setSavesOpen(true)}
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
    </>
  );
};

export default App;
