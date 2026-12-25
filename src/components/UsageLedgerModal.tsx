import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { fetchUsageLedger, formatCny, formatUsd, type UsageLedger } from '../lib/usageLedger';

interface Props {
  open: boolean;
  proxyUrl: string;
  ledger: UsageLedger | null;
  onLedger: (ledger: UsageLedger) => void;
  onOpenApi: () => void;
  onOpenCli: () => void;
  onClose: () => void;
}

function fmtTs(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const UsageLedgerModal: React.FC<Props> = ({
  open,
  proxyUrl,
  ledger,
  onLedger,
  onOpenApi,
  onOpenCli,
  onClose,
}) => {
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!open) return;
    setLoading(true);
    void fetchUsageLedger(proxyUrl)
      .then((l) => {
        if (l) onLedger(l);
      })
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, proxyUrl]);

  if (!open) return null;
  const ds = ledger?.deepseek;
  const px = ledger?.pixverse;
  const recent = ledger?.recent || [];

  return (
    <div className="c2g-modal-bg" onClick={onClose}>
      <div className="c2g-modal ledger-modal" role="dialog" aria-label="真实用量账单" onClick={(e) => e.stopPropagation()}>
        <div className="c2g-modal-head">
          <h3>真实用量账单</h3>
          <button type="button" className="c2g-btn ghost" onClick={onClose} aria-label="关闭">
            <X size={16} />
          </button>
        </div>

        <div className="ledger-grid">
          <section className="ledger-card">
            <div className="ledger-card-title">DeepSeek 剧情 / 编译</div>
            <div className="ledger-remain">{formatCny(ds?.remainingCny ?? 5)}</div>
            <div className="ledger-sub">剩余 · 体验额度 {formatCny(ds?.budgetCny ?? 5)}</div>
            <dl className="ledger-dl">
              <div><dt>已用</dt><dd>{`¥${(ds?.spentCny ?? 0).toFixed(4)}`}</dd></div>
              <div><dt>调用次数</dt><dd>{ds?.calls ?? 0}</dd></div>
              <div><dt>输入 tokens</dt><dd>{(ds?.promptTokens ?? 0).toLocaleString()}</dd></div>
              <div><dt>输出 tokens</dt><dd>{(ds?.completionTokens ?? 0).toLocaleString()}</dd></div>
            </dl>
          </section>
          <section className="ledger-card">
            <div className="ledger-card-title">PixVerse 动态画面</div>
            <div className="ledger-remain">{formatUsd(px?.remainingUsd ?? 5)}</div>
            <div className="ledger-sub">剩余 · 体验额度 {formatUsd(px?.budgetUsd ?? 5)}</div>
            <dl className="ledger-dl">
              <div><dt>已用</dt><dd>{`$${(px?.spentUsd ?? 0).toFixed(2)}`}</dd></div>
              <div><dt>生成次数</dt><dd>{px?.calls ?? 0}</dd></div>
            </dl>
          </section>
        </div>

        <div className="ledger-recent">
          <div className="ledger-recent-title">最近扣费记录 {loading ? '· 刷新中…' : ''}</div>
          {recent.length === 0 ? (
            <div className="ledger-empty">还没有用量记录。</div>
          ) : (
            <ul>
              {recent.map((r, i) => (
                <li key={`${r.ts}-${i}`}>
                  <span className="ledger-time">{fmtTs(r.ts)}</span>
                  <span className="ledger-desc">
                    {r.service === 'deepseek'
                      ? `DeepSeek · 输入 ${r.promptTokens ?? 0} / 输出 ${r.completionTokens ?? 0} tokens${r.estimated ? '（估算）' : ''}`
                      : `PixVerse · ${r.kind === 'image' ? '图片' : '视频'}生成`}
                  </span>
                  <span className="ledger-cost">
                    {r.service === 'deepseek' ? `-¥${(r.costCny ?? 0).toFixed(4)}` : `-$${(r.costUsd ?? 0).toFixed(2)}`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="ledger-foot">
          按接口实际返回的用量计费，记录只对应这台设备。
          <button type="button" className="linklike" onClick={onOpenApi}>填自己的 API Key</button>
          <span>·</span>
          <button type="button" className="linklike" onClick={onOpenCli}>本地 CLI 说明</button>
        </div>
      </div>
    </div>
  );
};
