import React, { useEffect, useState } from 'react';
import { Check, Copy, KeyRound, Terminal, X } from 'lucide-react';

interface Props {
  open: boolean;
  service: 'deepseek' | 'pixverse' | null;
  /** When opened from the ledger footer, jump straight to the CLI instructions. */
  cliFirst?: boolean;
  onUseOwnKey: () => void;
  onClose: () => void;
}

const REPO = 'https://github.com/luaproxy1993/card2game';

export const CLI_INSTRUCTIONS = `# 1. 获取 Card2Game 仓库（含 SKILL.md 与推送脚本）
git clone ${REPO}.git && cd card2game

# 2. 把任意素材交给你自己的 CodeAgent，并让它阅读 SKILL.md
#    Claude Code / Codex / Cursor / Grok CLI 均可，例如：
#    "阅读 SKILL.md，把 ./my-material 里的素材做成满血 GamePackage，输出到 game.json"

# 3. 校验并推送到 Card2Game，拿到手机直开链接与编辑钥匙
node scripts/push-game.mjs game.json

# 之后迭代：原地更新同一个链接
# node scripts/push-game.mjs game.json --id <id> --token <editToken>`;

export const QuotaExhaustedModal: React.FC<Props> = ({ open, service, cliFirst, onUseOwnKey, onClose }) => {
  const [showCli, setShowCli] = useState(Boolean(cliFirst));
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (open) setShowCli(Boolean(cliFirst));
  }, [open, cliFirst]);
  if (!open) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(CLI_INSTRUCTIONS);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="c2g-modal-bg" onClick={onClose}>
      <div className="c2g-modal quota-modal" role="dialog" aria-label="免费体验额度已用完" onClick={(e) => e.stopPropagation()}>
        <div className="c2g-modal-head">
          <h3>{cliFirst ? '本地 CodeAgent + Card2Game CLI' : '免费体验额度已用完'}</h3>
          <button type="button" className="c2g-btn ghost" onClick={onClose} aria-label="关闭">
            <X size={16} />
          </button>
        </div>
        {!cliFirst && (
          <p className="quota-lead">
            这台设备的免费体验额度（¥5 DeepSeek + $5 PixVerse
            {service === 'pixverse' ? '，其中 PixVerse 部分' : ''}）已经用完。你的作品和进度都还在本机，可以选下面任一方式继续：
          </p>
        )}

        <button type="button" className="quota-option" onClick={onUseOwnKey}>
          <span className="quota-option-icon"><KeyRound size={18} /></span>
          <span>
            <strong>继续网页游玩（填入自己的 API Key）</strong>
            <small>前往 API 设置，填入你自己的 DeepSeek 或兼容接口 Key。</small>
          </span>
        </button>

        <button type="button" className="quota-option recommended" onClick={() => setShowCli((v) => !v)}>
          <span className="quota-option-icon"><Terminal size={18} /></span>
          <span>
            <strong>推荐：接入本地 CodeAgent + Card2Game CLI</strong>
            <small>用你自己的 Claude Code / Cursor / Codex / Grok CLI 额度，按示范作品标准做动态角色循环、3DGS 场景和完整剧本。</small>
          </span>
        </button>

        {showCli && (
          <div className="quota-cli">
            <pre>{CLI_INSTRUCTIONS}</pre>
            <div className="quota-cli-actions">
              <button type="button" className="c2g-btn" onClick={() => void copy()}>
                {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? '已复制' : '复制命令'}
              </button>
              <a className="c2g-btn" href={`${REPO}/blob/main/SKILL.md`} target="_blank" rel="noreferrer">查看 SKILL.md</a>
            </div>
            <p className="quota-cli-note">
              做好的 game.json 可以在「我的作品」里导入存档，也可以用推送脚本拿到短链。整个过程不消耗本站额度。
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
