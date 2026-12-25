import React from 'react';
import type { ApiConfig } from '../types';
import { formatCny, formatUsd, type UsageLedger } from '../lib/usageLedger';

export type SiteTab = 'creator' | 'works' | 'library';

interface Props {
  active: SiteTab | 'studio' | 'play';
  pageLabel?: string;
  worksCount: number;
  apiConfig: ApiConfig;
  isLiveApi: boolean;
  ledger: UsageLedger | null;
  onNavigate: (tab: SiteTab) => void;
  onOpenApi: () => void;
  onOpenLedger: () => void;
}

export const SiteNav: React.FC<Props> = ({
  active,
  pageLabel,
  worksCount,
  apiConfig,
  isLiveApi,
  ledger,
  onNavigate,
  onOpenApi,
  onOpenLedger,
}) => {
  const sponsor = apiConfig.mode === 'sponsor' && Boolean(apiConfig.sponsorProxyUrl.trim());
  const ds = ledger ? ledger.deepseek.remainingCny : 5;
  const px = ledger ? ledger.pixverse.remainingUsd : 5;
  return (
    <header className="topbar site-topbar">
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
        {pageLabel && (
          <>
            <span className="brand-sep" />
            <span className="brand-page">{pageLabel}</span>
          </>
        )}
      </div>

      <nav className="topbar-right site-nav" aria-label="主导航">
        {sponsor && (
          <button
            type="button"
            className="balance-pill"
            onClick={onOpenLedger}
            title="查看真实用量账单"
            aria-label={`剩余体验额度 ${formatCny(ds)} 与 ${formatUsd(px)}，查看真实用量账单`}
          >
            {formatCny(ds)} · {formatUsd(px)}
          </button>
        )}
        <button
          type="button"
          className={`navlink ${active === 'creator' ? 'active' : ''}`}
          onClick={() => onNavigate('creator')}
        >
          <span>开始创作</span>
        </button>
        <button
          type="button"
          className={`navlink ${active === 'works' ? 'active' : ''}`}
          onClick={() => onNavigate('works')}
        >
          <span>我的作品</span>
          {worksCount > 0 && <span className="pill-count">{worksCount}</span>}
        </button>
        <button
          type="button"
          className={`navlink ${active === 'library' ? 'active' : ''}`}
          onClick={() => onNavigate('library')}
        >
          <span>示范游戏</span>
        </button>
        <button type="button" className="navlink" onClick={onOpenApi}>
          <span className={`status-dot ${isLiveApi ? 'live' : ''}`} />
          <span>API 设置</span>
        </button>
      </nav>
    </header>
  );
};
