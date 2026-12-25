import React, { useEffect, useState } from 'react';
import { Check, ShieldCheck, X } from 'lucide-react';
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
  useEffect(() => {
    if (open) setDraft(config);
  }, [open, config]);

  if (!open) return null;
  const setMode = (mode: ApiMode) => setDraft((d) => ({ ...d, mode }));

  return (
    <div className="c2g-modal-bg" onClick={onClose}>
      <div className="c2g-modal" onClick={(e) => e.stopPropagation()}>
        <div className="c2g-modal-head">
          <h3>API 与作者请客设置</h3>
          <button type="button" className="c2g-btn ghost" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="c2g-tabs">
          <button
            type="button"
            className={`c2g-tab ${draft.mode === 'sponsor' ? 'active' : ''}`}
            onClick={() => setMode('sponsor')}
          >
            作者请客（代理）
          </button>
          <button
            type="button"
            className={`c2g-tab ${draft.mode === 'byok' ? 'active' : ''}`}
            onClick={() => setMode('byok')}
          >
            填自己的 Key
          </button>
          <button
            type="button"
            className={`c2g-tab ${draft.mode === 'offline' ? 'active' : ''}`}
            onClick={() => setMode('offline')}
          >
            离线示范模式
          </button>
        </div>

        {draft.mode === 'sponsor' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontSize: 12.5, color: '#5c4d45', lineHeight: 1.55 }}>
              填入已部署的 Cloudflare Worker 安全代理地址（仓库 <code>worker/</code> 目录含三步部署指南），即可免 Key 体验 DeepSeek 实时剧情 + 按需 PixVerse 动态画面。
            </div>
            <div>
              <label className="field-label">Sponsor Proxy URL</label>
              <input
                className="c2g-input"
                placeholder="https://card2game-sponsor-proxy.<your-subdomain>.workers.dev"
                value={draft.sponsorProxyUrl}
                onChange={(e) => setDraft({ ...draft, sponsorProxyUrl: e.target.value })}
              />
            </div>
          </div>
        )}

        {draft.mode === 'byok' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="chip-row">
              {PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  className="studio-chip"
                  onClick={() => setDraft({ ...draft, baseUrl: p.baseUrl, model: p.model })}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <div>
              <label className="field-label">Base URL</label>
              <input
                className="c2g-input"
                value={draft.baseUrl}
                onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
              />
            </div>
            <div>
              <label className="field-label">Model</label>
              <input
                className="c2g-input"
                value={draft.model}
                onChange={(e) => setDraft({ ...draft, model: e.target.value })}
              />
            </div>
            <div>
              <label className="field-label">API Key（仅存本机浏览器 localStorage）</label>
              <input
                className="c2g-input"
                type="password"
                placeholder="sk-..."
                value={draft.apiKey}
                onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
              />
            </div>
          </div>
        )}

        {draft.mode === 'offline' && (
          <div style={{ fontSize: 13, color: '#5c4d45', lineHeight: 1.6 }}>
            无需填写任何 API Key，直接畅玩示范游戏全部示范作品或导入角色卡体验完整交互流程。
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
          <span style={{ fontSize: 11.5, color: '#5c4d45', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <ShieldCheck size={14} /> 纯前端 · Key 零泄露
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="c2g-btn" onClick={onClose}>
              取消
            </button>
            <button
              type="button"
              className="c2g-btn primary"
              onClick={() => {
                onSave(draft);
                onClose();
              }}
            >
              <Check size={14} /> 保存
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
