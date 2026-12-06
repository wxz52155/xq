# 弈间 · 中国象棋与国际象棋

全中文、响应式的网页棋室。支持中国象棋与国际象棋的本地 AI、双人同屏、WebRTC 连接码直连，面向 Cloudflare Pages / Workers 静态部署。

## 已实现

- 中国象棋：复用并注明来源的 chess-train 规则核心，接入真正的 Pikafish 单线程 WASM + NNUE。
- 国际象棋：chess.js 规则 + Stockfish 19 Lite 单线程 WASM。支持王车易位、吃过路兵、四种升变。
- 五档 AI：入门、简单、普通、困难、大师，组合 Skill Level、搜索深度和思考时限，不使用随机走法冒充引擎。
- 双人同屏：固定视角、轮流翻转、面对面棋子朝向。
- 好友直连：压缩邀请码 / 应答码，双方走法与局面校验、心跳、断线暂停、重新交换连接码恢复。
- 联机悔棋、求和、重开需要对方同意，真人模式不提供 AI 提示。
- IndexedDB 自动保存，棋谱回放、继续、JSON 导入导出、国际象棋 PGN 导入导出。
- 中文 SVG 棋盘与自绘 SVG 国际象棋棋子，浅色 / 深色主题，音效和辅助落点。
- PWA：设置中点击“准备离线对弈”，资源 SHA-256 校验、缓存及两种引擎短搜索自检成功后才显示离线就绪。

首版只包含以上两种棋。杀法、残局和开局训练是后续版本范围。

## 开发

Node.js 22.12+（推荐 Node 22 LTS），npm。

```sh
npm ci
npm run engines
npm run dev
```

首次执行 `engines` 会从官方地址下载固定版本 Pikafish（总计约 4.6 MiB），并从固定 npm 包中提取 Stockfish Lite（约 1.8 MiB）。所有文件校验 SHA-256。运行站点时不从第三方 CDN 加载引擎、字体或棋子素材。

```sh
npm test
npm run typecheck
npm run build
npm run preview
```

生产输出为 `dist/`。构建会检查每个文件均小于 Cloudflare 的 25 MiB 限制，并生成带内容版本的 Service Worker 离线清单。开发模式不注册 Service Worker；离线验证请使用生产预览。

## Cloudflare 部署

完整步骤见 [docs/CLOUDFLARE.md](docs/CLOUDFLARE.md)。

### Pages 连接 GitHub

在 Cloudflare Dashboard 中选择 **Workers & Pages → Create application → Pages → Connect to Git**，选择本仓库。

| 配置 | 值 |
| --- | --- |
| 生产分支 | `main` |
| 框架 | React (Vite) / None |
| 构建命令 | `npm run build` |
| 输出目录 | `dist` |
| 根目录 | 留空 |
| Node 环境变量 | `NODE_VERSION=22` |

无需数据库、游戏服务器、AI API Key 或 Pages Functions。静态资源由同一 Cloudflare 站点提供。

也可以先在已登录 Cloudflare 的本机执行：

```sh
npm run deploy:pages
# 或部署为 Workers 静态站点
npm run deploy:workers
```

默认项目名为 `xq`。Pages 项目名称可在 `package.json` 的 `deploy:pages` 中修改，Workers 名称可在 `wrangler.jsonc` 中修改。

Cloudflare 默认子域的国内访问情况取决于网络，不能保证所有地区可达。面向国内使用时建议绑定自己的域名，并在实际使用网络验收。项目不依赖 Vercel。

## 好友联机

1. 邀请方新建“好友联机”对局，选择棋种和执子。
2. 点击“生成邀请连接码”，完整发送给好友，保持页面打开。
3. 好友进入联机弹窗的“加入好友”，粘贴邀请码，生成应答码并发回。
4. 邀请方粘贴应答码并点击“完成连接”。

连接码是完整 SDP / ICE 信息的压缩编码，长度通常上千字符，**不是六位房间码**。本项目没有信令服务器或房间数据库。默认使用 Cloudflare 公共 STUN 发现公网地址；棋步通过 WebRTC DataChannel 传输。

STUN 不保证所有 NAT、运营商和公司防火墙都允许直连。高级连接选项接受标准 `RTCIceServer[]` JSON，可填入自己的短期 TURN 凭据；凭据只存在当前页面内存。**不要填入 Cloudflare TURN API 密钥，不要把长期凭据提交到 GitHub。**

刷新、切换网络或锁屏可能中断连接。双方保持相同棋谱，重新生成邀请和应答码可重连；不一致时拒绝静默覆盖。重连前有一方走棋尚未同步时，需要保留棋谱并重新开局。

本模式用于朋友休闲对弈，不是具有服务端裁判和防作弊的排位系统。

## 规则边界

- 中国象棋：将死 / 困毙判负；三次重复判和；单方持续将军造成重复则长将方判负；连续 60 回合无吃子判和。长捉等复杂棋例不做完整赛事裁决，应用“玩法说明”明确展示。
- 国际象棋：使用 chess.js 判定合法走法和终局。三次重复与五十回合规则在休闲模式自动判和；不同于比赛中的和棋申请流程。
- 无计时、账号、排位、观战和云同步。浏览器清除本站数据后，本地棋谱与缓存会丢失，请导出备份。

## 结构

```text
src/
  App.tsx              棋桌、设置、棋谱与对局交互
  Board.tsx            SVG 棋盘、棋子、点击与拖动
  game.ts              双棋种规则适配与棋谱校验
  engine.ts            引擎 Worker、UCI、难度与取消
  peer.ts              无信令连接码 / WebRTC 协议
  offline.ts           离线校验和引擎自检
  storage.ts           IndexedDB
  rules/xiangqi.ts     来源于 chess-train 的规则核心
scripts/
  prepare-engines.mjs   下载固定构建并校验
  check-dist.mjs        Cloudflare 限制检查、离线清单
public/
  engines/             同源引擎资源（构建准备）
  licenses/            随站点提供的许可证与来源
  sw.js                Service Worker 模板
```

## 开源与来源

本项目按 **GPL-3.0-only** 发布。中国象棋规则来自 [chuccp/chess-train](https://github.com/chuccp/chess-train)，固定参考提交 `43cde5c6470736a48678f6f873c8268b2f0d6ba2`。本项目重新实现 UI、双棋种适配、联机与构建流程，并在规则适配层增加单方长将判负。

- [Pikafish](https://github.com/official-pikafish/Pikafish)：GPL-3.0，引擎固定版本 `dev-20240226-98b20a33`。官方浏览器构建保持未修改。
- [Pikafish 网络权重](https://github.com/official-pikafish/Networks)：适用独立 NNUE-License，免费非商业使用；本版本不包含广告或付费功能。
- [Stockfish.js](https://github.com/nmrugg/stockfish.js)：GPL-3.0，固定 npm `stockfish@19.0.1`，选用 Lite 单线程构建。
- [chess.js](https://github.com/jhlywa/chess.js)：BSD-2-Clause。
- React：MIT；Lucide：ISC。自绘棋盘和棋子随项目代码以 GPL-3.0 发布。

完整声明和源码获取方式随站点发布于 `public/licenses/THIRD-PARTY.txt`。部署此项目时请一并保留许可及源码入口。
