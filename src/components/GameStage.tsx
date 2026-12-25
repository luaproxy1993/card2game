import React, { useEffect, useState } from 'react';
import {
  Backpack,
  Clock,
  Film,
  History,
  MapPin,
  Save,
  Send,
  Settings,
  Share2,
  Sliders,
  X,
} from 'lucide-react';
import type { GamePackage, StatDeltaToast } from '../types';

interface Props {
  game: GamePackage;
  busy: boolean;
  pixverseBusy: boolean;
  deltaToasts: StatDeltaToast[];
  onAction: (text: string) => Promise<void>;
  onSwitchLocation: (locId: string) => void;
  onTriggerPixverse: () => Promise<void>;
  onOpenEditor: () => void;
  onOpenSaves: () => void;
  onOpenShare: () => void;
  onOpenApi: () => void;
}

export const GameStage: React.FC<Props> = ({
  game,
  busy,
  pixverseBusy,
  deltaToasts,
  onAction,
  onSwitchLocation,
  onTriggerPixverse,
  onOpenEditor,
  onOpenSaves,
  onOpenShare,
  onOpenApi,
}) => {
  const [customText, setCustomText] = useState('');
  const [revealedCount, setRevealedCount] = useState(game.currentSpeech.length);
  const [showBag, setShowBag] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  // Subtle typewriter reveal for spoken dialogue, skippable on click
  useEffect(() => {
    const full = game.currentSpeech;
    setRevealedCount(0);
    let idx = 0;
    const timer = window.setInterval(() => {
      idx += 2;
      if (idx >= full.length) {
        setRevealedCount(full.length);
        window.clearInterval(timer);
      } else {
        setRevealedCount(idx);
      }
    }, 24);
    return () => window.clearInterval(timer);
  }, [game.currentSpeech, game.turn]);

  const currentLoc =
    game.locations.find((l) => l.id === game.currentLocationId) || game.locations[0];
  const displayedSpeech = game.currentSpeech.slice(0, revealedCount);
  const isTyping = revealedCount < game.currentSpeech.length;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = customText.trim();
    if (!text || busy) return;
    setCustomText('');
    await onAction(text);
  };

  return (
    <main className="play-container">
      {deltaToasts.length > 0 && (
        <div className="delta-toast-stack" aria-live="polite">
          {deltaToasts.map((t) => (
            <div key={t.id} className={`delta-toast ${t.delta >= 0 ? 'pos' : 'neg'}`}>
              {t.label} {t.delta >= 0 ? `+${t.delta}` : t.delta}
            </div>
          ))}
        </div>
      )}

      {/* Top HUD Bar */}
      <section className="hud-bar">
        <div className="hud-left">
          <div className="hud-game-title serif">《{game.title}》</div>
          <div className="hud-sub">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Clock size={12} /> {game.timeLabel}
            </span>
            <span>· 第 {game.turn} 回合</span>
          </div>
        </div>

        <div className="stat-pills">
          {game.stats.map((s) => (
            <div className="stat-pill" key={s.id}>
              <span>{s.label}</span>
              <span className="stat-pill-val">
                {s.value}
                {s.unit || ''}
              </span>
            </div>
          ))}
        </div>

        <div className="hud-tools">
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setShowBag(true)}
            title="查看背包与当前目标"
          >
            <Backpack size={14} />
            <span>背包({game.inventory.length})</span>
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setShowHistory(true)}
            title="查看剧情回顾"
          >
            <History size={14} />
            <span>回顾</span>
          </button>
          <button type="button" className="btn btn-sm" onClick={onOpenSaves}>
            <Save size={14} />
            <span>存档</span>
          </button>
          <button type="button" className="btn btn-sm" onClick={onOpenEditor}>
            <Sliders size={14} />
            <span>修改</span>
          </button>
          <button type="button" className="btn btn-sm btn-primary" onClick={onOpenShare}>
            <Share2 size={14} />
            <span>分享</span>
          </button>
          <button type="button" className="btn btn-sm" onClick={onOpenApi} aria-label="API 设置">
            <Settings size={14} />
          </button>
        </div>
      </section>

      {/* Main Playable Stage */}
      <section className="stage-card">
        <div
          className="stage-backdrop"
          style={{
            backgroundImage: `url("${currentLoc?.backdropUrl || game.backdropUrl}")`,
          }}
        />
        <div className="stage-backdrop-scrim" />

        {/* Left Portrait Column */}
        <aside className="portrait-pane">
          <div className="portrait-frame">
            {game.pixverseVideoUrl ? (
              <video
                className="portrait-img"
                src={game.pixverseVideoUrl}
                autoPlay
                loop
                muted
                playsInline
              />
            ) : (
              <img className="portrait-img" src={game.portraitUrl} alt={game.characterName} />
            )}
          </div>

          <div className="portrait-meta">
            <div className="portrait-caption">
              <strong className="serif">{game.characterName}</strong>
              <span>{game.characterRole}</span>
            </div>

            <button
              type="button"
              className="btn btn-sm portrait-pixverse-btn"
              disabled={pixverseBusy}
              onClick={() => void onTriggerPixverse()}
              title="按需调用 PixVerse 生成当前场景的动态画面"
            >
              <Film size={14} />
              <span>{pixverseBusy ? '生成动态画面中...' : '生成动态画面'}</span>
            </button>
          </div>
        </aside>

        {/* Right Interactive Dialogue Column */}
        <div className="dialogue-pane">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="location-strip">
              {game.locations.map((loc) => (
                <button
                  key={loc.id}
                  type="button"
                  className={`loc-chip ${loc.id === game.currentLocationId ? 'active' : ''}`}
                  onClick={() => onSwitchLocation(loc.id)}
                  title={loc.description}
                >
                  <MapPin size={12} />
                  <span>{loc.name}</span>
                </button>
              ))}
            </div>

            <div className="objective-pill">
              <strong>当前目标</strong>
              <span>{game.objective}</span>
            </div>

            <div className="narration-box">{game.currentNarration}</div>

            <div
              className="speech-card"
              onClick={() => setRevealedCount(game.currentSpeech.length)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') setRevealedCount(game.currentSpeech.length);
              }}
              title={isTyping ? '点击跳过打字机效果' : undefined}
            >
              <div className="speaker-row">
                <span className="speaker-name serif">{game.currentSpeaker}</span>
                {isTyping && (
                  <span style={{ fontSize: 11, color: 'var(--muted)' }}>点击显示全文</span>
                )}
              </div>
              <p className="speech-text">「{displayedSpeech}」</p>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="choices-list">
              {game.choices.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className="choice-btn"
                  disabled={busy}
                  onClick={() => void onAction(c.label)}
                >
                  <span>{c.label}</span>
                  {c.hint && <span className="choice-hint">{c.hint}</span>}
                </button>
              ))}
            </div>

            <form className="action-form" onSubmit={(e) => void handleSubmit(e)}>
              <input
                className="input"
                value={customText}
                onChange={(e) => setCustomText(e.target.value)}
                placeholder={busy ? '剧情推演中...' : `输入你想对${game.characterName}说的话或自由行动...`}
                disabled={busy}
              />
              <button type="submit" className="btn btn-primary" disabled={busy || !customText.trim()}>
                <Send size={15} />
                <span>{busy ? '推演中' : '行动'}</span>
              </button>
            </form>
          </div>
        </div>
      </section>

      {/* Bag & Objective Modal */}
      {showBag && (
        <div className="modal-backdrop" onClick={() => setShowBag(false)}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="serif">随身背包与当前目标</h3>
              <button className="btn btn-sm btn-ghost" onClick={() => setShowBag(false)}>
                <X size={16} />
              </button>
            </div>
            <div className="objective-pill">
              <strong>当前目标</strong>
              <span>{game.objective}</span>
            </div>
            <div className="objective-pill">
              <strong>当前地点 · {currentLoc?.name}</strong>
              <span>{currentLoc?.description}</span>
            </div>
            <div className="inventory-drawer-grid">
              {game.inventory.length === 0 ? (
                <div style={{ fontSize: 13, color: 'var(--muted)' }}>背包里暂时还没有物件。</div>
              ) : (
                game.inventory.map((item) => (
                  <div className="inv-card" key={item.id}>
                    <strong>
                      <span>{item.name}</span>
                      <span style={{ color: 'var(--accent)' }}>×{item.qty}</span>
                    </strong>
                    <p>{item.description}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* History Log Modal */}
      {showHistory && (
        <div className="modal-backdrop" onClick={() => setShowHistory(false)}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="serif">剧情回顾（共 {game.history.length} 回合）</h3>
              <button className="btn btn-sm btn-ghost" onClick={() => setShowHistory(false)}>
                <X size={16} />
              </button>
            </div>
            <div className="history-list">
              {game.history.map((h) => (
                <div className="history-entry" key={`h-${h.turn}-${h.timestamp}`}>
                  <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                    第 {h.turn} 回合 · {h.locationName}
                  </div>
                  {h.playerAction && (
                    <div style={{ color: 'var(--accent)', fontWeight: 600 }}>你：{h.playerAction}</div>
                  )}
                  <div style={{ color: 'var(--muted)' }}>{h.narration}</div>
                  <div>
                    <strong>{h.speaker}：</strong>「{h.speech}」
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </main>
  );
};
