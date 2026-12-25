import type { GamePackage } from '../types';
import { resolveHudTheme } from './themes';

function escapeHtml(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function toAbsoluteUrl(url?: string): string {
  if (!url) return '';
  if (url.startsWith('data:') || url.startsWith('http://') || url.startsWith('https://')) return url;
  try {
    return new URL(url, window.location.href).href;
  } catch {
    return url;
  }
}

export function buildStandaloneHtml(game: GamePackage): string {
  const theme = resolveHudTheme(game.hudTheme);
  const resolvedGame: GamePackage = {
    ...game,
    coverUrl: toAbsoluteUrl(game.coverUrl),
    portraitUrl: toAbsoluteUrl(game.portraitUrl),
    backdropUrl: toAbsoluteUrl(game.backdropUrl),
    locations: game.locations.map((l) => ({ ...l, backdropUrl: toAbsoluteUrl(l.backdropUrl) })),
    cast: game.cast.map((c) => ({ ...c, bustUrl: toAbsoluteUrl(c.bustUrl) })),
  };
  const safeJson = JSON.stringify(resolvedGame).replace(/</g, '\\u003c');
  const title = escapeHtml(game.title);

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
<title>${title} · Card2Game 单文件独立版</title>
<style>
  :root {
    --fw-bg: ${theme.bg}; --fw-bg-deep: ${theme.bgDeep}; --fw-bg-deep-rgb: ${theme.bgDeepRgb};
    --fw-surface: ${theme.surface}; --fw-surface-rgb: ${theme.surfaceRgb};
    --fw-accent: ${theme.accent}; --fw-accent-rgb: ${theme.accentRgb};
    --fw-accent-bright: ${theme.accentBright}; --fw-line-rgb: ${theme.lineRgb};
    --fw-text: ${theme.text}; --fw-text-dim: ${theme.textDim}; --fw-on-accent: ${theme.onAccent};
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; height: 100%; overflow: hidden; background: var(--fw-bg); color: var(--fw-text); font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif; }
  .shell { max-width: 680px; margin: 0 auto; height: 100dvh; display: flex; flex-direction: column; position: relative; background: var(--fw-bg-deep); }
  .hud { position: absolute; top: 0; left: 0; right: 0; z-index: 12; display: flex; align-items: center; gap: 6px; padding: 8px 10px; background: rgba(var(--fw-bg-deep-rgb), 0.78); backdrop-filter: blur(12px); border-bottom: 1px solid rgba(var(--fw-line-rgb), 0.24); }
  .hud-title { flex: 1; min-width: 0; display: flex; align-items: center; gap: 6px; font-weight: 700; font-size: 13.5px; }
  .loc-pill { font-size: 11px; padding: 2px 8px; border-radius: 999px; background: rgba(var(--fw-accent-rgb), 0.16); border: 1px solid rgba(var(--fw-accent-rgb), 0.35); color: var(--fw-accent-bright); }
  .hud-btn { border: 1px solid rgba(var(--fw-line-rgb), 0.38); background: rgba(var(--fw-surface-rgb), 0.72); color: var(--fw-text); border-radius: 8px; padding: 5px 8px; font-size: 12px; cursor: pointer; }
  .stage { position: relative; flex: 0 0 44%; min-height: 220px; overflow: hidden; background: #090a0d; }
  .bg { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .bust { position: absolute; inset: auto 0 0 0; height: 92%; width: 100%; object-fit: contain; object-position: center bottom; z-index: 3; filter: drop-shadow(0 8px 22px rgba(0,0,0,0.42)); animation: br 5.6s ease-in-out infinite; }
  @keyframes br { 0%,100% { transform: scale(1) translateY(0); } 50% { transform: scale(1.012) translateY(-1.5px); } }
  .scrim { position: absolute; left: 0; right: 0; bottom: 0; height: 80px; z-index: 4; background: linear-gradient(180deg, transparent, rgba(var(--fw-bg-deep-rgb), 0.7) 68%, var(--fw-bg-deep)); }
  .ribbon { position: absolute; left: 10px; right: 10px; bottom: 8px; z-index: 6; display: flex; gap: 6px; overflow-x: auto; }
  .pill { flex: 0 0 auto; font-size: 11px; padding: 3px 9px; border-radius: 999px; border: 1px solid rgba(var(--fw-line-rgb), 0.36); background: rgba(var(--fw-surface-rgb), 0.84); }
  .pill b { color: var(--fw-accent-bright); margin-left: 4px; }
  .dock { flex: 1; min-height: 0; display: flex; flex-direction: column; background: var(--fw-bg-deep); }
  .log { flex: 1; overflow-y: auto; padding: 12px 14px; }
  .bubble { margin-bottom: 10px; padding: 11px 13px; border-radius: 12px; font-size: 14.5px; line-height: 1.65; background: rgba(var(--fw-surface-rgb), 0.56); border: 1px solid rgba(var(--fw-line-rgb), 0.18); }
  .bubble.player { margin-left: 28px; background: rgba(var(--fw-accent-rgb), 0.12); border-color: rgba(var(--fw-accent-rgb), 0.34); }
  .who { font-size: 12px; font-weight: 700; color: var(--fw-accent); margin-bottom: 5px; }
  .chips { display: flex; flex-wrap: wrap; gap: 7px; padding: 6px 14px 8px; }
  .chip { padding: 6px 12px; border-radius: 999px; border: 1px solid rgba(var(--fw-line-rgb), 0.42); background: rgba(var(--fw-surface-rgb), 0.82); color: var(--fw-text); font-size: 12.5px; cursor: pointer; }
  .composer { display: flex; gap: 8px; padding: 8px 14px 14px; border-top: 1px solid rgba(var(--fw-line-rgb), 0.18); }
  .composer input { flex: 1; border-radius: 10px; border: 1px solid rgba(var(--fw-line-rgb), 0.36); background: rgba(var(--fw-surface-rgb), 0.88); color: var(--fw-text); padding: 9px 12px; font: inherit; }
  .send { border: none; border-radius: 10px; background: var(--fw-accent); color: var(--fw-on-accent); font-weight: 700; padding: 0 16px; cursor: pointer; }
  .modal-bg { position: fixed; inset: 0; background: rgba(0,0,0,0.62); display: none; align-items: center; justify-content: center; padding: 16px; z-index: 40; }
  .modal-bg.open { display: flex; }
  .modal { width: 100%; max-width: 400px; background: var(--fw-surface); border: 1px solid rgba(var(--fw-line-rgb), 0.35); border-radius: 14px; padding: 16px; display: flex; flex-direction: column; gap: 10px; }
  .modal input { width: 100%; padding: 8px 10px; border-radius: 8px; border: 1px solid rgba(var(--fw-line-rgb), 0.35); background: var(--fw-bg-deep); color: var(--fw-text); }
</style>
</head>
<body>
<div class="shell">
  <div class="hud">
    <div class="hud-title"><span id="t-name"></span><span class="loc-pill" id="t-loc"></span></div>
    <button class="hud-btn" onclick="saveGame()">存档</button>
    <button class="hud-btn" onclick="loadGame()">读档</button>
    <button class="hud-btn" onclick="openApi()">API</button>
  </div>
  <div class="stage">
    <img class="bg" id="s-bg" alt="" />
    <img class="bust" id="s-bust" alt="" />
    <div class="scrim"></div>
    <div class="ribbon" id="s-ribbon"></div>
  </div>
  <div class="dock">
    <div class="log" id="d-log"></div>
    <div class="chips" id="d-chips"></div>
    <form class="composer" onsubmit="sendCustom(event)">
      <input id="c-inp" placeholder="输入你要说的话或行动..." autocomplete="off" />
      <button class="send" type="submit">发送</button>
    </form>
  </div>
</div>
<div class="modal-bg" id="api-bg" onclick="if(event.target===this)closeApi()">
  <div class="modal">
    <strong>API 设置（可选，留空离线可玩）</strong>
    <input id="a-base" placeholder="https://api.deepseek.com" />
    <input id="a-model" placeholder="deepseek-chat" />
    <input id="a-key" type="password" placeholder="sk-..." />
    <div style="display:flex;gap:8px;justify-content:flex-end">
      <button class="hud-btn" onclick="closeApi()">取消</button>
      <button class="send" style="padding:7px 14px" onclick="saveApi()">保存</button>
    </div>
  </div>
</div>
<script>
const INITIAL_GAME = ${safeJson};
let g = JSON.parse(JSON.stringify(INITIAL_GAME));
const SAVE_KEY = 'c2g_standalone_' + g.id;
const API_KEY = 'c2g_standalone_api';
function getApi(){ try { return JSON.parse(localStorage.getItem(API_KEY)||'{}'); } catch { return {}; } }
function openApi(){ const c=getApi(); document.getElementById('a-base').value=c.baseUrl||'https://api.deepseek.com'; document.getElementById('a-model').value=c.model||'deepseek-chat'; document.getElementById('a-key').value=c.apiKey||''; document.getElementById('api-bg').classList.add('open'); }
function closeApi(){ document.getElementById('api-bg').classList.remove('open'); }
function saveApi(){ localStorage.setItem(API_KEY, JSON.stringify({ baseUrl: document.getElementById('a-base').value.trim(), model: document.getElementById('a-model').value.trim(), apiKey: document.getElementById('a-key').value.trim() })); closeApi(); }
function saveGame(){ localStorage.setItem(SAVE_KEY, JSON.stringify(g)); alert('已存档（回合 ' + g.turn + '）'); }
function loadGame(){ const r=localStorage.getItem(SAVE_KEY); if(!r) return alert('暂无本地存档'); g=JSON.parse(r); render(); }
function render(){
  const loc = g.locations.find(l=>l.id===g.currentLocationId)||g.locations[0]||{name:''};
  document.getElementById('t-name').textContent = g.title;
  document.getElementById('t-loc').textContent = loc.name;
  document.getElementById('s-bg').src = loc.backdropUrl || g.backdropUrl || '';
  const bust = document.getElementById('s-bust');
  bust.src = g.portraitUrl || '';
  bust.style.display = g.portraitUrl ? 'block' : 'none';
  const rb = document.getElementById('s-ribbon'); rb.innerHTML='';
  g.stats.forEach(s => { const d=document.createElement('div'); d.className='pill'; d.innerHTML=s.label+'<b>'+s.value+'</b>'; rb.appendChild(d); });
  (g.statusTags||[]).forEach(t => { const d=document.createElement('div'); d.className='pill'; d.innerHTML=t.key+'<b>'+t.value+'</b>'; rb.appendChild(d); });
  const tr=document.createElement('div'); tr.className='pill'; tr.innerHTML='回合<b>'+g.turn+'</b>'; rb.appendChild(tr);
  const log = document.getElementById('d-log'); log.innerHTML='';
  g.log.forEach(e => {
    const b=document.createElement('div'); b.className='bubble'+(e.role==='player'?' player':'');
    b.innerHTML=(e.speaker?'<div class="who">● '+e.speaker+'</div>':'') + e.paragraphs.map(p=>'<p>'+p+'</p>').join('');
    log.appendChild(b);
  });
  log.scrollTop = log.scrollHeight;
  const ch = document.getElementById('d-chips'); ch.innerHTML='';
  g.choices.forEach(c => { const b=document.createElement('button'); b.className='chip'; b.textContent=c.label; b.onclick=()=>act(c.label); ch.appendChild(b); });
}
async function act(text){
  if(!text.trim()) return;
  g.turn += 1;
  g.log.push({ role:'player', speaker:'你', paragraphs:[text] });
  const cfg = getApi();
  if(cfg.apiKey){
    try {
      const base=(cfg.baseUrl||'https://api.deepseek.com').replace(/\/+$/,'');
      const r=await fetch(base.endsWith('/v1')?base+'/chat/completions':base+'/v1/chat/completions',{
        method:'POST', headers:{'Content-Type':'application/json','Authorization':'Bearer '+cfg.apiKey},
        body:JSON.stringify({model:cfg.model||'deepseek-chat',max_tokens:700,messages:[{role:'system',content:g.systemPrompt+'\n只输出JSON:{"narration":"旁白","speech":"自然口语台词","choices":[{"id":"c1","label":"选项1"},{"id":"c2","label":"选项2"}]}'},{role:'user',content:'玩家行动：'+text}]})
      });
      const d=await r.json(); const raw=d.choices[0].message.content;
      const p=JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}')+1));
      g.log.push({ role:'narrator', speaker:g.characterName, paragraphs:[p.narration, '“'+p.speech+'”'].filter(Boolean) });
      if(Array.isArray(p.choices)&&p.choices.length) g.choices=p.choices;
      return render();
    } catch {}
  }
  if(g.stats[0]) g.stats[0].value = Math.min(g.stats[0].max, g.stats[0].value + 4);
  g.log.push({ role:'narrator', speaker:g.characterName, paragraphs:[g.characterName+'抬眼看你，轻轻点了一下头。','“行，按你说的来。接下来你打算怎么处理？”'] });
  render();
}
function sendCustom(e){ e.preventDefault(); const i=document.getElementById('c-inp'); const v=i.value.trim(); i.value=''; act(v); }
render();
</script>
</body>
</html>`;
}
