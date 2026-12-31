import React, { useMemo, useState } from 'react';
import { ChevronLeft, ExternalLink } from 'lucide-react';
import { resolveHudTheme } from '../lib/themes';
import type { ExternalDemo } from '../lib/externalDemos';
import type { GamePackage } from '../types';

type ShowcaseFilter = 'all' | 'text' | 'demo';

interface Props {
  games: GamePackage[];
  externalDemos?: ExternalDemo[];
  loading: boolean;
  isLiveApi: boolean;
  onPlay: (game: GamePackage) => void;
  onPlayExternal?: (demo: ExternalDemo) => void;
  onExportHtml: (game: GamePackage) => void;
  onCopyLink: (game: GamePackage) => void;
  onOpenStudio: (game: GamePackage) => void;
  onBackToCreator: () => void;
  onOpenApi: () => void;
  nav?: React.ReactNode;
}

export const LibraryView: React.FC<Props> = ({
  games,
  externalDemos = [],
  loading,
  isLiveApi,
  onPlay,
  onPlayExternal,
  onExportHtml,
  onCopyLink,
  onOpenStudio,
  onBackToCreator,
  onOpenApi,
  nav,
}) => {
  const [filter, setFilter] = useState<ShowcaseFilter>('all');
  const showText = filter !== 'demo';
  const showDemos = filter !== 'text';
  const total = games.length + externalDemos.length;
  const visibleCount = (showText ? games.length : 0) + (showDemos ? externalDemos.length : 0);

  const filters = useMemo(
    () =>
      [
        { id: 'all' as const, label: '全部', count: total },
        { id: 'text' as const, label: '文字角色卡', count: games.length },
        { id: 'demo' as const, label: '非标玩法 Demo', count: externalDemos.length },
      ],
    [total, games.length, externalDemos.length]
  );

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
            <span className="brand-page">示范游戏</span>
          </div>
  
          <div className="topbar-right">
            <button type="button" className="navlink" onClick={onOpenApi}>
              <span className={`status-dot ${isLiveApi ? 'live' : ''}`} />
              <span>API 设置</span>
            </button>
            <button type="button" className="navlink" onClick={onBackToCreator}>
              <ChevronLeft size={14} />
              <span>Creator</span>
            </button>
          </div>
        </header>
      )}

      <div className="scroll">
        <div className="column">
          <div className="library-head">
            <h1>示范游戏</h1>
            <p>文字角色卡示范可直接试玩、进入线上后台拆解修改、多槽位存档或导出单文件 HTML；非标玩法 Demo 会在站内直接打开试玩。游玩进度会自动保存在本机。</p>
          </div>

          {externalDemos.length > 0 && (
            <div className="showcase-filters" role="tablist" aria-label="示范游戏分类">
              {filters.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  role="tab"
                  aria-selected={filter === f.id}
                  className={`showcase-filter ${filter === f.id ? 'active' : ''}`}
                  onClick={() => setFilter(f.id)}
                >
                  {f.label}
                  <span className="showcase-filter-count">{f.count}</span>
                </button>
              ))}
            </div>
          )}

          <section className="section">
            <div className="section-title">
              <span>SHOWCASE GAMES</span>
              <span>{visibleCount}</span>
            </div>

            <div className="list">
              {loading && games.length === 0 ? (
                <div style={{ padding: 24, textAlign: 'center', color: '#5c4d45', fontSize: 13.5 }}>
                  正在加载示范游戏...
                </div>
              ) : (
                <>
                  {showText &&
                    games.map((g) => {
                      const theme = resolveHudTheme(g.hudTheme);
                      return (
                        <article className="item" key={g.id}>
                          <div className="item-main">
                            <img
                              className="cover"
                              src={g.coverUrl || g.backdropUrl || g.portraitUrl}
                              alt={g.title}
                              loading="lazy"
                            />
                            <div className="item-text">
                              <div className="item-title-row">
                                <h3>{g.title}</h3>
                                <span className="cat-badge cat-text">文字角色卡</span>
                              </div>
                              <p className="meta">
                                {g.sourceLabel} · {theme.name} · {g.locations.length} 场景 · {g.cast.length} 角色
                              </p>
                            </div>
                          </div>

                          <div className="item-actions">
                            <button
                              type="button"
                              className="btn primary"
                              onClick={() => onPlay(g)}
                            >
                              Play
                            </button>
                            <button
                              type="button"
                              className="btn secondary"
                              onClick={() => onOpenStudio(g)}
                            >
                              后台修改
                            </button>
                            <button
                              type="button"
                              className="btn secondary"
                              onClick={() => onCopyLink(g)}
                            >
                              复制链接
                            </button>
                            <button
                              type="button"
                              className="btn secondary"
                              onClick={() => onExportHtml(g)}
                            >
                              导出 HTML
                            </button>
                          </div>
                        </article>
                      );
                    })}

                  {showDemos &&
                    externalDemos.map((d) => (
                      <article className="item item-external" key={d.id} data-demo-id={d.id}>
                        <div
                          className="item-main item-main-clickable"
                          role="button"
                          tabIndex={0}
                          onClick={() => onPlayExternal?.(d)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              onPlayExternal?.(d);
                            }
                          }}
                        >
                          <img className="cover cover-demo" src={d.coverUrl} alt={d.title} loading="lazy" />
                          <div className="item-text">
                            <div className="item-title-row">
                              <h3>{d.title}</h3>
                              <span className="cat-badge cat-demo">{d.category}</span>
                            </div>
                            <p className="meta">{d.description}</p>
                          </div>
                        </div>

                        <div className="item-actions">
                          <button type="button" className="btn primary" onClick={() => onPlayExternal?.(d)}>
                            Play
                          </button>
                          <a className="btn secondary btn-link" href={d.url} target="_blank" rel="noopener noreferrer">
                            <ExternalLink size={13} />
                            <span>新窗口打开</span>
                          </a>
                        </div>
                      </article>
                    ))}
                </>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
