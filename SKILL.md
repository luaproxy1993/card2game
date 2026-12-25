---
name: card2game
description: 把用户给的任意素材（角色卡、小说片段、设定、图片、照片）编译成 Card2Game 可玩的 GamePackage JSON，按示范作品标准写自然口语中文、配置 SBS 透明角色循环与可选 3DGS 场景引用，并推送到 card2game.pages.dev 或导出 .c2g.json。
---

# Card2Game · CodeAgent 制作规范

适用对象：Claude Code、Codex、Cursor、Grok CLI 等本地 CodeAgent。
目标：用户丢进来什么素材，都尽量做成和示范游戏同一水准的可玩作品：完整的 AI 角色 AVG 对话、动态角色立绘、可选 3DGS 场景。
成本：全部生成都用用户自己电脑上的模型与素材额度，不消耗 Card2Game 网站的体验额度。

## 1. 工作流程

1. **读素材**：收集用户给的所有文件与文字（PNG/JSON 角色卡、小说、聊天记录、设定、参考图、场景照片）。先列出：主角、配角、场景、核心冲突、语气。
2. **定玩法壳**：`shellMode` 三选一
   - `theater`：剧情对话（默认）
   - `adventure`：探索解谜（多地点、物品、线索）
   - `raising`：养成日程（数值成长、日程推进）
3. **写 GamePackage**：按第 2 节结构输出 `game.json`。
4. **做资产（可选但推荐）**：
   - 角色立绘：半身或全身，干净背景，导出 WebP。
   - 角色动态循环：左右并排的 SBS 视频（左半边 RGB，右半边 alpha 蒙版），写到 `cast[].idleLoopUrl`，并设 `idleKind: "sbs"`。动作要小、符合人设：轻微呼吸、偶尔眨眼、很淡的笑意；不要大幅转身或夸张表情。
   - 场景：静态底图 `backdropUrl`，可选场景循环 `locations[].idleLoopUrl`。
   - 3DGS：播放器已正式支持实时 WebGL2 3DGS 空间渲染（支持 `.spz` / `.splat` / `.ply`，无需 COOP/COEP）。如果用户提供了场景照片或视频，且本机可重建为紧凑的 `.spz` / `.splat` / `.ply`（建议 <= 3–5 MB），把可访问 URL 写到 `locations[].splatUrl`，播放时会自动在透明角色立绘后方渲染可拖动环顾的 3D 空间，并在加载期间或低配设备上平滑回退 2D 底图；没有就不要编造。
5. **自检**：`node scripts/push-game.mjs game.json --check`
6. **交付**（二选一）：
   - 推送拿短链：`node scripts/push-game.mjs game.json`，保存输出的 `id` 与 `editToken`。
   - 本地文件：把 `game.json` 交给用户，在网站「我的作品 → 导入存档」导入；也可以打包成 `.c2g.json`：
     ```json
     { "format": "card2game-save-v1", "version": 1, "exportedAt": "2026-01-01T00:00:00.000Z", "game": { } }
     ```
7. **迭代**：`node scripts/push-game.mjs game.json --id <id> --token <editToken>` 原地更新同一个链接。

## 2. GamePackage 结构

```json
{
  "id": "my-game-001",
  "title": "雨夜的旧琴房",
  "subtitle": "一句话副标题",
  "sourceLabel": "Card2Game CLI",
  "shellMode": "theater",
  "hudTheme": "obsidian_gold",
  "coverUrl": "https://.../cover.webp",
  "characterName": "沈砚",
  "characterRole": "琴房管理员",
  "activeCastId": "shen_yan",
  "cast": [
    {
      "id": "shen_yan",
      "name": "沈砚",
      "role": "琴房管理员",
      "personality": "话少，对人有距离，但会记得别人随口说过的事。",
      "speechStyle": "短句，少用称呼，偶尔反问。",
      "bustUrl": "https://.../bust_shen_yan.webp",
      "homeScene": "piano_room",
      "idleLoopUrl": "https://.../idle_shen_yan_sbs.mp4",
      "idleKind": "sbs"
    }
  ],
  "portraitUrl": "https://.../bust_shen_yan.webp",
  "backdropUrl": "https://.../bg_piano_room.webp",
  "worldSummary": "60-140 字世界观",
  "speechStyle": "整体口吻指南",
  "systemPrompt": "给 AI 导演的规则：人物关系、不能提前透露的秘密、数值变化边界。",
  "turn": 0,
  "timeLabel": "晚上九点",
  "objective": "弄清楚琴房里多出来的那把伞是谁的",
  "currentLocationId": "piano_room",
  "locations": [
    {
      "id": "piano_room",
      "name": "旧琴房",
      "description": "场景描述",
      "atmosphere": "安静、潮湿",
      "backdropUrl": "https://.../bg_piano_room.webp",
      "idleLoopUrl": "https://.../loop_piano_room.mp4",
      "splatUrl": "https://.../piano_room.splat"
    }
  ],
  "stats": [
    { "id": "trust", "label": "信任", "value": 20, "min": 0, "max": 100 }
  ],
  "statusTags": [{ "key": "天气", "value": "雨" }],
  "inventory": [],
  "currentNarration": "开场旁白，1-2 句，只写画面和动作。",
  "currentSpeaker": "沈砚",
  "currentSpeech": "开场台词，角色真正说出口的话。",
  "choices": [
    { "id": "c1", "label": "问他伞是谁的" },
    { "id": "c2", "label": "先把湿外套挂起来" },
    { "id": "c3", "label": "看看琴盖上的字" }
  ],
  "log": [],
  "createdAt": 1766000000000
}
```

字段说明：

- 必填：`title`、`characterName`、`locations`（至少 1 个，建议 2-4 个）。
- `hudTheme`：`obsidian_gold` · `parchment_ink` · `daylight_glass` · `slate_dossier` · `astral_velvet` · `neon_noir` · `crimson_court` · `market_amber`。
- 图片和视频请用 https URL，或相对路径。整个包必须小于 1.5 MB，不要内嵌大体积 base64。
- `splatUrl` 是可选的 3DGS 场景地址（支持 `.spz` / `.splat` / `.ply`），播放器已实时支持渲染并在 `☰` 菜单提供开关。

## 3. 中文文案硬性规范

1. 角色台词必须像真人开口说话：简短、口语、带情绪和人设分寸。好例子：「你别站水里，过来。」
2. 禁止在台词里复述环境、播报场景或写舞台说明。坏例子：「雨从圆窗打进来了。你先站到书架那边，离开地上的水。」
3. 画面、动作、神态、环境变化写进旁白（`narration` / `currentNarration`），台词只放角色说出口的话。
4. 选项写成玩家会做的动作或会说的话，6-14 字，彼此方向不同。
5. 不要用翻译腔、排比煽情或空泛总结。

## 4. 质量清单

- [ ] 标题、角色、场景都来自用户素材，没有替换成无关模板。
- [ ] 至少 2 个开场选项，开场旁白与台词符合第 3 节。
- [ ] 每个主要角色有立绘；有条件时配 SBS 动态循环，动作克制。
- [ ] 每个场景有底图；用户给了场景照片且能重建时，附 3DGS 引用。
- [ ] `systemPrompt` 写清人物关系、说话方式、数值变化规则。
- [ ] `node scripts/push-game.mjs game.json --check` 通过。
- [ ] 推送后打开 Play 链接实际玩一回合，确认台词自然、图片能加载。

## 5. 推送脚本

```bash
node scripts/push-game.mjs game.json                 # 新建，返回 id、editToken、Play 链接
node scripts/push-game.mjs game.json --check         # 只校验
node scripts/push-game.mjs game.json --id ID --token TOKEN   # 原地更新
node scripts/push-game.mjs save.c2g.json             # 也接受 .c2g.json 轻存档
```

默认推送到 `https://card2game.pages.dev`，可用 `--base` 改地址。脚本零依赖，需要 Node 18+。
