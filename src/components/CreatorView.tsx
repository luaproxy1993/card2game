import React, { useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { parseUploadedCardFile } from '../lib/pngCardParser';
import { compileCardToGame, extractRawFromPromptText } from '../lib/compiler';
import {
  downloadTextFile,
  encodeGameToShareHash,
} from '../lib/storage';
import { buildStandaloneHtml } from '../lib/htmlExporter';
import { publishGameToCloud } from '../lib/cloudSync';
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
  onGameCreated: (game: GamePackage) => void;
  onOpenPlay: (game: GamePackage) => void;
  onOpenStudio: (game: GamePackage, cloud?: { id: string; editToken: string }) => void;
  onOpenLibrary: () => void;
  onOpenApi: () => void;
}

interface BuildStep {
  code: string;
  label: string;
  detail: string;
  status: 'pending' | 'active' | 'done';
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
  { code: '02', label: '编译玩法骨架', detail: '生成场景、数值、道具与开场', status: 'pending' },
  { code: '03', label: '组装立绘与场景资产', detail: '写入视觉皮肤与镜头层级', status: 'pending' },
  { code: '04', label: '生成游玩链接与线上后台页', detail: '封装游玩链接与在线拆解页', status: 'pending' },
];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [steps, setSteps] = useState<BuildStep[] | null>(null);
  const [result, setResult] = useState<BuiltResult | null>(null);
  const [copiedWhich, setCopiedWhich] = useState<'play' | 'studio' | null>(null);

  const setStep = (idx: number, status: BuildStep['status'], detail?: string) => {
    setSteps((prev) =>
      prev
        ? prev.map((s, i) => (i === idx ? { ...s, status, detail: detail ?? s.detail } : s))
        : prev
    );
  };

  const runPipeline = async (
    loader: () => Promise<{ raw: ImportedCardRaw; summary: string }>
  ) => {
    setBusy(true);
    setErr(null);
    setResult(null);
    setSteps(INITIAL_STEPS.map((s, i) => ({ ...s, status: i === 0 ? 'active' : 'pending' })));

    try {
      const { raw, summary } = await loader();
      setStep(0, 'done', summary);

      setStep(
        1,
        'active',
        apiConfig.mode === 'offline' ? '本地骨架编译器构建中…' : '正在调用 DeepSeek 编译玩法骨架…'
      );
      await sleep(120);
      const { game, usedAi } = await compileCardToGame(raw, shellMode, hudTheme, apiConfig);
      setStep(
        1,
        'done',
        `${usedAi ? 'AI 编译' : '本地编译'} · ${game.locations.length} 场景 · ${game.stats.length} 数值 · ${game.choices.length} 选项`
      );

      setStep(2, 'active', '正在打包立绘、底图与视觉主题…');
      await sleep(120);
      setStep(
        2,
        'done',
        `${game.portraitUrl ? '已嵌入角色立绘' : '已配置默认立绘位'} · 皮肤 ${HUD_THEMES[game.hudTheme]?.name || game.hudTheme}`
      );

      setStep(3, 'active', '正在生成游玩链接与线上后台修改页…');
      onGameCreated(game);

      let playUrl = '';
      let studioUrl = '';
      let isShortLink = false;
      let cloudId: string | undefined;
      let cloudEditToken: string | undefined;

      try {
        const cloud = await publishGameToCloud(game, apiConfig);
        if (cloud) {
          playUrl = cloud.playUrl;
          studioUrl = cloud.studioUrl;
          isShortLink = true;
          cloudId = cloud.id;
          cloudEditToken = cloud.editToken;
        }
      } catch {
        // seamlessly fall back to instant local links
      }

      if (!playUrl) {
        const base = window.location.origin + window.location.pathname;
        const encoded = await encodeGameToShareHash(game);
        playUrl = base + encoded.hash;
        studioUrl = `${base}#studio=${encodeURIComponent(game.id)}`;
      }

      setStep(
        3,
        'done',
        isShortLink ? `云端短链已生成（#${cloudId}）` : '已生成即开游玩链接与线上后台修改页'
      );
      setResult({ game, playUrl, studioUrl, isShortLink, cloudId, cloudEditToken });
    } catch (e) {
      setErr(e instanceof Error ? e.message : '导入失败，请换一张角色卡或改用粘贴设定。');
    } finally {
      setBusy(false);
    }
  };

  const handleFile = (file?: File) => {
    if (!file || busy) return;
    void runPipeline(async () => {
      const raw = await parseUploadedCardFile(file);
      const len = (raw.description + raw.personality + raw.scenario).length;
      return {
        raw,
        summary: `${raw.sourceKind === 'png' ? 'PNG 角色卡' : 'JSON 角色卡'}「${raw.name}」· ${raw.portraitDataUrl ? '含立绘' : '无图'} · ${len} 字设定`,
      };
    });
  };

  const handlePasteRun = () => {
    if (!pasteText.trim() || busy) return;
    void runPipeline(async () => {
      const raw = extractRawFromPromptText(pasteText.trim());
      return {
        raw,
        summary: `文游设定「${raw.name}」· 共 ${pasteText.trim().length} 字`,
      };
    });
  };

  const copyText = async (which: 'play' | 'studio', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedWhich(which);
      window.setTimeout(() => setCopiedWhich(null), 2000);
    } catch {
      setErr('复制失败，请长按链接或导出单文件 HTML。');
    }
  };

  const exportOfflineHtml = (g: GamePackage) => {
    const html = buildStandaloneHtml(g);
    const safeName = g.title.replace(/[\\/:*?"<>|]/g, '_') || 'card2game';
    downloadTextFile(`${safeName}.html`, html, 'text/html;charset=utf-8');
  };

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
          <span className="brand-page">Creator</span>
        </div>

        <div className="topbar-right">
          <button type="button" className="navlink" onClick={onOpenApi}>
            <span className={`status-dot ${isLiveApi ? 'live' : ''}`} />
            <span>API 设置</span>
          </button>
          <button type="button" className="navlink" onClick={onOpenLibrary}>
            <span>作品库</span>
            <span className="pill-count">{libraryCount}</span>
            <ChevronRight size={14} />
          </button>
        </div>
      </header>

      <div className="scroll">
        <div className="column">
          <div className="drop-wrap">
            <h1 className="headline">把角色卡拖进来</h1>
            <p className="sub">
              手机或电脑上传一张 SillyTavern PNG / JSON 角色卡，或粘贴小红书文游指令，跑完直接拿到「游玩链接」和「线上后台修改页」。
            </p>

            {/* Progress Rail + Dual-Link Result Card */}
            {steps && (
              <section className="progress-card" aria-live="polite">
                <div className="progress-head">
                  <div>
                    <div className="progress-kicker">
                      {result ? '作品已就绪 · 已存入本地作品库' : '正在将角色卡编译成可玩游戏'}
                    </div>
                    <h2 className="progress-title">
                      {result ? result.game.title : '正在构建你的专属作品…'}
                    </h2>
                  </div>
                  <span className={`progress-badge ${result ? 'done' : 'running'}`}>
                    {result ? '4 / 4 完成' : '生成中'}
                  </span>
                </div>

                <div className="progress-rail" aria-hidden="true">
                  {steps.map((step, idx) => (
                    <React.Fragment key={step.code}>
                      <div className={`rail-node ${step.status}`}>
                        {step.status === 'done' ? '✓' : step.code}
                      </div>
                      {idx < steps.length - 1 && (
                        <div className={`rail-line ${step.status === 'done' ? 'done' : ''}`} />
                      )}
                    </React.Fragment>
                  ))}
                </div>

                <ol className="progress-steps">
                  {steps.map((step) => (
                    <li key={step.code} className={`progress-step ${step.status}`}>
                      <span className="step-code">{step.code}</span>
                      <div className="step-body">
                        <div className="step-label">{step.label}</div>
                        <div className="step-detail">{step.detail}</div>
                      </div>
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
                          onClick={() => onOpenPlay(result.game)}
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
                    accept=".png,.json,image/png,application/json"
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
                    {busy ? '正在编译角色卡…' : '拖入或从手机相册选择角色卡'}
                  </div>
                  <div className="drop-hint">支持 SillyTavern PNG（V1/V2/V3）与 JSON 角色卡</div>
                </div>

                <button
                  type="button"
                  className="textlink"
                  onClick={() => setPasteOpen((v) => !v)}
                >
                  {pasteOpen ? '收起文本输入' : '或粘贴小红书 / 文游指令'}
                </button>

                {pasteOpen && (
                  <div className="paste-box">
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

            {err && <div className="inspector-error" style={{ width: '100%', marginTop: 14 }}>{err}</div>}
          </div>
        </div>
      </div>
    </div>
  );
};
