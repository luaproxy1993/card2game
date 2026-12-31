import React, { useEffect, useState } from 'react';
import { ChevronLeft, ExternalLink, RotateCw } from 'lucide-react';
import type { ExternalDemo } from '../lib/externalDemos';

interface Props {
  demo: ExternalDemo;
  onBack: () => void;
}

export const ExternalPlayStage: React.FC<Props> = ({ demo, onBack }) => {
  const [frameKey, setFrameKey] = useState(0);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setLoaded(false);
  }, [demo.id, frameKey]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onBack();
    };
    window.addEventListener('keydown', onKey);
    const prev = document.title;
    document.title = `${demo.title} · Card2Game`;
    return () => {
      window.removeEventListener('keydown', onKey);
      document.title = prev;
    };
  }, [demo.title, onBack]);

  return (
    <div className="ext-stage" role="dialog" aria-label={`试玩 ${demo.title}`}>
      <header className="ext-stage-bar">
        <button type="button" className="ext-stage-btn" onClick={onBack}>
          <ChevronLeft size={16} />
          <span>返回</span>
        </button>
        <div className="ext-stage-title">
          <span className="ext-stage-name">{demo.title}</span>
          <span className="cat-badge cat-demo">{demo.category}</span>
        </div>
        <div className="ext-stage-actions">
          <button
            type="button"
            className="ext-stage-btn ext-stage-icon"
            title="重新加载"
            aria-label="重新加载"
            onClick={() => setFrameKey((k) => k + 1)}
          >
            <RotateCw size={15} />
          </button>
          <a className="ext-stage-btn" href={demo.url} target="_blank" rel="noopener noreferrer">
            <ExternalLink size={14} />
            <span>新窗口打开</span>
          </a>
        </div>
      </header>
      <div className="ext-stage-frame">
        {!loaded && (
          <div className="ext-stage-loading" aria-live="polite">
            <img src={demo.coverUrl} alt="" />
            <span>正在载入《{demo.title}》…</span>
          </div>
        )}
        <iframe
          key={frameKey}
          src={demo.url}
          title={demo.title}
          allow="autoplay; fullscreen; gamepad; pointer-lock"
          allowFullScreen
          referrerPolicy="no-referrer-when-downgrade"
          onLoad={() => setLoaded(true)}
        />
      </div>
    </div>
  );
};
