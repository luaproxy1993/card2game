# Card2Game · 把角色卡与文游一键变成可玩游戏

独立运行在 Cloudflare Pages 的轻量互动游戏创作器、播放器与 CodeAgent CLI。免登录、不依赖任何外部平台，打开即可玩或推送成在线短链。

- **主站（Cloudflare Pages，含免费赞助代理与短链托管）**：[https://card2game.pages.dev/](https://card2game.pages.dev/)
- **静态镜像（GitHub Pages）**：[https://luaproxy1993.github.io/card2game/](https://luaproxy1993.github.io/card2game/)
- **CodeAgent / Red Skill 规范**：见 [`SKILL.md`](./SKILL.md)

## 核心特性

- **真·PNG/JSON 角色卡解析**：纯前端二进制读取 PNG `tEXt` / `iTXt`（`chara` / `ccv3`，兼容 V1/V2/V3），自动提取角色设定、世界书与立绘图片。
- **三种玩法壳 × 多套编辑级视觉主题**：`剧场陪伴` / `探索冒险` / `数值养成`，适配手机竖屏（Android Chrome）与桌面端，支持透明 SBS 角色循环与 WebGL2 3DGS 空间场景（`.splat` / `.spz` / `.ply`）。
- **自然口语中文规范**：内置编译器与导演提示词区分画面旁白与自然口语台词，杜绝舞台说明式 AI 腔。
- **独立在线短链 + 本地轻存档**：通过 Cloudflare Pages Functions + KV 发布 `https://card2game.pages.dev/?g=<id>` 短链，支持原地更新与 `.c2g.json` 轻存档。
- **R2 大文件素材托管**：`POST /api/assets` 上传立绘、SBS 循环视频、场景视频、音频与 3DGS（`.splat` / `.spz` / `.ply`）到 Cloudflare R2，`GET /api/assets/<key>` 以长缓存 + CORS + HTTP Range（iOS 视频拖动/流式播放）对外提供；`push-game.mjs` 发布时会自动把 JSON 里的本地素材文件和大体积 `data:` 图片上传到 R2 并改写成托管链接。
- **作者请客赞助代理 + 归因统计**：内置 DeepSeek（¥5/访客）与 PixVerse（$5/访客）真实用量账本与全站每日安全上限，按渠道（`cli` / `red-skill` / `web`）与作品 ID 自动记录归因；额度用尽可平滑回退自带 Key（BYOK）或静态素材。

## 独立 CLI 用法（零依赖，Node 18+）

```bash
# 1. 用赞助代理生成 PixVerse 动态素材（支持 t2v / i2v，自动归因）
node scripts/gen-pixverse.mjs --prompt "Rainy piano room at night, gentle loop" --source cli --game demo-01 --out loop.mp4
node scripts/gen-pixverse.mjs --image bust.webp --prompt "Subtle gentle breathing and blink" --source red-skill --game demo-01 --out idle.mp4

# 查看剩余免费额度与渠道/作品归因统计
node scripts/gen-pixverse.mjs --usage
node scripts/gen-pixverse.mjs --stats

# 2. 校验并发布到 https://card2game.pages.dev/
node scripts/push-game.mjs game.json --check
node scripts/push-game.mjs game.json                        # 本地图片 / SBS 视频 / 3DGS 文件自动上传到 R2
node scripts/push-game.mjs game.json --no-upload-assets     # 不自动上传素材
node scripts/push-game.mjs game.json --id <id> --token <editToken>
node scripts/push-game.mjs --delete --id <id> --token <editToken>
```

## 本地开发与部署

```bash
npm install
npm run dev
npm run build
npx wrangler pages deploy dist --project-name card2game
```

服务端代理位于 `functions/api/[[path]].js`，API Key 仅保存在 Cloudflare Pages Secrets，绝不进入前端代码或 Git 仓库。

## License

MIT
