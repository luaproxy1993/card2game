import React from 'react';
import { Plus, Trash2, Upload, X } from 'lucide-react';
import { resizeImageFileToDataUrl } from '../lib/pngCardParser';
import { FEATURED_THEMES, HUD_THEMES } from '../lib/themes';
import type { GamePackage } from '../types';

interface Props {
  open: boolean;
  game: GamePackage;
  onChange: (next: GamePackage) => void;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

export const EditorDrawer: React.FC<Props> = ({ open, game, onChange, onClose, onNotify }) => {
  if (!open) return null;
  const update = (patch: Partial<GamePackage>) => onChange({ ...game, ...patch });

  const handlePortraitUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await resizeImageFileToDataUrl(file, 720, 0.85);
      const nextCast = game.cast.map((c) =>
        c.id === game.activeCastId ? { ...c, bustUrl: dataUrl } : c
      );
      update({ portraitUrl: dataUrl, cast: nextCast, pixverseVideoUrl: undefined });
      onNotify('立绘已替换并立即生效');
    } catch {
      onNotify('立绘读取失败，请换一张图片');
    }
    e.target.value = '';
  };

  return (
    <div className="c2g-drawer-bg" onClick={onClose}>
      <div className="c2g-drawer" onClick={(e) => e.stopPropagation()}>
        <div className="c2g-modal-head">
          <h3>在线修改（即时生效）</h3>
          <button type="button" className="c2g-btn ghost" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div>
          <label className="field-label">游戏标题</label>
          <input
            className="c2g-input"
            value={game.title}
            onChange={(e) => update({ title: e.target.value })}
          />
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <div>
            <label className="field-label">当前角色名</label>
            <input
              className="c2g-input"
              value={game.characterName}
              onChange={(e) =>
                update({
                  characterName: e.target.value,
                  currentSpeaker: e.target.value,
                  cast: game.cast.map((c) =>
                    c.id === game.activeCastId ? { ...c, name: e.target.value } : c
                  ),
                })
              }
            />
          </div>
          <div>
            <label className="field-label">角色身份</label>
            <input
              className="c2g-input"
              value={game.characterRole}
              onChange={(e) =>
                update({
                  characterRole: e.target.value,
                  cast: game.cast.map((c) =>
                    c.id === game.activeCastId ? { ...c, role: e.target.value } : c
                  ),
                })
              }
            />
          </div>
        </div>

        <div>
          <label className="field-label">舞台视觉主题</label>
          <div className="chip-row">
            {FEATURED_THEMES.map((tid) => (
              <button
                key={tid}
                type="button"
                className={`studio-chip ${game.hudTheme === tid ? 'on' : ''}`}
                onClick={() => update({ hudTheme: tid })}
              >
                {HUD_THEMES[tid].name}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="field-label">替换当前角色立绘</label>
          <label className="c2g-btn" style={{ display: 'inline-flex', cursor: 'pointer' }}>
            <Upload size={14} />
            <span>上传新立绘图片</span>
            <input
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={(e) => void handlePortraitUpload(e)}
            />
          </label>
        </div>

        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <span className="field-label" style={{ margin: 0 }}>状态数值</span>
            <button
              type="button"
              className="c2g-btn"
              style={{ padding: '4px 9px', fontSize: 12 }}
              onClick={() =>
                update({
                  stats: [
                    ...game.stats,
                    { id: `s-${Date.now().toString(36)}`, label: '新数值', value: 30, min: 0, max: 100 },
                  ],
                })
              }
            >
              <Plus size={13} /> 添加
            </button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {game.stats.map((s, idx) => (
              <div key={s.id} style={{ display: 'flex', gap: 6 }}>
                <input
                  className="c2g-input"
                  value={s.label}
                  onChange={(e) => {
                    const next = [...game.stats];
                    next[idx] = { ...s, label: e.target.value };
                    update({ stats: next });
                  }}
                />
                <input
                  className="c2g-input"
                  type="number"
                  style={{ width: 84 }}
                  value={s.value}
                  onChange={(e) => {
                    const next = [...game.stats];
                    next[idx] = { ...s, value: Number(e.target.value) || 0 };
                    update({ stats: next });
                  }}
                />
                <button
                  type="button"
                  className="c2g-btn ghost"
                  onClick={() => update({ stats: game.stats.filter((_, i) => i !== idx) })}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <span className="field-label" style={{ margin: 0 }}>可切换地点</span>
            <button
              type="button"
              className="c2g-btn"
              style={{ padding: '4px 9px', fontSize: 12 }}
              onClick={() =>
                update({
                  locations: [
                    ...game.locations,
                    { id: `loc-${Date.now().toString(36)}`, name: '新场景', description: '', atmosphere: '' },
                  ],
                })
              }
            >
              <Plus size={13} /> 添加
            </button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {game.locations.slice(0, 12).map((loc, idx) => (
              <div key={loc.id} style={{ display: 'flex', gap: 6 }}>
                <input
                  className="c2g-input"
                  value={loc.name}
                  onChange={(e) => {
                    const next = [...game.locations];
                    next[idx] = { ...loc, name: e.target.value };
                    update({ locations: next });
                  }}
                />
                {game.locations.length > 1 && (
                  <button
                    type="button"
                    className="c2g-btn ghost"
                    onClick={() => update({ locations: game.locations.filter((_, i) => i !== idx) })}
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        <div>
          <label className="field-label">AI 导演 System Prompt &amp; 角色口吻</label>
          <textarea
            className="c2g-textarea"
            style={{ minHeight: 110 }}
            value={game.systemPrompt}
            onChange={(e) => update({ systemPrompt: e.target.value })}
          />
        </div>
      </div>
    </div>
  );
};
