import React from 'react';
import { ChevronLeft } from 'lucide-react';
import { resolveHudTheme } from '../lib/themes';
import type { GamePackage } from '../types';

interface Props {
  games: GamePackage[];
  loading: boolean;
  isLiveApi: boolean;
  onPlay: (game: GamePackage) => void;
  onExportHtml: (game: GamePackage) => void;
  onCopyLink: (game: GamePackage) => void;
  onOpenStudio: (game: GamePackage) => void;
  onBackToCreator: () => void;
  onOpenApi: () => void;
  nav?: React.ReactNode;
}

export const LibraryView: React.FC<Props> = ({
  games,
  loading,
  isLiveApi,
  onPlay,
  onExportHtml,
  onCopyLink,
  onOpenStudio,
  onBackToCreator,
  onOpenApi,
  nav,
}) => {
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
            <p>示范作品可直接试玩、进入线上后台拆解修改、多槽位存档或导出单文件 HTML；游玩进度会自动保存在本机。</p>
          </div>

          <section className="section">
            <div className="section-title">
              <span>SHOWCASE GAMES</span>
              <span>{games.length}</span>
            </div>

            <div className="list">
              {loading && games.length === 0 ? (
                <div style={{ padding: 24, textAlign: 'center', color: '#5c4d45', fontSize: 13.5 }}>
                  正在加载示范游戏...
                </div>
              ) : (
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
                          <h3>{g.title}</h3>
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
                })
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
