# Cloudflare 部署与排查

项目为 Vite 静态应用，AI 在用户浏览器的 Worker 中运行。Cloudflare 负责分发网页和引擎文件，不负责计算 AI 或中转对局。

## 推荐：Cloudflare Pages Git 集成

1. 在 Cloudflare 控制台进入 Workers & Pages，创建 Pages 项目并连接 GitHub 仓库 `wxz52155/xq`。
2. 生产分支 `main`，根目录留空，构建命令 `npm run build`，构建输出目录 `dist`。
3. 设置环境变量 `NODE_VERSION=22`，保存并部署。
4. 构建日志应出现“引擎资源校验完成”和“Cloudflare 检查通过”。
5. 在项目 Custom domains 中绑定自有域名，根据 Cloudflare 提示完成 DNS 验证。

构建环境必须允许下载 npm 依赖与 `https://ai.pikafish.org/wasm/` 固定资源。下载仅发生在构建时；玩家打开网页后不需要访问该来源。脚本对文件哈希不符会直接失败，不会悄悄发布损坏引擎。

`public/_headers` 和 `public/_redirects` 会复制到输出目录，用于安全响应头、WASM 类型与 SPA 回退。两种引擎均为单线程，不需要 SharedArrayBuffer 或 COOP / COEP。

## 本机上传 Pages

```sh
npm ci
npx wrangler login
npx wrangler pages project create xq --production-branch main
npm run deploy:pages
```

如果 Pages 项目已经存在，不需要重复创建。`deploy:pages` 命令会先完成生产构建，再上传 dist。项目名不是 `xq` 时改用：

```sh
npm run build
npx wrangler pages deploy dist --project-name 你的项目名称
```

## Workers 静态部署

Cloudflare 也支持通过 Workers 托管静态应用，仓库提供 `wrangler.jsonc`：

```sh
npm ci
npx wrangler login
npm run deploy:workers
```

使用 Cloudflare Workers Git 构建时，构建命令设为 `npm run build`，部署命令设为 `npx wrangler deploy`。项目不需要 Worker 脚本或数据库绑定；`assets.directory` 指向 `dist`，SPA 回退由配置处理。

## 国内网络

Cloudflare 与 Vercel 是独立的部署平台，项目没有 Vercel 依赖。但 `pages.dev`、`workers.dev` 或某个出口 IP 在不同网络中的连通性可能变化。自有域名和真实网络验收仍然需要，不能仅依据“构建成功”认定国内可访问。

运行时不使用 Google 字体、jsDelivr、unpkg 或远端 AI 服务。STUN 默认使用 `stun.cloudflare.com:3478`，仅好友联机时需要；其可达性也要在实际网络测试。

## 发布后验收

1. 打开自有域名，确认没有页面、JS、WASM 的 404。
2. 中国象棋执红走“炮二平五”，确认 Pikafish 合法应手；国际象棋走 e2-e4，确认 Stockfish 应手。
3. 切换至少两档难度，确认对局可继续。
4. 用两台设备互换邀请和应答码，测试双方各走一步、悔棋协商与求和。
5. 刷新并重新交换码，确认相同棋谱可重连。
6. 在设置里点击“准备离线对弈”，等待校验和两种引擎自检成功，再断网关闭、重新打开站点，测试 AI 对战。
7. 检查手机竖屏、横屏、平板和电脑，确认页面无横向溢出，棋盘不被弹窗或操作按钮覆盖。

## 常见问题

- **构建下载超时**：检查构建环境能否访问 npm 与官方引擎来源，重新触发构建。不要跳过哈希验证。
- **上传文件超过 25 MiB**：确保使用准备脚本挑选的 Stockfish Lite，而不是约 95 MB 的完整模型。
- **AI 请求返回 HTML**：通常是引擎文件缺失，被 SPA 回退重写为首页。确认执行了 `npm run build`，且完整上传 dist。
- **旧页面缓存**：关掉其他本站标签页后重新打开；新 Service Worker 在旧页面退出后接管。必要时清除本站缓存，但先导出棋谱。
- **联机一直连接中**：确认交换的是当前邀请 / 应答码，双方未刷新。换网络尝试；严格 NAT 可在高级连接选项配置短期 TURN 凭据。
- **离线准备失败**：先确保 HTTPS、存储空间足够且不是限制缓存的隐私模式。只有看到“离线就绪”后才可依赖离线使用。

## 官方资料

- [Cloudflare Pages 构建配置](https://developers.cloudflare.com/pages/configuration/build-configuration/)
- [Pages 资源限制](https://developers.cloudflare.com/pages/platform/limits/)
- [Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/)
- [Cloudflare STUN / TURN](https://developers.cloudflare.com/realtime/turn/)
