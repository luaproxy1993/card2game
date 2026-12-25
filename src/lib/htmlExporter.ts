import type { GamePackage, ThemeId } from '../types';

const THEME_VARS: Record<ThemeId, string> = {
  'midnight-theater': `
    --bg: #111015; --surface: #1a1820; --surface-2: #24212c; --border: rgba(224,164,88,0.24);
    --text: #f2ece1; --muted: #a69d90; --accent: #e0a458; --accent-fg: #15110c; --danger: #c8525d;
  `,
  'british-study': `
    --bg: #131815; --surface: #1b221d; --surface-2: #242d27; --border: rgba(200,155,84,0.28);
    --text: #efe7d8; --muted: #a7a394; --accent: #c89b54; --accent-fg: #14120c; --danger: #b84a45;
  `,
  'neon-rain': `
    --bg: #0c1218; --surface: #131c25; --surface-2: #1a2632; --border: rgba(79,209,197,0.26);
    --text: #e6edf3; --muted: #8ea1b2; --accent: #4fd1c5; --accent-fg: #081518; --danger: #e06c75;
  `,
  'ink-parchment': `
    --bg: #f4eee2; --surface: #fbf8f1; --surface-2: #ece4d4; --border: rgba(90,74,56,0.22);
    --text: #221e1a; --muted: #6b6156; --accent: #b83b2a; --accent-fg: #faf5ee; --danger: #9e2a2b;
  `,
};

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Generates a real, self-contained single HTML file containing the compiled game data,
 * embedded portrait, theme CSS, full interactive player, local save/load, and optional API key modal.
 */
export function buildStandaloneHtml(game: GamePackage): string {
  const safeJson = JSON.stringify(game).replace(/</g, '\\u003c');
  const vars = THEME_VARS[game.theme] || THEME_VARS['british-study'];
  const title = escapeHtml(game.title);

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${title} · Card2Game 独立单文件版</title>
<style>
  :root { ${vars} }
  * { box-sizing: border-box; }
  body {
    margin: 0; min-height: 100vh; background: var(--bg); color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans SC", sans-serif;
    line-height: 1.6;
  }
  .wrap { max-width: 980px; margin: 0 auto; padding: 14px 14px 36px; display: flex; flex-direction: column; gap: 12px; }
  .hud {
    display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px;
    background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 10px 14px;
  }
  .hud-title { font-family: "Songti SC", Georgia, serif; font-weight: 700; font-size: 16px; }
  .pills { display: flex; flex-wrap: wrap; gap: 6px; }
  .pill {
    font-size: 12px; padding: 4px 10px; border-radius: 999px;
    background: var(--surface-2); border: 1px solid var(--border); color: var(--text);
  }
  .pill b { color: var(--accent); margin-left: 4px; }
  .btn-row { display: flex; flex-wrap: wrap; gap: 6px; }
  button {
    font: inherit; cursor: pointer; border-radius: 10px; border: 1px solid var(--border);
    background: var(--surface-2); color: var(--text); padding: 6px 11px; font-size: 13px;
    transition: transform .12s ease, border-color .15s ease;
  }
  button:hover { border-color: var(--accent); }
  button.primary { background: var(--accent); color: var(--accent-fg); border-color: transparent; font-weight: 600; }
  .stage {
    position: relative; border-radius: 18px; overflow: hidden; border: 1px solid var(--border);
    background: var(--surface); min-height: 360px; display: grid; grid-template-columns: 240px 1fr;
  }
  .backdrop {
    position: absolute; inset: 0; background-size: cover; background-position: center;
    opacity: 0.24; pointer-events: none;
  }
  .portrait-col {
    position: relative; z-index: 1; padding: 18px; display: flex; flex-direction: column;
    align-items: center; justify-content: flex-end; background: linear-gradient(180deg, transparent, rgba(0,0,0,0.22));
  }
  .portrait {
    width: 100%; max-width: 204px; aspect-ratio: 7/9; object-fit: cover; border-radius: 14px;
    border: 1px solid var(--border); box-shadow: 0 14px 36px rgba(0,0,0,0.38);
    animation: breath 6.5s ease-in-out infinite;
  }
  @keyframes breath {
    0%, 100% { transform: translateY(0) scale(1); }
    50% { transform: translateY(-2px) scale(1.012); }
  }
  .role-tag { margin-top: 8px; font-size: 12px; color: var(--muted); text-align: center; }
  .dialogue-col {
    position: relative; z-index: 1; padding: 18px; display: flex; flex-direction: column; justify-content: space-between; gap: 14px;
  }
  .loc-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .loc-btn { font-size: 12px; padding: 4px 10px; border-radius: 999px; }
  .loc-btn.active { background: var(--accent); color: var(--accent-fg); border-color: transparent; font-weight: 600; }
  .obj { font-size: 12px; color: var(--muted); margin-left: auto; }
  .narration {
    font-size: 14px; color: var(--muted); background: var(--surface-2);
    border-left: 3px solid var(--accent); padding: 10px 12px; border-radius: 8px;
  }
  .speech-box {
    background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 14px 16px;
    box-shadow: 0 8px 24px rgba(0,0,0,0.14);
  }
  .speaker { font-family: "Songti SC", Georgia, serif; font-weight: 700; color: var(--accent); font-size: 14px; margin-bottom: 6px; }
  .speech { font-size: 16px; letter-spacing: 0.01em; }
  .choices { display: flex; flex-direction: column; gap: 8px; }
  .choice-btn {
    text-align: left; padding: 10px 13px; display: flex; justify-content: space-between; align-items: center; gap: 8px;
  }
  .hint { font-size: 11px; color: var(--muted); white-space: nowrap; }
  .input-row { display: flex; gap: 8px; }
  .input-row input {
    flex: 1; background: var(--surface-2); color: var(--text); border: 1px solid var(--border);
    border-radius: 10px; padding: 10px 12px; font: inherit; font-size: 14px;
  }
  .toast {
    position: fixed; bottom: 18px; left: 50%; transform: translateX(-50%);
    background: var(--accent); color: var(--accent-fg); padding: 8px 16px; border-radius: 999px;
    font-size: 13px; font-weight: 600; box-shadow: 0 8px 24px rgba(0,0,0,0.3); display: none; z-index: 40;
  }
  .modal-bg {
    position: fixed; inset: 0; background: rgba(0,0,0,0.62); display: none;
    align-items: center; justify-content: center; padding: 16px; z-index: 50;
  }
  .modal-bg.open { display: flex; }
  .modal {
    width: 100%; max-width: 440px; background: var(--surface); border: 1px solid var(--border);
    border-radius: 16px; padding: 18px; display: flex; flex-direction: column; gap: 10px;
  }
  .modal label { font-size: 12px; color: var(--muted); display: flex; flex-direction: column; gap: 4px; }
  .modal input {
    background: var(--surface-2); color: var(--text); border: 1px solid var(--border);
    border-radius: 8px; padding: 8px 10px; font: inherit;
  }
  .footer-note { text-align: center; font-size: 12px; color: var(--muted); }
  @media (max-width: 720px) {
    .stage { grid-template-columns: 1fr; }
    .portrait-col { flex-direction: row; justify-content: flex-start; gap: 12px; padding: 14px 14px 0; }
    .portrait { width: 88px; max-width: 88px; }
    .obj { margin-left: 0; width: 100%; }
  }
</style>
</head>
<body>
<div class="wrap">
  <div class="hud">
    <div>
      <div class="hud-title" id="g-title"></div>
      <div style="font-size:12px;color:var(--muted)" id="g-time"></div>
    </div>
    <div class="pills" id="g-stats"></div>
    <div class="btn-row">
      <button onclick="saveLocal()">存档</button>
      <button onclick="loadLocal()">读档</button>
      <button onclick="openApiModal()">AI 设置</button>
    </div>
  </div>

  <div class="stage">
    <div class="backdrop" id="g-backdrop"></div>
    <div class="portrait-col">
      <img class="portrait" id="g-portrait" alt="portrait" />
      <div class="role-tag"><b id="g-char"></b><div id="g-role"></div></div>
    </div>
    <div class="dialogue-col">
      <div class="loc-bar" id="g-locs"></div>
      <div class="narration" id="g-narration"></div>
      <div class="speech-box">
        <div class="speaker" id="g-speaker"></div>
        <div class="speech" id="g-speech"></div>
      </div>
      <div class="choices" id="g-choices"></div>
      <form class="input-row" onsubmit="handleCustom(event)">
        <input id="custom-input" placeholder="输入你想说的话或行动..." autocomplete="off" />
        <button class="primary" type="submit" id="send-btn">行动</button>
      </form>
    </div>
  </div>
  <div class="footer-note">由开源项目 Card2Game 一键导出 · 支持离线游玩或填入 DeepSeek / OpenAI 兼容 API Key</div>
</div>

<div class="toast" id="toast"></div>

<div class="modal-bg" id="api-modal" onclick="if(event.target===this)closeApiModal()">
  <div class="modal">
    <div style="font-weight:700;font-size:16px">实时 AI 导演设置（可选）</div>
    <div style="font-size:12px;color:var(--muted)">留空 API Key 时将使用内置本地剧情引擎离线游玩；填入后支持无限自由对话。Key 仅存于你的浏览器本地。</div>
    <label>Base URL<input id="api-base" placeholder="https://api.deepseek.com" /></label>
    <label>Model<input id="api-model" placeholder="deepseek-chat" /></label>
    <label>API Key<input id="api-key" type="password" placeholder="sk-..." /></label>
    <div class="btn-row" style="justify-content:flex-end;margin-top:6px">
      <button onclick="closeApiModal()">取消</button>
      <button class="primary" onclick="saveApi()">保存</button>
    </div>
  </div>
</div>

<script>
const INITIAL_GAME = ${safeJson};
let state = JSON.parse(JSON.stringify(INITIAL_GAME));
const SAVE_KEY = 'c2g_standalone_save_' + state.id;
const API_KEY_STORE = 'c2g_standalone_api';
let busy = false;

function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.style.display = 'block';
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => t.style.display = 'none', 2400);
}

function getApi() {
  try { return JSON.parse(localStorage.getItem(API_KEY_STORE) || '{}'); } catch { return {}; }
}

function openApiModal() {
  const cfg = getApi();
  document.getElementById('api-base').value = cfg.baseUrl || 'https://api.deepseek.com';
  document.getElementById('api-model').value = cfg.model || 'deepseek-chat';
  document.getElementById('api-key').value = cfg.apiKey || '';
  document.getElementById('api-modal').classList.add('open');
}
function closeApiModal() { document.getElementById('api-modal').classList.remove('open'); }
function saveApi() {
  localStorage.setItem(API_KEY_STORE, JSON.stringify({
    baseUrl: document.getElementById('api-base').value.trim() || 'https://api.deepseek.com',
    model: document.getElementById('api-model').value.trim() || 'deepseek-chat',
    apiKey: document.getElementById('api-key').value.trim(),
  }));
  closeApiModal();
  showToast('API 设置已保存到本地浏览器');
}

function saveLocal() {
  localStorage.setItem(SAVE_KEY, JSON.stringify(state));
  showToast('已存档（回合 ' + state.turn + '）');
}
function loadLocal() {
  const raw = localStorage.getItem(SAVE_KEY);
  if (!raw) return showToast('还没有本地存档');
  state = JSON.parse(raw);
  render();
  showToast('已读取存档（回合 ' + state.turn + '）');
}

function switchLoc(id) {
  const loc = state.locations.find(l => l.id === id);
  if (!loc || id === state.currentLocationId) return;
  state.currentLocationId = id;
  state.currentNarration = '你来到了「' + loc.name + '」。' + loc.description;
  render();
}

function render() {
  document.getElementById('g-title').textContent = state.title;
  document.getElementById('g-time').textContent = state.timeLabel + ' · 回合 ' + state.turn;
  document.getElementById('g-portrait').src = state.portraitUrl || '';
  document.getElementById('g-backdrop').style.backgroundImage = state.backdropUrl ? 'url("' + state.backdropUrl + '")' : 'none';
  document.getElementById('g-char').textContent = state.characterName;
  document.getElementById('g-role').textContent = state.characterRole || '';
  document.getElementById('g-narration').textContent = state.currentNarration;
  document.getElementById('g-speaker').textContent = state.currentSpeaker || state.characterName;
  document.getElementById('g-speech').textContent = '「' + state.currentSpeech + '」';

  const statsEl = document.getElementById('g-stats');
  statsEl.innerHTML = '';
  state.stats.forEach(s => {
    const d = document.createElement('div');
    d.className = 'pill';
    d.innerHTML = s.label + '<b>' + s.value + (s.unit || '') + '</b>';
    statsEl.appendChild(d);
  });

  const locsEl = document.getElementById('g-locs');
  locsEl.innerHTML = '';
  state.locations.forEach(l => {
    const b = document.createElement('button');
    b.className = 'loc-btn' + (l.id === state.currentLocationId ? ' active' : '');
    b.textContent = l.name;
    b.onclick = () => switchLoc(l.id);
    locsEl.appendChild(b);
  });
  const obj = document.createElement('div');
  obj.className = 'obj';
  obj.textContent = '目标：' + state.objective;
  locsEl.appendChild(obj);

  const chEl = document.getElementById('g-choices');
  chEl.innerHTML = '';
  state.choices.forEach(c => {
    const b = document.createElement('button');
    b.className = 'choice-btn';
    b.disabled = busy;
    b.innerHTML = '<span>' + c.label + '</span>' + (c.hint ? '<span class="hint">' + c.hint + '</span>' : '');
    b.onclick = () => doAction(c.label);
    chEl.appendChild(b);
  });
  document.getElementById('send-btn').disabled = busy;
}

async function doAction(text) {
  if (busy || !text.trim()) return;
  busy = true;
  render();
  const cfg = getApi();
  try {
    if (cfg.apiKey) {
      const base = (cfg.baseUrl || 'https://api.deepseek.com').replace(/\/+$/, '');
      const url = base.endsWith('/v1') ? base + '/chat/completions' : base + '/v1/chat/completions';
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + cfg.apiKey },
        body: JSON.stringify({
          model: cfg.model || 'deepseek-chat',
          max_tokens: 800,
          messages: [
            { role: 'system', content: state.systemPrompt + '\n只输出JSON: {"narration":"旁白","speech":"自然口语台词","statChanges":{},"choices":[{"id":"c1","label":"选项1"},{"id":"c2","label":"选项2"},{"id":"c3","label":"选项3"}]}' },
            { role: 'user', content: '当前回合:' + state.turn + '，玩家行动：' + text }
          ]
        })
      });
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      const data = await resp.json();
      const raw = data.choices[0].message.content;
      const m = raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1);
      const parsed = JSON.parse(m);
      state.turn += 1;
      state.currentNarration = parsed.narration || state.currentNarration;
      state.currentSpeech = parsed.speech || state.currentSpeech;
      if (parsed.statChanges) {
        state.stats.forEach(s => {
          const d = parsed.statChanges[s.id] || parsed.statChanges[s.label];
          if (typeof d === 'number') s.value = Math.max(s.min, Math.min(s.max, s.value + d));
        });
      }
      if (Array.isArray(parsed.choices) && parsed.choices.length) state.choices = parsed.choices;
    } else {
      const branches = state.scriptedBranches || [];
      state.turn += 1;
      const matched = branches.find(b => b.keywords.some(k => text.includes(k))) || branches[(state.turn - 2) % Math.max(1, branches.length)];
      if (matched) {
        state.currentNarration = matched.narration;
        state.currentSpeech = matched.speech;
        if (matched.locationId) state.currentLocationId = matched.locationId;
        if (matched.choices) state.choices = matched.choices;
        if (matched.statChanges) {
          state.stats.forEach(s => {
            const d = matched.statChanges[s.id] || matched.statChanges[s.label];
            if (typeof d === 'number') s.value = Math.max(s.min, Math.min(s.max, s.value + d));
          });
        }
      } else {
        state.currentNarration = state.characterName + '听完你的话，轻轻点了一下头。';
        state.currentSpeech = '行，按你说的来。接下来你打算怎么处理？';
        if (state.stats[0]) state.stats[0].value = Math.min(state.stats[0].max, state.stats[0].value + 5);
      }
    }
  } catch (e) {
    showToast('AI 调用失败，已用本地推进：' + e.message);
    state.turn += 1;
    state.currentSpeech = '先别急，咱们换个思路再试一次。';
  } finally {
    busy = false;
    render();
  }
}

function handleCustom(e) {
  e.preventDefault();
  const inp = document.getElementById('custom-input');
  const val = inp.value.trim();
  if (!val) return;
  inp.value = '';
  doAction(val);
}

render();
</script>
</body>
</html>`;
}
