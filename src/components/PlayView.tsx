import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Film, Save, Settings, Share2, Sliders, X } from 'lucide-react';
import { buildThemeStyle, FEATURED_THEMES, HUD_THEMES } from '../lib/themes';
import {
  createPackedAlpha,
  frameBustElements,
  measureSbsBust,
  measureStillBust,
  type BustBounds,
} from '../lib/sbsAlpha';
import type { GamePackage, HudThemeId, StatDeltaToast } from '../types';

interface Props {
  game: GamePackage;
  busy: boolean;
  pixverseBusy: boolean;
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
  onOpenShare: () => void;
  onOpenApi: () => void;
}

type SheetKind = null | 'places' | 'status' | 'cast' | 'menu';

export const PlayView: React.FC<Props> = ({
  game,
  busy,
  pixverseBusy,
  recentDeltas,
  onBack,
  onAction,
  onSwitchLocation,
  onSelectCast,
  onChangeTheme,
  onTriggerPixverse,
  onOpenEditor,
  onOpenStudio,
  onOpenSaves,
  onOpenShare,
  onOpenApi,
}) => {
  const [sheet, setSheet] = useState<SheetKind>(null);
  const [inputText, setInputText] = useState('');
  const logRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLElement | null>(null);
  const bustRef = useRef<HTMLImageElement | null>(null);
  const sbsCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sbsVideoRef = useRef<HTMLVideoElement | null>(null);
  const [sbsReady, setSbsReady] = useState(false);

  useEffect(() => {
    if (logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight;
    }
  }, [game.log.length, game.turn]);

  const currentLoc =
    game.locations.find((l) => l.id === game.currentLocationId) || game.locations[0];
  const bgUrl = currentLoc?.backdropUrl || game.backdropUrl;
  const activeCast =
    game.cast.find((c) => c.id === game.activeCastId) || game.cast[0];
  const bustUrl = activeCast?.bustUrl || game.portraitUrl;
  const sceneLoopUrl = currentLoc?.idleLoopUrl || '';
  const sbsUrl = !game.pixverseVideoUrl && activeCast?.idleLoopUrl ? activeCast.idleLoopUrl : '';


  useEffect(() => {
    setSbsReady(false);
  }, [sbsUrl, activeCast?.id]);

  useEffect(() => {
    const stage = stageRef.current;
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
      video.play().catch(() => {});
      const tick = () => {
        if (renderer && video.readyState >= 2 && renderer.draw(video)) {
          if (!measuredSbs) {
            const next = measureSbsBust(video);
            if (next) bounds = next;
            measuredSbs = true;
            setSbsReady(true);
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

  const themeVars = buildThemeStyle(game.hudTheme);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = inputText.trim();
    if (!val || busy) return;
    setInputText('');
    await onAction(val);
  };

  return (
    <div className="play-outer" style={themeVars as React.CSSProperties}>
      <div className="play-app">
        {/* Translucent frosted top bar matching e2e-pixverse-auto-game.png */}
        <header className="play-hud">
          <button
            type="button"
            className="play-hud-btn"
            onClick={onBack}
            aria-label="返回作品库"
            style={{ padding: '5px 7px' }}
          >
            <ArrowLeft size={15} />
          </button>

          <div className="play-hud-title">
            <span className="play-hud-name">{game.title}</span>
            {currentLoc && <span className="play-loc-pill">{currentLoc.name}</span>}
          </div>

          <div className="play-hud-actions">
            <button
              type="button"
              className={`play-hud-btn ${sheet === 'places' ? 'active' : ''}`}
              onClick={() => setSheet(sheet === 'places' ? null : 'places')}
            >
              地点
            </button>
            <button
              type="button"
              className={`play-hud-btn ${sheet === 'status' ? 'active' : ''}`}
              onClick={() => setSheet(sheet === 'status' ? null : 'status')}
            >
              状态
            </button>
            <button
              type="button"
              className={`play-hud-btn ${sheet === 'cast' ? 'active' : ''}`}
              onClick={() => setSheet(sheet === 'cast' ? null : 'cast')}
            >
              人物
            </button>
            <button
              type="button"
              className={`play-hud-btn ${sheet === 'menu' ? 'active' : ''}`}
              onClick={() => setSheet(sheet === 'menu' ? null : 'menu')}
            >
              菜单
            </button>
          </div>
        </header>

        {/* Full-bleed atmospheric scene + real character cutout bust */}
        <section className="play-stage" ref={stageRef}>
          {bgUrl && <img className="play-bg-media" src={bgUrl} alt={currentLoc?.name || ''} />}
          {sceneLoopUrl && (
            <video
              key={sceneLoopUrl}
              className="play-bg-media play-bg-video"
              src={sceneLoopUrl}
              poster={bgUrl || undefined}
              autoPlay
              loop
              muted
              playsInline
            />
          )}

          {game.pixverseVideoUrl ? (
            <video
              className="play-bust"
              src={game.pixverseVideoUrl}
              autoPlay
              loop
              muted
              playsInline
            />
          ) : (
            <>
              {bustUrl && (
                <img
                  ref={bustRef}
                  className="play-bust bust-transparent"
                  src={bustUrl}
                  alt={game.characterName}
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

          <div className="play-stage-scrim" />

          {/* Floating bottom-left stat pills */}
          <div className="play-ribbon">
            {game.stats.slice(0, 4).map((s) => {
              const delta = recentDeltas[s.label];
              return (
                <div className="play-stat-pill" key={s.id}>
                  <span className="k">{s.label}</span>
                  <span className="v">
                    {s.value}
                    {s.unit || ''}
                  </span>
                  {typeof delta === 'number' && delta !== 0 && (
                    <span className={`d ${delta < 0 ? 'down' : ''}`}>
                      {delta > 0 ? `+${delta}` : delta}
                    </span>
                  )}
                </div>
              );
            })}
            {game.statusTags.slice(0, 2).map((t) => (
              <div className="play-stat-pill" key={t.key}>
                <span className="k">{t.key}</span>
                <span className="v">{t.value}</span>
              </div>
            ))}
            <div className="play-stat-pill">
              <span className="k">回合</span>
              <span className="v">{game.turn}</span>
            </div>
          </div>
        </section>

        {/* Dialogue dock + pill choices + free-text composer */}
        <section className="play-dock">
          <div className="play-log" ref={logRef}>
            {game.log.map((entry) => (
              <div
                key={entry.id}
                className={`play-bubble ${entry.role === 'player' ? 'player' : ''}`}
              >
                {entry.speaker && <div className="who">{entry.speaker}</div>}
                {entry.paragraphs.map((p, idx) => (
                  <p key={idx}>{p}</p>
                ))}
              </div>
            ))}
            {busy && (
              <div className="play-bubble" style={{ opacity: 0.72 }}>
                <div className="who">{game.characterName}</div>
                <p>正在回应...</p>
              </div>
            )}
          </div>

          <div className="play-chips">
            {game.choices.map((c) => (
              <button
                key={c.id}
                type="button"
                className="play-chip"
                disabled={busy}
                onClick={() => void onAction(c.label)}
              >
                {c.label}
              </button>
            ))}
          </div>

          <form className="play-composer" onSubmit={(e) => void handleSubmit(e)}>
            <input
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder="输入你要说的话或行动..."
              disabled={busy}
              autoComplete="off"
            />
            <button
              type="submit"
              className="play-send"
              disabled={busy || !inputText.trim()}
            >
              发送
            </button>
          </form>
        </section>

        {/* Slide-up Sheet Overlay for 地点 / 状态 / 人物 / 菜单 */}
        {sheet && (
          <div className="play-sheet-bg" onClick={() => setSheet(null)}>
            <div className="play-sheet" onClick={(e) => e.stopPropagation()}>
              <div className="play-sheet-head">
                <strong>
                  {sheet === 'places'
                    ? '切换地点'
                    : sheet === 'status'
                      ? '当前状态与背包'
                      : sheet === 'cast'
                        ? '出场人物'
                        : '游戏菜单'}
                </strong>
                <button
                  type="button"
                  className="play-hud-btn"
                  onClick={() => setSheet(null)}
                >
                  <X size={14} />
                </button>
              </div>

              {sheet === 'places' &&
                game.locations.map((loc) => (
                  <button
                    key={loc.id}
                    type="button"
                    className={`play-sheet-row ${loc.id === game.currentLocationId ? 'current' : ''}`}
                    onClick={() => {
                      onSwitchLocation(loc.id);
                      setSheet(null);
                    }}
                  >
                    {loc.backdropUrl && (
                      <img className="play-sheet-thumb" src={loc.backdropUrl} alt={loc.name} />
                    )}
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontWeight: 700, fontSize: 14 }}>{loc.name}</div>
                      {loc.description && (
                        <div style={{ fontSize: 12, opacity: 0.72, marginTop: 2 }}>
                          {loc.description.slice(0, 68)}
                        </div>
                      )}
                    </div>
                  </button>
                ))}

              {sheet === 'status' && (
                <>
                  <div style={{ fontSize: 12.5, opacity: 0.8, lineHeight: 1.5 }}>
                    当前目标：{game.objective}
                  </div>
                  {game.stats.map((s) => {
                    const pct = Math.max(0, Math.min(100, ((s.value - s.min) / Math.max(1, s.max - s.min)) * 100));
                    return (
                      <div className="play-meter" key={s.id}>
                        <div className="play-meter-top">
                          <span>{s.label}</span>
                          <strong style={{ color: 'var(--fw-accent)' }}>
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
                  {game.inventory.length > 0 && (
                    <div style={{ marginTop: 6 }}>
                      <div style={{ fontSize: 12, opacity: 0.7, marginBottom: 6 }}>随身物品</div>
                      {game.inventory.map((it) => (
                        <div className="play-meter" key={it.id} style={{ marginBottom: 6 }}>
                          <div className="play-meter-top">
                            <strong>{it.name}</strong>
                            <span>×{it.qty}</span>
                          </div>
                          {it.description && (
                            <div style={{ fontSize: 12, opacity: 0.72 }}>{it.description}</div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}

              {sheet === 'cast' &&
                game.cast.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={`play-sheet-row ${c.id === game.activeCastId ? 'current' : ''}`}
                    onClick={() => {
                      onSelectCast(c.id);
                      setSheet(null);
                    }}
                  >
                    {c.bustUrl && (
                      <img
                        className="play-sheet-thumb"
                        src={c.bustUrl}
                        alt={c.name}
                        style={{ objectPosition: 'center top' }}
                      />
                    )}
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontWeight: 700, fontSize: 14 }}>
                        {c.name}
                        {c.role ? <span style={{ fontWeight: 400, opacity: 0.7, marginLeft: 6, fontSize: 12 }}>{c.role}</span> : null}
                      </div>
                      {c.personality && (
                        <div style={{ fontSize: 12, opacity: 0.72, marginTop: 2 }}>
                          {c.personality.slice(0, 72)}
                        </div>
                      )}
                    </div>
                  </button>
                ))}

              {sheet === 'menu' && (
                <>
                  <button
                    type="button"
                    className="play-sheet-row"
                    onClick={() => {
                      setSheet(null);
                      onOpenStudio();
                    }}
                  >
                    <Sliders size={16} />
                    <span>打开线上修改页（拆解后台结构 & 源码）</span>
                  </button>
                  <button
                    type="button"
                    className="play-sheet-row"
                    onClick={() => {
                      setSheet(null);
                      onOpenEditor();
                    }}
                  >
                    <Sliders size={16} />
                    <span>快捷抽屉修改（不离开当前回合）</span>
                  </button>
                  <button
                    type="button"
                    className="play-sheet-row"
                    onClick={() => {
                      setSheet(null);
                      onOpenSaves();
                    }}
                  >
                    <Save size={16} />
                    <span>多槽位存档 &amp; JSON 备份</span>
                  </button>
                  <button
                    type="button"
                    className="play-sheet-row"
                    onClick={() => {
                      setSheet(null);
                      onOpenShare();
                    }}
                  >
                    <Share2 size={16} />
                    <span>一键导出独立单文件 .html / 分享链接</span>
                  </button>
                  <button
                    type="button"
                    className="play-sheet-row"
                    disabled={pixverseBusy}
                    onClick={() => {
                      setSheet(null);
                      void onTriggerPixverse();
                    }}
                  >
                    <Film size={16} />
                    <span>{pixverseBusy ? '正在生成动态画面...' : '生成动态画面（按需触发 PixVerse）'}</span>
                  </button>
                  <button
                    type="button"
                    className="play-sheet-row"
                    onClick={() => {
                      setSheet(null);
                      onOpenApi();
                    }}
                  >
                    <Settings size={16} />
                    <span>API 设置（作者请客 / 填自己的 Key / 离线模式）</span>
                  </button>

                  <div style={{ marginTop: 6 }}>
                    <div style={{ fontSize: 12, opacity: 0.7, marginBottom: 6 }}>切换舞台主题</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {FEATURED_THEMES.map((tid) => (
                        <button
                          key={tid}
                          type="button"
                          className={`play-hud-btn ${game.hudTheme === tid ? 'active' : ''}`}
                          onClick={() => onChangeTheme(tid)}
                        >
                          {HUD_THEMES[tid].name}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
