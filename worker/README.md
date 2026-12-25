# Card2Game「作者请客 + 短链持久化」安全代理（Cloudflare Worker）

提供三大能力，同时确保 `DEEPSEEK_API_KEY` 与 `PIXVERSE_API_KEY` 绝不进入前端或 Git 仓库：
1. `POST /api/chat`：DeepSeek 实时导演代理（单 IP 每日限流 60 次，`max_tokens <= 1200`）。
2. `POST /api/pixverse`：PixVerse 按需动态画面代理（单 IP 每日限流 3 次）。
3. `POST / GET / PUT /api/games`（需绑定 `GAMES_KV`）：为手机上传生成的作品分配 8 位短链 ID 与 `editToken`，生成 `?g=<id>` 直达游玩短链与 `?studio=<id>&token=<editToken>` 线上修改链接。

## 三步上线

1. **登录 Wrangler 并创建短链 KV**
   ```bash
   cd worker
   npx wrangler login
   npx wrangler kv namespace create GAMES_KV
   ```
   把返回的 `id` 取消注释并填进 `wrangler.toml` 的 `GAMES_KV` 块。

2. **写入服务端 Secret**
   ```bash
   npx wrangler secret put DEEPSEEK_API_KEY
   npx wrangler secret put PIXVERSE_API_KEY
   ```

3. **部署并接入前端**
   ```bash
   npx wrangler deploy
   ```
   拿到 Worker 地址后，在网页右上角「API 设置 → 作者请客」填入即可；或构建前端时指定 `VITE_SPONSOR_PROXY_URL=https://你的worker地址 npm run build` 令全站访客默认生效。
