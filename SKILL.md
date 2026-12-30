---
name: card2game
description: 独立运行的 Card2Game 创作规范：把角色卡、小说片段、设定、图片或照片编译成可玩的 GamePackage JSON，默认通过 card2game.pages.dev 的 PixVerse 免费赞助代理生成动态素材（带渠道/作品归因与 BYOK/静态回退），并一键发布到 https://card2game.pages.dev/ 短链或导出 .c2g.json。
---

# Card2Game · 独立 CodeAgent / Red Skill 制作规范

适用对象：Claude Code、Codex、Cursor、Grok CLI 等本地 CodeAgent。
完全独立运行在 `https://card2game.pages.dev/`，**免登录、不依赖任何外部游戏平台**。

- **PixVerse 动态素材免费额度**：通过 `scripts/gen-pixverse.mjs` 默认走 `https://card2game.pages.dev/api/pixverse` 赞助代理（每位创作者 $5 免费真实计费额度，自动按 `--source` 与 `--game` 记录渠道与作品归因）。
- **优雅回退**：当免费额度用完（HTTP `402`）或触发全站每日安全上限（HTTP `503`）时，若本机设置了 `PIXVERSE_API_KEY` 会自动回退 BYOK；若无 Key，加 `--allow-static-fallback` 可直接回退静态 WebP 立绘/底图，不中断构建。

## 1. 工作流程

1. **读素材**：收集用户给的所有文件与文字（PNG/JSON 角色卡、小说、聊天记录、设定、参考图、场景照片）。先列出：主角、配角、场景、核心冲突、语气。
2. **定玩法壳**：`shellMode` 三选一
   - `theater`：剧情对话（默认）
   - `adventure`：探索解谜（多地点、物品、线索）
   - `raising`：养成日程（数值成长、日程推进）
3. **写 GamePackage**：按第 2 节结构输出 `game.json`。
4. **生成视觉与动态资产（可选但推荐）**：
   - 角色立绘：半身或全身，干净背景，导出 WebP。
   - **PixVerse 动态循环（赞助代理优先）**：
     ```bash
     # 图生视频（i2v，推荐用锁定的静态立绘或场景图起手）
     node scripts/gen-pixverse.mjs \
       --image portrait.webp \
       --prompt "Subtle gentle breathing, occasional calm blink, soft warm rim light" \
       --source red-skill --game my-game-001 \
       --allow-static-fallback --out idle_raw.mp4

     # 文生视频（t2v，用于场景氛围循环）
     node scripts/gen-pixverse.mjs \
       --prompt "Rainy piano room at night, warm lamp reflection on wet window, subtle loop" \
       --aspect 16:9 --duration 5 --source red-skill --game my-game-001 \
       --allow-static-fallback --out loop_piano_room.mp4
     ```
   - 透明角色待机循环：做成左右并排的 SBS 视频（左 RGB，右 alpha 蒙版），写到 `cast[].idleLoopUrl` 并设 `idleKind: "sbs"`。动作要小、符合人设：轻微呼吸、偶尔眨眼、很淡的笑意；不要大幅转身或夸张表情。
   - 3DGS 空间场景：播放器已内置 WebGL2 3DGS 渲染（支持 `.spz` / `.splat` / `.ply`，无需 COOP/COEP）。如有紧凑重建文件（建议 <= 3–5 MB），写到 `locations[].splatUrl`，低配设备会自动回退 2D 底图；没有就不要编造。
5. **自检**：`node scripts/push-game.mjs game.json --check`
6. **独立发布**（二选一）：
   - 推送拿短链：`node scripts/push-game.mjs game.json`，直接获得 `https://card2game.pages.dev/?g=<id>` 游玩链接与 `editToken`。
   - 本地文件：把 `game.json` 或 `.c2g.json` 交给用户，在网站「我的作品 → 导入存档」打开：
     ```json
     { "format": "card2game-save-v1", "version": 1, "exportedAt": "2026-01-01T00:00:00.000Z", "game": { } }
     ```
7. **迭代 / 清理**：
   - 原地更新：`node scripts/push-game.mjs game.json --id <id> --token <editToken>`
   - 删除作品：`node scripts/push-game.mjs --delete --id <id> --token <editToken>`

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
- 图片和视频可以用 https URL，也可以直接写本地文件路径（相对 game.json 所在目录，或绝对路径）。`push-game.mjs` 发布时会自动把本地图片、SBS 待机视频、场景循环视频、音频和 3DGS（`.splat` / `.spz` / `.ply`）文件上传到 R2 素材托管，并改写成 `https://card2game.pages.dev/api/assets/...` 链接（单个文件上限 25 MB；加 `--no-upload-assets` 可关闭）。整个 JSON 包发布时必须小于 1.5 MB，不要内嵌大体积 base64（大的 `data:` 图片也会被自动转存到 R2）。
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
- [ ] 每个主要角色有立绘；优先用 `gen-pixverse.mjs` 补齐克制的动态循环（额度用尽时平滑回退静态立绘）。
- [ ] 每个场景有底图；用户给了场景照片且能重建时，附 3DGS 引用。
- [ ] `systemPrompt` 写清人物关系、说话方式、数值变化规则。
- [ ] `node scripts/push-game.mjs game.json --check` 通过。
- [ ] 推送后打开 `https://card2game.pages.dev/?g=<id>` 实际玩一回合，确认台词自然、图片能加载。

## 5. CLI 速查（零依赖，Node 18+）

```bash
# PixVerse 动态素材（默认走 card2game.pages.dev 赞助代理，自动归因）
node scripts/gen-pixverse.mjs --prompt "..." --source cli --game my-game --out loop.mp4
node scripts/gen-pixverse.mjs --image bust.webp --prompt "..." --source red-skill --game my-game --out idle.mp4
node scripts/gen-pixverse.mjs --usage                 # 查看当前访客剩余免费额度
node scripts/gen-pixverse.mjs --stats                 # 查看各渠道/作品归因统计

# 发布与管理短链
node scripts/push-game.mjs game.json                  # 新建，返回 id、editToken、Play 链接（自动上传本地素材到 R2）
node scripts/push-game.mjs game.json --no-upload-assets  # 新建，但不上传本地素材
node scripts/push-game.mjs game.json --check          # 只校验
node scripts/push-game.mjs game.json --id ID --token TOKEN     # 原地更新
node scripts/push-game.mjs --delete --id ID --token TOKEN      # 删除短链
```

默认地址为 `https://card2game.pages.dev`，均可用 `--base` 覆盖。
