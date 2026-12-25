import React, { useState } from 'react';
import { Check, KeyRound, ShieldCheck, Sparkles, WifiOff, X } from 'lucide-react';
import type { ApiConfig, ApiMode } from '../types';

interface Props {
  open: boolean;
  config: ApiConfig;
  onSave: (next: ApiConfig) => void;
  onClose: () => void;
}

const PRESETS = [
  { label: 'DeepSeek 官方', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat' },
  { label: '硅基流动', baseUrl: 'https://api.siliconflow.cn/v1', model: 'deepseek-ai/DeepSeek-V3' },
  { label: 'OpenAI 兼容', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
];

export const ApiSettingsModal: React.FC<Props> = ({ open, config, onSave, onClose }) => {
  const [draft, setDraft] = useState<ApiConfig>(config);

  React.useEffect(() => {
    if (open) setDraft(config);
  }, [open, config]);

  if (!open) return null;

  const setMode = (mode: ApiMode) => setDraft((d) => ({ ...d, mode }));

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="serif">AI 导演与宴请四方设置</h3>
          <button className="btn btn-sm btn-ghost" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="tab-bar">
          <button
            type="button"
            className={`tab-btn ${draft.mode === 'sponsor' ? 'active' : ''}`}
            onClick={() => setMode('sponsor')}
          >
            作者请客（代理）
          </button>
          <button
            type="button"
            className={`tab-btn ${draft.mode === 'byok' ? 'active' : ''}`}
            onClick={() => setMode('byok')}
          >
            填自己的 Key
          </button>
          <button
            type="button"
            className={`tab-btn ${draft.mode === 'offline' ? 'active' : ''}`}
            onClick={() => setMode('offline')}
          >
            离线体验模式
          </button>
        </div>

        {draft.mode === 'sponsor' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div
              style={{
                padding: 12,
                borderRadius: 12,
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border)',
                fontSize: 13,
                color: 'var(--muted)',
                lineHeight: 1.55,
              }}
            >
              <strong style={{ color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                <Sparkles size={15} /> 作者请客（Cloudflare Worker 安全代理）
              </strong>
              API Key 绝不写进前端代码。填入已部署的 Worker 地址后，访客免填 Key 就能同时体验 DeepSeek 实时演算与按需 PixVerse 动态画面，并受单 IP 每日限流保护。
            </div>

            <div>
              <label className="field-label">Sponsor Proxy URL</label>
              <input
                className="input"
                placeholder="https://card2game-proxy.<your-subdomain>.workers.dev"
                value={draft.sponsorProxyUrl}
                onChange={(e) => setDraft({ ...draft, sponsorProxyUrl: e.target.value })}
              />
            </div>

            <div style={{ fontSize: 12, color: 'var(--muted)' }}>
              状态：
              {draft.sponsorProxyUrl.trim() ? (
                <span style={{ color: 'var(--positive)', fontWeight: 600 }}> 已配置代理地址</span>
              ) : (
                <span> 尚未填写（留空时自动回退离线引擎，不中断游玩）</span>
              )}
            </div>
          </div>
        )}

        {draft.mode === 'byok' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  className="chip"
                  onClick={() => setDraft({ ...draft, baseUrl: p.baseUrl, model: p.model })}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div>
              <label className="field-label">Base URL（OpenAI 兼容）</label>
              <input
                className="input"
                value={draft.baseUrl}
                onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
                placeholder="https://api.deepseek.com"
              />
            </div>

            <div>
              <label className="field-label">Model</label>
              <input
                className="input"
                value={draft.model}
                onChange={(e) => setDraft({ ...draft, model: e.target.value })}
                placeholder="deepseek-chat"
              />
            </div>

            <div>
              <label className="field-label">
                <KeyRound size={12} style={{ marginRight: 4, verticalAlign: -1 }} />
                你的 API Key（仅保存在当前浏览器 localStorage，不上传任何服务器）
              </label>
              <input
                className="input"
                type="password"
                value={draft.apiKey}
                onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
                placeholder="sk-..."
              />
            </div>
          </div>
        )}

        {draft.mode === 'offline' && (
          <div
            style={{
              padding: 14,
              borderRadius: 12,
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border)',
              fontSize: 13,
              color: 'var(--muted)',
              lineHeight: 1.6,
            }}
          >
            <strong style={{ color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
              <WifiOff size={15} /> 零门槛离线体验模式
            </strong>
            无需任何 API Key 或网络代理，直接用本地规则引擎试玩 3 张内置示范卡或你拖入的任意角色卡。随时可以切回「作者请客」或「填自己的 Key」解锁无限自由剧情。
          </div>
        )}

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            marginTop: 4,
          }}
        >
          <span style={{ fontSize: 11, color: 'var(--muted)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <ShieldCheck size={14} /> 开源纯前端 · Key 零泄露
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn" onClick={onClose}>
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                onSave(draft);
                onClose();
              }}
            >
              <Check size={15} />
              <span>保存设置</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
