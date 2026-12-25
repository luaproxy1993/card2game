import React, { useRef, useState } from 'react';
import { Download, FolderOpen, Save, Trash2, Upload, X } from 'lucide-react';
import { downloadTextFile } from '../lib/storage';
import type { GamePackage, SaveSlot } from '../types';

interface Props {
  open: boolean;
  game: GamePackage;
  slots: SaveSlot[];
  onSaveNew: (customName: string) => void;
  onOverwrite: (slotId: string) => void;
  onLoadSlot: (slot: SaveSlot) => void;
  onDeleteSlot: (slotId: string) => void;
  onImportJson: (pkg: GamePackage) => void;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

export const SaveManagerModal: React.FC<Props> = ({
  open,
  game,
  slots,
  onSaveNew,
  onOverwrite,
  onLoadSlot,
  onDeleteSlot,
  onImportJson,
  onClose,
  onNotify,
}) => {
  const [slotName, setSlotName] = useState('');
  const importRef = useRef<HTMLInputElement | null>(null);
  if (!open) return null;

  const handleExportJson = () => {
    const filename = `${game.title.replace(/[^\w\u4e00-\u9fa5-]+/g, '_')}_turn${game.turn}.json`;
    downloadTextFile(filename, JSON.stringify(game, null, 2), 'application/json');
    onNotify('已导出完整游戏与存档 JSON');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const parsed = JSON.parse(await f.text()) as Record<string, unknown>;
      const pkg = (parsed.snapshot || parsed) as GamePackage;
      if (!pkg || !pkg.locations) throw new Error('不是有效的 Card2Game 存档 JSON');
      onImportJson(pkg);
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '导入失败');
    }
    e.target.value = '';
  };

  return (
    <div className="c2g-modal-bg" onClick={onClose}>
      <div className="c2g-modal" onClick={(e) => e.stopPropagation()}>
        <div className="c2g-modal-head">
          <h3>多槽位存档管理</h3>
          <button type="button" className="c2g-btn ghost" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <input
            className="c2g-input"
            placeholder={`存档名（默认：${game.title} · 回合 ${game.turn}）`}
            value={slotName}
            onChange={(e) => setSlotName(e.target.value)}
          />
          <button
            type="button"
            className="c2g-btn primary"
            onClick={() => {
              onSaveNew(slotName);
              setSlotName('');
            }}
          >
            <Save size={14} /> 新建存档
          </button>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="c2g-btn" onClick={handleExportJson}>
            <Download size={14} /> 导出整局 .json
          </button>
          <button type="button" className="c2g-btn" onClick={() => importRef.current?.click()}>
            <Upload size={14} /> 导入 .json 存档
          </button>
          <input
            ref={importRef}
            type="file"
            accept=".json,application/json"
            style={{ display: 'none' }}
            onChange={(e) => void handleImportFile(e)}
          />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {slots.length === 0 ? (
            <div style={{ fontSize: 13, color: '#5c4d45' }}>暂无本地存档，点击「新建存档」保存当前进度。</div>
          ) : (
            slots.map((s) => (
              <div className="c2g-slot" key={s.id}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <strong style={{ display: 'block', fontSize: 14 }}>{s.name}</strong>
                  <span style={{ display: 'block', fontSize: 12, color: '#5c4d45' }}>
                    回合 {s.turn} · {s.locationName} · {s.statSummary}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: 5, flexShrink: 0 }}>
                  <button
                    type="button"
                    className="c2g-btn primary"
                    style={{ padding: '5px 10px', fontSize: 12 }}
                    onClick={() => {
                      onLoadSlot(s);
                      onClose();
                    }}
                  >
                    <FolderOpen size={13} /> 读取
                  </button>
                  <button
                    type="button"
                    className="c2g-btn"
                    style={{ padding: '5px 9px', fontSize: 12 }}
                    onClick={() => onOverwrite(s.id)}
                  >
                    覆盖
                  </button>
                  <button
                    type="button"
                    className="c2g-btn ghost"
                    style={{ padding: '5px 6px' }}
                    onClick={() => onDeleteSlot(s.id)}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
