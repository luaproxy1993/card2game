import React, { useRef } from 'react';
import { Download, Pencil, Play, Plus, Trash2, Upload } from 'lucide-react';
import type { LocalWork, PlaySaveState } from '../lib/localDb';

interface Props {
  nav: React.ReactNode;
  works: LocalWork[];
  saves: Record<string, PlaySaveState>;
  loading: boolean;
  onContinue: (work: LocalWork) => void;
  onEdit: (work: LocalWork) => void;
  onExport: (work: LocalWork) => void;
  onDelete: (work: LocalWork) => void;
  onImportFile: (file: File) => void;
  onCreateNew: () => void;
}

const SHELL_LABEL: Record<string, string> = {
  theater: '剧情对话',
  adventure: '探索解谜',
  raising: '养成日程',
};

function formatTime(ts?: number): string {
  if (!ts) return '—';
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const MyWorksView: React.FC<Props> = ({
  nav,
  works,
  saves,
  loading,
  onContinue,
  onEdit,
  onExport,
  onDelete,
  onImportFile,
  onCreateNew,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <div className="studio">
      {nav}
      <div className="scroll">
        <div className="column works-column">
          <div className="library-head works-head">
            <div>
              <h1>我的作品</h1>
              <p>你创作或导入的游戏和游玩进度只保存在这台设备的浏览器里，可随时导出 .c2g.json 轻存档备份。</p>
            </div>
            <div className="works-head-actions">
              <input
                ref={fileRef}
                type="file"
                accept=".json,.c2g.json,application/json"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onImportFile(f);
                  e.target.value = '';
                }}
              />
              <button type="button" className="btn secondary" onClick={() => fileRef.current?.click()}>
                <Upload size={14} /> 导入存档 (.c2g.json)
              </button>
              <button type="button" className="btn primary" onClick={onCreateNew}>
                <Plus size={14} /> 新建作品
              </button>
            </div>
          </div>

          {loading ? (
            <div className="works-empty">正在读取本地作品…</div>
          ) : works.length === 0 ? (
            <div className="works-empty">
              <p>这里还没有作品。</p>
              <p>
                去「开始创作」拖一张角色卡或贴一段设定，或者
                <button type="button" className="linklike" onClick={() => fileRef.current?.click()}>
                  导入存档
                </button>
                。
              </p>
            </div>
          ) : (
            <div className="works-grid">
              {works.map((w) => {
                const g = w.game;
                const save = saves[w.id];
                const turns = save?.turnCount ?? 0;
                return (
                  <article className="work-card" key={w.id} data-work-id={w.id}>
                    <button type="button" className="work-cover" onClick={() => onContinue(w)} aria-label={`游玩《${g.title}》`}>
                      <img src={g.coverUrl || g.backdropUrl || g.portraitUrl} alt={g.title} loading="lazy" />
                    </button>
                    <div className="work-body">
                      <h3 title={g.title}>{g.title}</h3>
                      <p className="meta">
                        {SHELL_LABEL[g.shellMode] || '剧情对话'} · {save ? `已玩 ${turns} 回合` : '尚未开始'}
                      </p>
                      <p className="meta subtle">
                        {w.lastPlayedAt ? `上次游玩 ${formatTime(w.lastPlayedAt)}` : `更新于 ${formatTime(w.updatedAt)}`}
                      </p>
                      <div className="work-actions">
                        <button type="button" className="btn primary" onClick={() => onContinue(w)}>
                          <Play size={13} /> {save && turns > 0 ? '继续游玩' : '开始游玩'}
                        </button>
                        <button type="button" className="btn secondary" onClick={() => onEdit(w)}>
                          <Pencil size={13} /> 编辑
                        </button>
                        <button type="button" className="btn secondary" onClick={() => onExport(w)}>
                          <Download size={13} /> 导出存档
                        </button>
                        <button type="button" className="btn secondary danger" onClick={() => onDelete(w)}>
                          <Trash2 size={13} /> 删除
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
