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
      setShareUrl(window.location.origin + window.location.pathname + hash);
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
    onNotify('独立单文件 .html 已导出！发给朋友双击就能玩');
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      onNotify('分享链接已复制');
    } catch {
      onNotify('请手动全选下方链接复制');
    }
  };

  return (
    <div className="c2g-modal-bg" onClick={onClose}>
      <div className="c2g-modal" onClick={(e) => e.stopPropagation()}>
        <div className="c2g-modal-head">
          <h3>分享给朋友</h3>
          <button type="button" className="c2g-btn ghost" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="c2g-slot" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
          <strong style={{ fontSize: 14.5 }}>方式一：一键导出独立单文件 HTML</strong>
          <span style={{ fontSize: 12.5, color: '#5c4d45', lineHeight: 1.55 }}>
            包含当前游戏设定、主题皮肤、立绘与离线播放器。发给朋友后双击即可直接试玩，也支持在页面内填自己的 API Key 续写。
          </span>
          <button type="button" className="c2g-btn primary" onClick={handleExportHtml}>
            <Download size={15} /> 导出独立单文件 .html
          </button>
        </div>

        <div className="c2g-slot" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
          <strong style={{ fontSize: 14.5, display: 'flex', alignItems: 'center', gap: 6 }}>
            <Link2 size={15} /> 方式二：直达分享链接
          </strong>
          <span style={{ fontSize: 12, color: '#5c4d45' }}>
            朋友点开链接将自动加载这套游戏进入试玩。
            {strippedImage ? '（自定义大图已精简以控制链接长度，保留高清原图请用上方单文件 HTML。）' : ''}
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              className="c2g-input"
              readOnly
              value={shareUrl}
              onFocus={(e) => e.currentTarget.select()}
            />
            <button type="button" className="c2g-btn" onClick={() => void handleCopyLink()}>
              {copied ? <Check size={14} /> : <Copy size={14} />}
              <span>{copied ? '已复制' : '复制'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
