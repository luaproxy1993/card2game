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
      if (!pkg || !pkg.locations || !pkg.stats) {
        throw new Error('不是有效的 Card2Game 存档 JSON');
      }
      onImportJson(pkg);
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '导入失败');
    }
    e.target.value = '';
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="serif">多槽位存档管理</h3>
          <button className="btn btn-sm btn-ghost" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <input
            className="input"
            placeholder={`存档备注（默认：${game.title} · 回合 ${game.turn}）`}
            value={slotName}
            onChange={(e) => setSlotName(e.target.value)}
          />
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              onSaveNew(slotName);
              setSlotName('');
            }}
          >
            <Save size={15} />
            <span>新建存档</span>
          </button>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-sm" onClick={handleExportJson}>
            <Download size={14} />
            <span>导出整局 .json</span>
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => importRef.current?.click()}
          >
            <Upload size={14} />
            <span>导入 .json 存档</span>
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
            <div style={{ fontSize: 13, color: 'var(--muted)', padding: '12px 0' }}>
              还没有本地存档，点上方「新建存档」即可随时保存当前进度。
            </div>
          ) : (
            slots.map((s) => (
              <div className="slot-item" key={s.id}>
                <div className="slot-info">
                  <strong>{s.name}</strong>
                  <span>
                    回合 {s.turn} · {s.locationName} · {s.statSummary}
                  </span>
                  <span>{new Date(s.savedAt).toLocaleString('zh-CN')}</span>
                </div>
                <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => {
                      onLoadSlot(s);
                      onClose();
                    }}
                  >
                    <FolderOpen size={13} /> 读取
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => onOverwrite(s.id)}
                  >
                    覆盖
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => onDeleteSlot(s.id)}
                    aria-label="删除存档"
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
