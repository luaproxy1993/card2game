import React from 'react';
import { Plus, Trash2, Upload, X } from 'lucide-react';
import { resizeImageFileToDataUrl } from '../lib/pngCardParser';
import type { GamePackage, ThemeId } from '../types';

interface Props {
  open: boolean;
  game: GamePackage;
  onChange: (next: GamePackage) => void;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

const THEMES: Array<{ id: ThemeId; label: string }> = [
  { id: 'british-study', label: '英伦书斋' },
  { id: 'midnight-theater', label: '暗夜剧场' },
  { id: 'neon-rain', label: '霓虹雨夜' },
  { id: 'ink-parchment', label: '素雅纸墨' },
];

export const EditorDrawer: React.FC<Props> = ({ open, game, onChange, onClose, onNotify }) => {
  if (!open) return null;

  const update = (patch: Partial<GamePackage>) => onChange({ ...game, ...patch });

  const handlePortraitUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await resizeImageFileToDataUrl(file, 720, 0.85);
      update({ portraitUrl: dataUrl, pixverseVideoUrl: undefined });
      onNotify('立绘已替换并立即生效');
    } catch {
      onNotify('立绘读取失败，请换一张图片');
    }
    e.target.value = '';
  };

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <div className="drawer-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="serif">在线修改（实时生效）</h3>
          <button className="btn btn-sm btn-ghost" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div>
          <label className="field-label">游戏标题</label>
          <input
            className="input"
            value={game.title}
            onChange={(e) => update({ title: e.target.value })}
          />
        </div>

        <div className="config-row">
          <div>
            <label className="field-label">角色名</label>
            <input
              className="input"
              value={game.characterName}
              onChange={(e) =>
                update({ characterName: e.target.value, currentSpeaker: e.target.value })
              }
            />
          </div>
          <div>
            <label className="field-label">身份标签</label>
            <input
              className="input"
              value={game.characterRole}
              onChange={(e) => update({ characterRole: e.target.value })}
            />
          </div>
        </div>

        <div>
          <label className="field-label">视觉主题</label>
          <div className="chip-group">
            {THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`chip ${game.theme === t.id ? 'active' : ''}`}
                onClick={() => update({ theme: t.id })}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="field-label">替换角色立绘</label>
          <label className="btn btn-sm" style={{ display: 'inline-flex' }}>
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
          <label className="field-label">当前旁白（画面与动作）</label>
          <textarea
            className="textarea"
            style={{ minHeight: 74 }}
            value={game.currentNarration}
            onChange={(e) => update({ currentNarration: e.target.value })}
          />
        </div>

        <div>
          <label className="field-label">当前角色台词（自然口语）</label>
          <textarea
            className="textarea"
            style={{ minHeight: 74 }}
            value={game.currentSpeech}
            onChange={(e) => update({ currentSpeech: e.target.value })}
          />
        </div>

        <div>
          <div className="panel-heading" style={{ marginBottom: 6 }}>
            <span className="field-label" style={{ marginBottom: 0 }}>
              HUD 数值条目
            </span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() =>
                update({
                  stats: [
                    ...game.stats,
                    { id: `s-${Date.now().toString(36)}`, label: '新数值', value: 50, min: 0, max: 100 },
                  ],
                })
              }
            >
              <Plus size={13} /> 添加
            </button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {game.stats.map((s, idx) => (
              <div key={s.id} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input
                  className="input"
                  value={s.label}
                  onChange={(e) => {
                    const next = [...game.stats];
                    next[idx] = { ...s, label: e.target.value };
                    update({ stats: next });
                  }}
                />
                <input
                  className="input"
                  type="number"
                  style={{ width: 88 }}
                  value={s.value}
                  onChange={(e) => {
                    const next = [...game.stats];
                    next[idx] = { ...s, value: Number(e.target.value) || 0 };
                    update({ stats: next });
                  }}
                />
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => update({ stats: game.stats.filter((_, i) => i !== idx) })}
                  aria-label="删除数值"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div>
          <div className="panel-heading" style={{ marginBottom: 6 }}>
            <span className="field-label" style={{ marginBottom: 0 }}>
              可切换地点
            </span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() =>
                update({
                  locations: [
                    ...game.locations,
                    {
                      id: `loc-${Date.now().toString(36)}`,
                      name: '新场景',
                      description: '在这里展开新的故事。',
                      atmosphere: '安静',
                    },
                  ],
                })
              }
            >
              <Plus size={13} /> 添加
            </button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {game.locations.map((loc, idx) => (
              <div
                key={loc.id}
                style={{
                  padding: 10,
                  borderRadius: 10,
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    className="input"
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
                      className="btn btn-sm btn-ghost"
                      onClick={() =>
                        update({ locations: game.locations.filter((_, i) => i !== idx) })
                      }
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
                <input
                  className="input"
                  value={loc.description}
                  onChange={(e) => {
                    const next = [...game.locations];
                    next[idx] = { ...loc, description: e.target.value };
                    update({ locations: next });
                  }}
                />
              </div>
            ))}
          </div>
        </div>

        <div>
          <div className="panel-heading" style={{ marginBottom: 6 }}>
            <span className="field-label" style={{ marginBottom: 0 }}>
              背包物品
            </span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() =>
                update({
                  inventory: [
                    ...game.inventory,
                    { id: `inv-${Date.now().toString(36)}`, name: '新物件', description: '物品说明', qty: 1 },
                  ],
                })
              }
            >
              <Plus size={13} /> 添加
            </button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {game.inventory.map((it, idx) => (
              <div key={it.id} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input
                  className="input"
                  value={it.name}
                  onChange={(e) => {
                    const next = [...game.inventory];
                    next[idx] = { ...it, name: e.target.value };
                    update({ inventory: next });
                  }}
                />
                <input
                  className="input"
                  value={it.description}
                  onChange={(e) => {
                    const next = [...game.inventory];
                    next[idx] = { ...it, description: e.target.value };
                    update({ inventory: next });
                  }}
                />
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => update({ inventory: game.inventory.filter((_, i) => i !== idx) })}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div>
          <label className="field-label">AI 导演 System Prompt & 角色口吻规范</label>
          <textarea
            className="textarea"
            style={{ minHeight: 110 }}
            value={game.systemPrompt}
            onChange={(e) => update({ systemPrompt: e.target.value })}
          />
        </div>
      </div>
    </div>
  );
};
