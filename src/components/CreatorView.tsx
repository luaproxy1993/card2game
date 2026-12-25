import React, { useRef, useState } from 'react';
import { ChevronDown, ChevronRight, ChevronUp, Upload, X } from 'lucide-react';
import { parseUploadedCardFile } from '../lib/pngCardParser';
import { FEATURED_THEMES, HUD_THEMES } from '../lib/themes';
import type { GameShellMode, HudThemeId, ImportedCardRaw } from '../types';

interface Props {
  shellMode: GameShellMode;
  hudTheme: HudThemeId;
  onShellModeChange: (m: GameShellMode) => void;
  onHudThemeChange: (t: HudThemeId) => void;
  onCompileRaw: (raw: ImportedCardRaw) => Promise<void>;
  onCompilePrompt: (text: string) => Promise<void>;
  onOpenLibrary: () => void;
  onOpenApi: () => void;
  isLiveApi: boolean;
  compiling: boolean;
  onNotify: (msg: string) => void;
}

const SHELL_MODES: Array<{ id: GameShellMode; label: string }> = [
  { id: 'theater', label: '剧场陪伴' },
  { id: 'adventure', label: '探索冒险' },
  { id: 'raising', label: '数值养成' },
];

export const CreatorView: React.FC<Props> = ({
  shellMode,
  hudTheme,
  onShellModeChange,
  onHudThemeChange,
  onCompileRaw,
  onCompilePrompt,
  onOpenLibrary,
  onOpenApi,
  isLiveApi,
  compiling,
  onNotify,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [importedCard, setImportedCard] = useState<ImportedCardRaw | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [promptText, setPromptText] = useState('');
  const [advOpen, setAdvOpen] = useState(false);

  const handleFile = async (file: File) => {
    try {
      const parsed = await parseUploadedCardFile(file);
      setImportedCard(parsed);
      onNotify(`已解析「${parsed.name}」，点下方按钮即可开玩`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '文件解析失败');
    }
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
            <ChevronRight size={14} />
          </button>
        </div>
      </header>

      <div className="scroll">
        <div className="column">
          <section className="hero">
            <p className="eyebrow">DRAG &amp; DROP STUDIO</p>
            <h1>
              拖进角色卡，
              <br />
              打开就能玩。
            </h1>
            <p className="lede">
              把 SillyTavern PNG/JSON 角色卡或文游指令，一键做成带立绘、场景、存档与单文件分享的完整网页游戏。
            </p>

            <div
              className={`drop ${dragging ? 'hot' : ''}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={async (e) => {
                e.preventDefault();
                setDragging(false);
                const f = e.dataTransfer.files?.[0];
                if (f) await handleFile(f);
              }}
              onClick={() => fileRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') fileRef.current?.click();
              }}
            >
              <input
                ref={fileRef}
                type="file"
                accept=".png,.json,image/png,application/json"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleFile(f);
                  e.target.value = '';
                }}
              />
              <div className="drop-mark">
                <Upload size={22} />
              </div>
              <div className="drop-title">将文件拖放到这里</div>
              <div className="drop-sub">或从本地设备选择</div>
              <button
                type="button"
                className="btn primary"
                onClick={(e) => {
                  e.stopPropagation();
                  fileRef.current?.click();
                }}
              >
                选择文件
              </button>
              <div className="formats">
                SillyTavern PNG / JSON · 轻前端卡 · 文游指令 · 小红书粘贴
              </div>
            </div>

            {importedCard && (
              <div className="imported-banner">
                {importedCard.portraitDataUrl && (
                  <img src={importedCard.portraitDataUrl} alt={importedCard.name} />
                )}
                <div className="imported-banner-meta">
                  <strong>{importedCard.name}</strong>
                  <span>{importedCard.scenario || importedCard.description || '已解析角色卡'}</span>
                </div>
                <button
                  type="button"
                  className="btn primary"
                  disabled={compiling}
                  onClick={() => void onCompileRaw(importedCard)}
                >
                  {compiling ? '生成中...' : '立即开玩'}
                </button>
                <button
                  type="button"
                  className="btn quiet"
                  onClick={() => setImportedCard(null)}
                  aria-label="移除"
                >
                  <X size={16} />
                </button>
              </div>
            )}

            <button
              type="button"
              className="textlink"
              onClick={() => setPasteOpen((v) => !v)}
            >
              或粘贴小红书 / 文游指令
            </button>

            {pasteOpen && (
              <div className="paste-box">
                <textarea
                  placeholder="直接粘贴文游指令、角色设定或世界观，例如：主角沈知遥，雨夜旧书店老板……"
                  value={promptText}
                  onChange={(e) => setPromptText(e.target.value)}
                />
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <button
                    type="button"
                    className="btn secondary"
                    onClick={() => setPasteOpen(false)}
                  >
                    收起
                  </button>
                  <button
                    type="button"
                    className="btn primary"
                    disabled={compiling || !promptText.trim()}
                    onClick={() => void onCompilePrompt(promptText)}
                  >
                    {compiling ? '生成中...' : '生成并开玩'}
                  </button>
                </div>
              </div>
            )}

            <div className="divider" />

            <button
              type="button"
              className="adv-toggle"
              onClick={() => setAdvOpen((v) => !v)}
            >
              <span>高级选项</span>
              {advOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            </button>

            {advOpen && (
              <div className="adv-panel">
                <div>
                  <span className="field-label">玩法壳模式</span>
                  <div className="chip-row">
                    {SHELL_MODES.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        className={`studio-chip ${shellMode === m.id ? 'on' : ''}`}
                        onClick={() => onShellModeChange(m.id)}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <span className="field-label">舞台视觉主题</span>
                  <div className="chip-row">
                    {FEATURED_THEMES.map((tid) => (
                      <button
                        key={tid}
                        type="button"
                        className={`studio-chip ${hudTheme === tid ? 'on' : ''}`}
                        onClick={() => onHudThemeChange(tid)}
                      >
                        {HUD_THEMES[tid].name} · {HUD_THEMES[tid].zhName}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
