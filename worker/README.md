# Card2Game「作者请客」安全代理（Cloudflare Worker）

不要把 `DEEPSEEK_API_KEY` 或 `PIXVERSE_API_KEY` 写进开源前端代码，否则几分钟内就会被爬虫盗刷。
通过这个极轻的 Cloudflare Worker，你可以把 Key 安全地存在 Cloudflare Secrets 里，同时带上：
- 域名 CORS 白名单（仅允许 `https://luaproxy1993.github.io` 和本地开发 `localhost`）
- 模型白名单与 `max_tokens <= 1200` 上限
- 单 IP 每日限流（DeepSeek 默认 60 次/天，PixVerse 默认 3 次/天）

## 三步上线

1. **安装并登录 Wrangler**
   ```bash
   cd worker
   npx wrangler login
   ```

2. **写入两个 Secret（不会出现在代码或 git 里）**
   ```bash
   npx wrangler secret put DEEPSEEK_API_KEY
   npx wrangler secret put PIXVERSE_API_KEY
   ```

3. **一键部署**
   ```bash
   npx wrangler deploy
   ```

部署后会拿到类似 `https://card2game-sponsor-proxy.<你的子域>.workers.dev` 的地址：
- 临时使用：在网页右上角「API 设置 → 作者请客」填入该地址即可；
- 默认开启给所有访客：构建前端时传入 `VITE_SPONSOR_PROXY_URL=https://你的worker地址 npm run build` 重新发布 `gh-pages`。
