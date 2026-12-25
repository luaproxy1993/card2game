import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, Link2, X } from 'lucide-react';
import { buildStandaloneHtml } from '../lib/htmlExporter';
import { downloadTextFile, encodeGameToShareHash } from '../lib/storage';
import type { GamePackage } from '../types';

interface Props {
  open: boolean;
  game: GamePackage;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

export const ShareModal: React.FC<Props> = ({ open, game, onClose, onNotify }) => {
  const [shareUrl, setShareUrl] = useState('');
  const [strippedImage, setStrippedImage] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    void encodeGameToShareHash(game).then(({ hash, strippedImage: stripped }) => {
      if (!active) return;
      const base = window.location.origin + window.location.pathname;
      setShareUrl(base + hash);
      setStrippedImage(stripped);
      setCopied(false);
    });
    return () => {
      active = false;
    };
  }, [open, game]);

  if (!open) return null;

  const handleExportHtml = () => {
    const html = buildStandaloneHtml(game);
    const filename = `${game.title.replace(/[^\w\u4e00-\u9fa5-]+/g, '_')}_card2game.html`;
    downloadTextFile(filename, html, 'text/html;charset=utf-8');
    onNotify('单文件 .html 已生成并下载！发给朋友双击就能玩');
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      onNotify('分享链接已复制到剪贴板');
    } catch {
      onNotify('请手动全选下方链接复制');
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="serif">分享给朋友</h3>
          <button className="btn btn-sm btn-ghost" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div
          style={{
            padding: 14,
            borderRadius: 14,
            background: 'var(--bg-elevated)',
            border: '1px solid var(--border-strong)',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <strong style={{ fontSize: 15 }}>方式一：一键导出单文件 HTML（最推荐）</strong>
          <span style={{ fontSize: 13, color: 'var(--muted)', lineHeight: 1.55 }}>
            把游戏剧本、自定义修改、角色立绘、主题界面与本地存档全部打包进单个 <code>.html</code> 文件。朋友微信/QQ 收到后双击离线就能玩，也能直接填自己的 API Key 续写。
          </span>
          <button type="button" className="btn btn-primary" onClick={handleExportHtml}>
            <Download size={16} />
            <span>导出独立单文件 .html</span>
          </button>
        </div>

        <div
          style={{
            padding: 14,
            borderRadius: 14,
            background: 'var(--bg-elevated)',
            border: '1px solid var(--border)',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <strong style={{ fontSize: 15, display: 'flex', alignItems: 'center', gap: 6 }}>
            <Link2 size={16} /> 方式二：复制直达分享链接
          </strong>
          <span style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.5 }}>
            打开此链接会自动加载这套游戏设定并直接进入试玩。
            {strippedImage
              ? '（当前自定义大图已自动精简以保证链接长度可用；若需保留高清原图立绘，请使用上方「单文件 HTML」导出。）'
              : ''}
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              className="input"
              readOnly
              value={shareUrl}
              onFocus={(e) => e.currentTarget.select()}
            />
            <button type="button" className="btn" onClick={() => void handleCopyLink()}>
              {copied ? <Check size={15} /> : <Copy size={15} />}
              <span>{copied ? '已复制' : '复制'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
