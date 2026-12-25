import React, { useEffect, useState } from 'react';
import { ArrowLeft, BookOpen, Github, Settings, Sparkles } from 'lucide-react';
import { ApiSettingsModal } from './components/ApiSettingsModal';
import { EditorDrawer } from './components/EditorDrawer';
import { GameStage } from './components/GameStage';
import { ImportStudio } from './components/ImportStudio';
import { SaveManagerModal } from './components/SaveManagerModal';
import { ShareModal } from './components/ShareModal';
import { createFallbackPortrait, DEMO_ART } from './lib/artwork';
import { compileCardToGame, extractRawFromPromptText } from './lib/compiler';
import { requestPixverseVisual, runGameTurn } from './lib/engine';
import {
  decodeGameFromShareHash,
  deleteSaveSlot,
  loadApiConfig,
  loadSaveSlots,
  saveApiConfig,
  saveToSlot,
} from './lib/storage';
import type {
  ApiConfig,
  GamePackage,
  GameShellMode,
  ImportedCardRaw,
  SaveSlot,
  StatDeltaToast,
  ThemeId,
} from './types';

export const App: React.FC = () => {
  const [studioMode, setStudioMode] = useState<GameShellMode>('theater');
  const [studioTheme, setStudioTheme] = useState<ThemeId>('british-study');
  const [activeGame, setActiveGame] = useState<GamePackage | null>(null);
  const [apiConfig, setApiConfig] = useState<ApiConfig>(() => loadApiConfig());
  const [saveSlots, setSaveSlots] = useState<SaveSlot[]>(() => loadSaveSlots());

  const [compiling, setCompiling] = useState(false);
  const [turnBusy, setTurnBusy] = useState(false);
  const [pixverseBusy, setPixverseBusy] = useState(false);
  const [deltaToasts, setDeltaToasts] = useState<StatDeltaToast[]>([]);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const [editorOpen, setEditorOpen] = useState(false);
  const [savesOpen, setSavesOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [apiOpen, setApiOpen] = useState(false);

  const notify = (msg: string) => {
    setToastMsg(msg);
  };

  useEffect(() => {
    if (!toastMsg) return;
    const t = window.setTimeout(() => setToastMsg(null), 3200);
    return () => window.clearTimeout(t);
  }, [toastMsg]);

  // Auto-load shared game from #c2g=... URL hash
  useEffect(() => {
    if (!window.location.hash.startsWith('#c2g=')) return;
    void decodeGameFromShareHash(window.location.hash).then((partial) => {
      if (!partial || !partial.title || !partial.locations) return;
      const theme = (partial.theme as ThemeId) || 'british-study';
      const fallbackBackdrop =
        theme === 'ink-parchment'
          ? DEMO_ART.manorBackdrop
          : theme === 'midnight-theater' || theme === 'neon-rain'
            ? DEMO_ART.stationBackdrop
            : DEMO_ART.studyBackdrop;
      const hydrated: GamePackage = {
        id: partial.id || `shared-${Date.now().toString(36)}`,
        title: partial.title,
        subtitle: partial.subtitle || '来自好友分享的 Card2Game 游戏',
        shellMode: (partial.shellMode as GameShellMode) || 'theater',
        theme,
        characterName: partial.characterName || '主角',
        characterRole: partial.characterRole || '故事角色',
        portraitUrl:
          partial.portraitUrl || createFallbackPortrait(partial.characterName || '角'),
        backdropUrl: partial.backdropUrl || fallbackBackdrop,
        worldSummary: partial.worldSummary || '',
        speechStyle: partial.speechStyle || '自然口语',
        systemPrompt: partial.systemPrompt || '',
        turn: partial.turn || 1,
        timeLabel: partial.timeLabel || '第 1 回合',
        objective: partial.objective || '推进剧情',
        currentLocationId: partial.currentLocationId || partial.locations[0].id,
        locations: partial.locations,
        stats: partial.stats || [],
        inventory: partial.inventory || [],
        currentNarration: partial.currentNarration || '',
        currentSpeaker: partial.currentSpeaker || partial.characterName || '主角',
        currentSpeech: partial.currentSpeech || '',
        choices: partial.choices || [],
        history: partial.history || [],
        createdAt: Date.now(),
      };
      setActiveGame(hydrated);
      notify(`已加载分享游戏《${hydrated.title}》`);
    });
  }, []);

  const currentTheme: ThemeId = activeGame ? activeGame.theme : studioTheme;

  const isLiveApi =
    (apiConfig.mode === 'sponsor' && Boolean(apiConfig.sponsorProxyUrl.trim())) ||
    (apiConfig.mode === 'byok' && Boolean(apiConfig.apiKey.trim()));

  const apiBadgeLabel =
    apiConfig.mode === 'sponsor'
      ? apiConfig.sponsorProxyUrl.trim()
        ? '作者请客 · 已连通'
        : '作者请客 · 待填代理'
      : apiConfig.mode === 'byok'
        ? apiConfig.apiKey.trim()
          ? `自带 Key · ${apiConfig.model}`
          : '自带 Key · 未填写'
        : '离线体验模式';

  const handleCompileRaw = async (raw: ImportedCardRaw) => {
    setCompiling(true);
    try {
      const { game, usedAi, notice } = await compileCardToGame(
        raw,
        studioMode,
        studioTheme,
        apiConfig
      );
      setActiveGame(game);
      if (notice) notify(notice);
      else notify(usedAi ? `AI 已编译完成：《${game.title}》` : `已即时编译：《${game.title}》`);
    } finally {
      setCompiling(false);
    }
  };

  const handleCompilePrompt = async (text: string) => {
    const raw = extractRawFromPromptText(text);
    await handleCompileRaw(raw);
  };

  const handlePlayDemo = (demo: GamePackage) => {
    setActiveGame(structuredClone(demo));
    notify(`已进入《${demo.title}》`);
  };

  const handleAction = async (actionText: string) => {
    if (!activeGame || turnBusy) return;
    setTurnBusy(true);
    try {
      const { nextGame, deltas, notice } = await runGameTurn(activeGame, actionText, apiConfig);
      setActiveGame(nextGame);
      if (deltas.length > 0) {
        setDeltaToasts((prev) => [...prev, ...deltas]);
        window.setTimeout(() => {
          setDeltaToasts((prev) => prev.filter((item) => !deltas.some((d) => d.id === item.id)));
        }, 2700);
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
    setActiveGame({
      ...activeGame,
      currentLocationId: loc.id,
      currentNarration: `你来到了「${loc.name}」。${loc.description}`,
    });
    notify(`已切换场景：${loc.name}`);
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

  const handleSaveApiConfig = (next: ApiConfig) => {
    setApiConfig(next);
    saveApiConfig(next);
    notify('API 设置已保存');
  };

  return (
    <div className="app-shell" data-theme={currentTheme}>
      <header className="topbar">
        <div className="topbar-inner">
          <button
            type="button"
            className="brand"
            onClick={() => setActiveGame(null)}
            title="返回导入工作台"
          >
            <div className="brand-mark">
              <Sparkles size={17} />
            </div>
            <div>
              <div className="brand-title serif">Card2Game</div>
              <div className="brand-sub">角色卡 &amp; 文游指令一键变网页游戏</div>
            </div>
          </button>

          <div className="topbar-actions">
            {activeGame && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setActiveGame(null)}
              >
                <ArrowLeft size={14} />
                <span>返回工作台</span>
              </button>
            )}

            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setApiOpen(true)}
            >
              <span className={`status-dot ${isLiveApi ? 'live' : ''}`} />
              <span>{apiBadgeLabel}</span>
              <Settings size={13} />
            </button>

            <a
              className="btn btn-sm btn-ghost"
              href="https://github.com/luaproxy1993/card2game"
              target="_blank"
              rel="noreferrer"
              style={{ textDecoration: 'none' }}
              title="开源仓库"
            >
              <Github size={15} />
              <span className="hide-xs">GitHub</span>
            </a>
          </div>
        </div>
      </header>

      {activeGame ? (
        <GameStage
          game={activeGame}
          busy={turnBusy}
          pixverseBusy={pixverseBusy}
          deltaToasts={deltaToasts}
          onAction={handleAction}
          onSwitchLocation={handleSwitchLocation}
          onTriggerPixverse={handleTriggerPixverse}
          onOpenEditor={() => setEditorOpen(true)}
          onOpenSaves={() => setSavesOpen(true)}
          onOpenShare={() => setShareOpen(true)}
          onOpenApi={() => setApiOpen(true)}
        />
      ) : (
        <ImportStudio
          shellMode={studioMode}
          theme={studioTheme}
          onShellModeChange={setStudioMode}
          onThemeChange={setStudioTheme}
          onCompileRaw={handleCompileRaw}
          onCompilePrompt={handleCompilePrompt}
          onPlayDemo={handlePlayDemo}
          compiling={compiling}
          onNotify={notify}
        />
      )}

      {activeGame && (
        <>
          <EditorDrawer
            open={editorOpen}
            game={activeGame}
            onChange={setActiveGame}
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
              notify(`已导入游戏存档：《${pkg.title}》`);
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
        onSave={handleSaveApiConfig}
        onClose={() => setApiOpen(false)}
      />

      {toastMsg && (
        <div className="global-toast" role="status">
          <BookOpen size={14} style={{ verticalAlign: -2, marginRight: 6 }} />
          {toastMsg}
        </div>
      )}
    </div>
  );
};

export default App;
