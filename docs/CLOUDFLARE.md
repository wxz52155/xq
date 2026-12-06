# Cloudflare 部署与排查

线上地址：https://xq.nanpo.cc/ 。项目现在使用 Workers Static Assets + Durable Objects，好友房间需要 Worker 后端；仅上传静态文件到 Pages 无法使用房间功能。

## 构建与部署

需要 Node.js 22.12+。首次安装后执行：

```sh
npm ci
npm run build
npx wrangler login
npm run deploy:workers
```

`npm run build` 会生成 Cloudflare 绑定类型、检查前后端类型、下载并核验固定 AI 引擎、生成带版本的离线缓存，并检查文件大小。`wrangler.jsonc` 包含：

- `xq` Worker 与 `xq.nanpo.cc` 自定义域名。
- `ASSETS` 静态资源与 `/api/*` 优先进入 Worker 的路由。
- `ROOMS`：每个六位房间码对应一个 SQLite Durable Object，首次部署通过 `rooms-v1` migration 创建。
- `ROOM_LIMITER`：每个来源 IP 每分钟最多 40 次房间 HTTP 操作，限制创建与猜码。
- 日志与抽样追踪。请求凭据不放在 URL 中。

在 Workers Builds 中，构建命令为 `npm run build`，部署命令为 `npx wrangler deploy`。本项目无需 AI API Key。构建需能访问 npm 与 Pikafish 官方固定资源地址。

## 本地联调与测试

```sh
npm run build
npm run dev:rooms
# 直接打开 http://127.0.0.1:8787/，在另一个终端运行：
npm run test:rooms
npm test
```

`npm run dev` 提供 Vite 热更新，并将 `/api` 和 WebSocket 代理到 8787。后端需保持运行。

## 房间与语音

创建房间后自动分配六位数字码，完整邀请链接格式为 `https://xq.nanpo.cc/?room=123456`。每个房间两位棋手，有效期 24 小时。浏览器本地保存各自席位凭据，刷新后自动重连；第三位棋手无法加入。Cloudflare 暂存当前房间棋谱、执子和协商状态，过期自动清理；历史棋谱继续保存在浏览器。

棋步由服务端校验轮次、合法走法和局面，再同步给双方。悔棋、求和与重新开局需要对方同意，重开后房间码不变。断线时棋盘暂停，自动尝试重连。

麦克风默认关闭，仅在点击“开启麦克风”后调用 `getUserMedia`。关闭按钮、离开房间和断线会停止实际音轨；迟到的授权也会立即释放音轨。`Permissions-Policy` 只允许本站申请麦克风，禁用摄像头。语音通过 WebRTC 加密直连，Cloudflare 仅转发协商信令，不录音。接收语音被浏览器自动播放策略拦截时，界面提供“播放好友语音”按钮。

默认使用 Cloudflare 公共 STUN。严格 NAT 或企业防火墙下，语音可能无法直连；界面会提示重试或切换网络，走棋仍通过 WebSocket 正常同步。当前没有配置付费 TURN 中继。

## 音效与中文报棋

“设置”中可独立开关棋子拟音和趣味中文喊话，并按场景试听主音效 / 备用。使用用户提供的音效包 MP3，57 类事件、372 个混合 / 纯人声 / 拟音资源共约 7.9 MiB。网页内嵌的 183 条混合音频已与原文件逐字节核对。没有浏览器 TTS 或旧版系统声音回退。

普通访问只下载用到的音频；“准备离线对弈”会缓存完整选定素材。生产构建按 `public/audio/manifest.json` 验证全部音效文件的 SHA-256。来源说明随站点发布于 `/audio/ATTRIBUTION.txt`，具体台词选择见 [AUDIO.md](AUDIO.md)。

## 发布验收

1. 运行 `npm test` 与 `npm run build`，再用 `npx wrangler deploy --dry-run` 检查打包。
2. `node scripts/test-rooms.mjs https://xq.nanpo.cc` 测试真实双端 WebSocket：两席、满员、错误凭据、轮次、同步走棋、悔棋、语音信令、断线与重连、同房间重开。
3. 两台真实设备分别创建 / 打开邀请链接或输入房间码，确认棋盘与执子正确。
4. 两侧手动允许麦克风，确认能互相听见；关闭后不再收音。测试拒绝权限、扬声器播放按钮与离开房间。
5. 测试各场景音效试听、两种棋 AI 应手及离线准备。房间和语音需要网络，本地 AI 对弈可离线。

## 常见问题

- **找不到房间**：确认输入六位数字；房间 24 小时过期，过期后由好友重新创建。
- **房间满员**：已经有两位棋手。重新进入时使用原浏览器，不清除本站数据。
- **同一浏览器开两个标签页**：共用席位凭据，新标签会替换旧连接。测试双人请用不同设备或浏览器配置文件。
- **麦克风不弹授权**：通过 HTTPS 打开；检查地址栏麦克风权限。好友进入房间后按钮才可开启。
- **能下棋但语音连接失败**：重连语音或换网络；严格 NAT 需另外接入 TURN。
- **看不到新功能**：刷新页面；离线服务安装新版后会自动接管，原有棋谱会保留。
- **国内访问**：需在实际网络验收，自定义域名不保证所有运营商均可达。

参考：[Workers Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)、[Durable Objects WebSocket Hibernation](https://developers.cloudflare.com/durable-objects/best-practices/websockets/)、[Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/)。
