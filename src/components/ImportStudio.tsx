import React, { useRef, useState } from 'react';
import {
  FileJson,
  Film,
  FolderArchive,
  Play,
  Share2,
  Sliders,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { DEMO_GAMES } from '../data/demoGames';
import { parseUploadedCardFile } from '../lib/pngCardParser';
import type { GamePackage, GameShellMode, ImportedCardRaw, ThemeId } from '../types';

interface Props {
  shellMode: GameShellMode;
  theme: ThemeId;
  onShellModeChange: (m: GameShellMode) => void;
  onThemeChange: (t: ThemeId) => void;
  onCompileRaw: (raw: ImportedCardRaw) => Promise<void>;
  onCompilePrompt: (text: string) => Promise<void>;
  onPlayDemo: (demo: GamePackage) => void;
  compiling: boolean;
  onNotify: (msg: string) => void;
}

const SHELL_MODES: Array<{ id: GameShellMode; label: string; desc: string }> = [
  { id: 'theater', label: '剧场陪伴', desc: '重情绪张力与自然口语互动' },
  { id: 'adventure', label: '探索冒险', desc: '重线索搜集、场景切换与悬疑推进' },
  { id: 'raising', label: '数值养成', desc: '重筹码、声望、好感与阶段博弈' },
];

const THEMES: Array<{ id: ThemeId; label: string }> = [
  { id: 'british-study', label: '英伦书斋' },
  { id: 'midnight-theater', label: '暗夜剧场' },
  { id: 'neon-rain', label: '霓虹雨夜' },
  { id: 'ink-parchment', label: '素雅纸墨' },
];

export const ImportStudio: React.FC<Props> = ({
  shellMode,
  theme,
  onShellModeChange,
  onThemeChange,
  onCompileRaw,
  onCompilePrompt,
  onPlayDemo,
  compiling,
  onNotify,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [importedCard, setImportedCard] = useState<ImportedCardRaw | null>(null);
  const [promptText, setPromptText] = useState('');

  const handleFile = async (file: File) => {
    try {
      const parsed = await parseUploadedCardFile(file);
      setImportedCard(parsed);
      onNotify(`已解析角色卡「${parsed.name}」，点击下方按钮即可开玩！`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '文件解析失败');
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) await handleFile(file);
  };

  const handleLaunch = async () => {
    if (importedCard) {
      await onCompileRaw(importedCard);
      return;
    }
    if (promptText.trim()) {
      await onCompilePrompt(promptText);
      return;
    }
    onNotify('请先拖入角色卡 PNG/JSON，或者粘贴一段文游设定指令。');
  };

  return (
    <main className="studio-container">
      <section className="studio-hero">
        <div className="eyebrow">
          <Sparkles size={14} />
          <span>OPEN-SOURCE · CHARACTER CARD TO PLAYABLE WEB GAME</span>
        </div>
        <h1 className="serif">
          把角色卡和文游指令丢进来，
          <br />
          直接变成能玩、能改、能发给朋友的完整游戏
        </h1>
        <p>
          支持拖入 SillyTavern PNG/JSON 角色卡（自动解出立绘与世界书）或粘贴任意文游设定。内置三张免 Key 示范卡，打开就能直接开玩，还可一键导出单文件 HTML 离线分享。
        </p>
      </section>

      <section className="studio-grid">
        <div className="card-panel">
          <div className="panel-heading">
            <h2 className="serif">拖拽工作台 · 一键编译</h2>
            <span style={{ fontSize: 12, color: 'var(--muted)' }}>支持 PNG V1/V2/V3 · JSON · 纯文本</span>
          </div>

          <div
            className={`dropzone ${dragging ? 'dragging' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
            }}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".png,.json,image/png,application/json"
              style={{ display: 'none' }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleFile(f);
                e.target.value = '';
              }}
            />
            <div className="dropzone-icon">
              <Upload size={20} />
            </div>
            <div className="dropzone-title">拖入 SillyTavern PNG / JSON 角色卡，或点击选择文件</div>
            <div className="dropzone-sub">
              浏览器本地解析 tEXt / iTXt 元数据与立绘，文件不会上传到任何第三方服务器
            </div>
          </div>

          {importedCard && (
            <div className="imported-preview">
              {importedCard.portraitDataUrl && (
                <img src={importedCard.portraitDataUrl} alt={importedCard.name} />
              )}
              <div className="imported-meta">
                <strong>{importedCard.name}</strong>
                <span>
                  {importedCard.scenario || importedCard.description || '已成功解析角色卡数据'}
                </span>
              </div>
              <button
                className="btn btn-sm btn-ghost"
                onClick={() => setImportedCard(null)}
                aria-label="移除已选角色卡"
              >
                <X size={15} />
              </button>
            </div>
          )}

          <div>
            <label className="field-label" htmlFor="prompt-input">
              或直接粘贴文游指令 / 角色设定 / 世界观（也可不传图直接开写）
            </label>
            <textarea
              id="prompt-input"
              className="textarea"
              placeholder="例如：主角叫陆沉，旧城古董钟表铺老板，表面冷淡其实暗中帮人修补时间漏洞。背景是民国雾都雨夜，玩家带着一块停在十二点的怀表推门进来……"
              value={promptText}
              onChange={(e) => setPromptText(e.target.value)}
            />
          </div>

          <div className="config-row">
            <div>
              <span className="field-label">游戏玩法壳</span>
              <div className="chip-group">
                {SHELL_MODES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className={`chip ${shellMode === m.id ? 'active' : ''}`}
                    onClick={() => onShellModeChange(m.id)}
                    title={m.desc}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <span className="field-label">视觉主题</span>
              <div className="chip-group">
                {THEMES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className={`chip ${theme === t.id ? 'active' : ''}`}
                    onClick={() => onThemeChange(t.id)}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-primary"
            style={{ padding: '12px 18px', fontSize: 15 }}
            disabled={compiling}
            onClick={() => void handleLaunch()}
          >
            <Play size={16} />
            <span>{compiling ? '正在编译可玩游戏...' : '一键生成并立即开玩'}</span>
          </button>
        </div>

        <aside className="card-panel">
          <div className="panel-heading">
            <h2 className="serif">为什么比纯聊天更有游戏感</h2>
          </div>
          <div className="feature-list">
            <div className="feature-item">
              <div className="feature-icon">
                <FileJson size={17} />
              </div>
              <div>
                <strong>真·角色卡原生解析</strong>
                <span>直接读 SillyTavern PNG 二进制块里的设定、开场白和世界书，顺手把原图裁成清爽立绘。</span>
              </div>
            </div>
            <div className="feature-item">
              <div className="feature-icon">
                <Sliders size={17} />
              </div>
              <div>
                <strong>在线可视化“自己改”</strong>
                <span>立绘、主题、场景地点、数值条目、背包和口吻提示词随时现改现生效，不用碰代码。</span>
              </div>
            </div>
            <div className="feature-item">
              <div className="feature-icon">
                <FolderArchive size={17} />
              </div>
              <div>
                <strong>多槽位存档 + JSON 备份</strong>
                <span>关键分歧点随手存档回溯，整局进度与设定随时导出成 .json 文件带走。</span>
              </div>
            </div>
            <div className="feature-item">
              <div className="feature-icon">
                <Share2 size={17} />
              </div>
              <div>
                <strong>一键导出单文件 HTML 分享</strong>
                <span>把整套游戏和立绘打成一个独立 .html 文件发给朋友，双击离线就能玩，也能生成分享链接。</span>
              </div>
            </div>
            <div className="feature-item">
              <div className="feature-icon">
                <Film size={17} />
              </div>
              <div>
                <strong>按需触发 PixVerse 动态画面</strong>
                <span>平时零消耗，遇到高光剧情点一下按钮，按需生成动态镜头（支持作者请客代理限流）。</span>
              </div>
            </div>
          </div>
        </aside>
      </section>

      <section className="demo-section">
        <div className="demo-section-header">
          <h2 className="serif">免 Key 示范卡 · 点开即玩</h2>
          <span style={{ fontSize: 13, color: 'var(--muted)' }}>
            内置多回合分支与自然口语剧本，不填 API Key 也能完整体验
          </span>
        </div>

        <div className="demo-grid">
          {DEMO_GAMES.map((demo) => (
            <article className="demo-card" key={demo.id}>
              <div className="demo-cover">
                <img className="demo-cover-bg" src={demo.backdropUrl} alt="" />
                <img className="demo-cover-portrait" src={demo.portraitUrl} alt={demo.characterName} />
                <span className="demo-badge">
                  {demo.shellMode === 'theater'
                    ? '剧场陪伴'
                    : demo.shellMode === 'adventure'
                      ? '探索冒险'
                      : '数值养成'}
                </span>
              </div>
              <div className="demo-body">
                <h3 className="serif">《{demo.title}》</h3>
                <p className="demo-quote">「{demo.currentSpeech}」</p>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => onPlayDemo(demo)}
                >
                  <Play size={15} />
                  <span>立即试玩</span>
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>
    </main>
  );
};
