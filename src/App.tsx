import React, { useEffect, useState } from 'react';
import { ApiSettingsModal } from './components/ApiSettingsModal';
import { CreatorView } from './components/CreatorView';
import { EditorDrawer } from './components/EditorDrawer';
import { LibraryView } from './components/LibraryView';
import { PlayView } from './components/PlayView';
import { SaveManagerModal } from './components/SaveManagerModal';
import { ShareModal } from './components/ShareModal';
import { compileCardToGame, extractRawFromPromptText } from './lib/compiler';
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
  ImportedCardRaw,
  SaveSlot,
  StatDeltaToast,
} from './types';

type ViewName = 'creator' | 'library' | 'play';

export const App: React.FC = () => {
  const [view, setView] = useState<ViewName>('creator');
  const [shellMode, setShellMode] = useState<GameShellMode>('theater');
  const [hudTheme, setHudTheme] = useState<HudThemeId>('obsidian_gold');

  const [showcaseGames, setShowcaseGames] = useState<GamePackage[]>([]);
  const [userGames, setUserGames] = useState<GamePackage[]>(() => loadUserGames());
  const [loadingLibrary, setLoadingLibrary] = useState(true);

  const [activeGame, setActiveGame] = useState<GamePackage | null>(null);
  const [apiConfig, setApiConfig] = useState<ApiConfig>(() => loadApiConfig());
  const [saveSlots, setSaveSlots] = useState<SaveSlot[]>(() => loadSaveSlots());

  const [compiling, setCompiling] = useState(false);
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

  useEffect(() => {
    if (!toastMsg) return;
    const t = window.setTimeout(() => setToastMsg(null), 3000);
    return () => window.clearTimeout(t);
  }, [toastMsg]);

  useEffect(() => {
    void loadShowcaseGames()
      .then((list) => setShowcaseGames(list))
      .catch(() => notify('作品库加载失败，请刷新重试'))
      .finally(() => setLoadingLibrary(false));
  }, []);

  // Auto-load #c2g=... share link
  useEffect(() => {
    if (!window.location.hash.startsWith('#c2g=')) return;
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
        speechStyle: partial.speechStyle || '自然口语',
        systemPrompt: partial.systemPrompt || '',
        turn: partial.turn || 0,
        timeLabel: partial.timeLabel || '第 0 回合',
        objective: partial.objective || '',
        currentLocationId: partial.currentLocationId || partial.locations[0].id,
        locations: partial.locations,
        stats: partial.stats || [],
        statusTags: partial.statusTags || [],
        inventory: partial.inventory || [],
        currentNarration: partial.currentNarration || '',
        currentSpeaker: partial.currentSpeaker || partial.characterName || '',
        currentSpeech: partial.currentSpeech || '',
        choices: partial.choices || [],
        log: partial.log || [],
        createdAt: Date.now(),
      };
      setActiveGame(hydrated);
      setView('play');
      notify(`已加载分享游戏《${hydrated.title}》`);
    });
  }, []);

  const allLibraryGames: GamePackage[] = [
    ...userGames,
    ...showcaseGames.filter((s) => !userGames.some((u) => u.id === s.id)),
  ];

  const isLiveApi =
    (apiConfig.mode === 'sponsor' && Boolean(apiConfig.sponsorProxyUrl.trim())) ||
    (apiConfig.mode === 'byok' && Boolean(apiConfig.apiKey.trim()));

  const handleCompileRaw = async (raw: ImportedCardRaw) => {
    setCompiling(true);
    try {
      const { game, usedAi, notice } = await compileCardToGame(raw, shellMode, hudTheme, apiConfig);
      setUserGames(upsertUserGame(game));
      setActiveGame(game);
      setView('play');
      if (notice) notify(notice);
      else notify(usedAi ? `AI 编译完成：《${game.title}》` : `已生成：《${game.title}》`);
    } finally {
      setCompiling(false);
    }
  };

  const handleCompilePrompt = async (text: string) => {
    await handleCompileRaw(extractRawFromPromptText(text));
  };

  const handlePlayGame = (g: GamePackage) => {
    setActiveGame(structuredClone(g));
    setRecentDeltas({});
    setView('play');
  };

  const handleExportHtml = (g: GamePackage) => {
    const html = buildStandaloneHtml(g);
    const filename = `${g.title.replace(/[^\w\u4e00-\u9fa5-]+/g, '_')}_card2game.html`;
    downloadTextFile(filename, html, 'text/html;charset=utf-8');
    notify(`已导出《${g.title}》单文件 HTML`);
  };

  const handleCopyShareLink = async (g: GamePackage) => {
    const { hash } = await encodeGameToShareHash(g);
    const url = window.location.origin + window.location.pathname + hash;
    try {
      await navigator.clipboard.writeText(url);
      notify(`已复制《${g.title}》分享链接`);
    } catch {
      setActiveGame(structuredClone(g));
      setShareOpen(true);
    }
  };

  const handleEditFromLibrary = (g: GamePackage) => {
    setActiveGame(structuredClone(g));
    setView('play');
    setEditorOpen(true);
  };

  const handleAction = async (actionText: string) => {
    if (!activeGame || turnBusy) return;
    setTurnBusy(true);
    try {
      const { nextGame, deltas, notice } = await runGameTurn(activeGame, actionText, apiConfig);
      setActiveGame(nextGame);
      if (deltas.length > 0) {
        const rec: Record<string, number> = {};
        for (const d of deltas) rec[d.label] = d.delta;
        setRecentDeltas(rec);
        setDeltaToasts(deltas);
        window.setTimeout(() => setRecentDeltas({}), 3000);
      }
      if (notice) notify(notice);
    } finally {
      setTurnBusy(false);
    }
  };

  const handleSwitchLocation = (locId: string) => {
    if (!activeGame || locId === activeGame.currentLocationId) return;
    const loc = activeGame.locations.find((l) => l.id === locId);
    if (!loc) return;
    const matchingCast = activeGame.cast.find((c) => c.homeScene === locId);
    setActiveGame({
      ...activeGame,
      currentLocationId: loc.id,
      backdropUrl: loc.backdropUrl || activeGame.backdropUrl,
      activeCastId: matchingCast ? matchingCast.id : activeGame.activeCastId,
      characterName: matchingCast ? matchingCast.name : activeGame.characterName,
      characterRole: matchingCast ? matchingCast.role : activeGame.characterRole,
      portraitUrl: matchingCast?.bustUrl || activeGame.portraitUrl,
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
          onShellModeChange={setShellMode}
          onHudThemeChange={setHudTheme}
          onCompileRaw={handleCompileRaw}
          onCompilePrompt={handleCompilePrompt}
          onOpenLibrary={() => setView('library')}
          onOpenApi={() => setApiOpen(true)}
          isLiveApi={isLiveApi}
          compiling={compiling}
          onNotify={notify}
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
          onEdit={handleEditFromLibrary}
          onBackToCreator={() => setView('creator')}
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
