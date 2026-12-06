# 弈间 · 中国象棋与国际象棋

全中文、响应式的网页棋室。支持中国象棋与国际象棋的本地 AI、双人同屏、六位数字房间码 / 完整邀请链接和房间语音，部署于 Cloudflare Workers + Durable Objects。

## 已实现

- 中国象棋：复用并注明来源的 chess-train 规则核心，接入真正的 Pikafish 单线程 WASM + NNUE。
- 国际象棋：chess.js 规则 + Stockfish 19 Lite 单线程 WASM。支持王车易位、吃过路兵、四种升变。
- 五档 AI：入门、简单、普通、困难、大师，组合 Skill Level、搜索深度和思考时限，不使用随机走法冒充引擎。
- 双人同屏：固定视角、轮流翻转、面对面棋子朝向。
- 好友房间：自动六位数字码、完整邀请链接，服务端校验走棋、断线暂停、刷新重连，每间两人，24 小时过期。
- 房间语音：手动授权麦克风、开关收音、好友麦克风状态，WebRTC 加密语音，不录制。
- 联机悔棋、求和、重开需要对方同意，真人模式不提供 AI 提示。
- IndexedDB 自动保存，棋谱回放、继续、JSON 导入导出、国际象棋 PGN 导入导出。
- 中文 SVG 棋盘与自绘 SVG 国际象棋棋子，浅色 / 深色主题，落子 / 吃子音效、中文报棋和辅助落点。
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

线上地址：[xq.nanpo.cc](https://xq.nanpo.cc/)。完整步骤见 [docs/CLOUDFLARE.md](docs/CLOUDFLARE.md)。

```sh
npm ci
npm run build
npx wrangler login
npm run deploy:workers
```

构建命令 `npm run build`，部署命令 `npx wrangler deploy`。配置中包含房间 Durable Object、限流、静态资源和自定义域名；仅静态 Pages 部署无法提供房间服务。两种 AI 仍在玩家浏览器运行，无需 AI API Key。

## 好友房间与语音

1. 新建对局，选择“好友联机”，点击“创建房间”。
2. 复制完整邀请链接发给好友；也可仅发送六位数字房间码。
3. 好友打开邀请链接后点“加入房间”，或点棋桌的“加入房间”并输入房间码。无需应答码。
4. 双方入座后直接下棋；需要语音时，各自点击“开启麦克风”并允许浏览器授权。随时关闭，离开房间后停止收音。

房间限两人、有效期 24 小时，刷新后凭原浏览器的席位凭据重连。当前棋谱由 Cloudflare 暂存并校验；历史棋谱保存在本机。重新开局需双方同意，房间码保持不变。同一浏览器的多个标签页共享席位；测试两人请用不同设备或浏览器配置文件。

语音不录制，默认通过 Cloudflare STUN 协助 WebRTC 直连。严格 NAT / 企业网络可能阻断语音，界面会提示重连；走棋不受影响。当前没有配置付费 TURN 中继。

## 棋子拟音与趣味中文喊话

使用用户提供的 boardgame-funny-sfx-pack 2：已按试听网页备注接入 57 类场景，主音效配 1–2 个语义匹配的备用喊话，后续同事件随机切换并避免连续重复。普通走子使用棋子专属音效，吃子、将军、过河、易位、升变和操作反馈分别处理，不使用系统 TTS 朗读坐标。设置中可独立开关拟音 / 趣味喊话，并按场景连续试听备用音效。素材按需加载，准备离线时完整缓存。详见 [音效场景映射](docs/AUDIO.md)。

## 规则边界

- 中国象棋：将死 / 困毙判负；三次重复判和；单方持续将军造成重复则长将方判负；连续 60 回合无吃子判和。长捉等复杂棋例不做完整赛事裁决，应用“玩法说明”明确展示。
- 国际象棋：使用 chess.js 判定合法走法和终局。三次重复与五十回合规则在休闲模式自动判和；不同于比赛中的和棋申请流程。
- 无计时、账号、排位、观战和长期云棋谱；房间当前局面只保留 24 小时。浏览器清除本站数据后，本地棋谱与缓存会丢失，请导出备份。

## 结构

```text
src/
  App.tsx              棋桌、设置、棋谱与对局交互
  Board.tsx            SVG 棋盘、棋子、点击与拖动
  game.ts              双棋种规则适配与棋谱校验
  engine.ts            引擎 Worker、UCI、难度与取消
  peer.ts              房间 WebSocket、重连与席位凭据
  voice.ts             手动麦克风与 WebRTC 语音
  sound.ts             落子音效与中文报棋
  room-protocol.ts     前后端共用房间协议
  offline.ts           离线校验和引擎自检
  storage.ts           IndexedDB
  rules/xiangqi.ts     来源于 chess-train 的规则核心
worker/
  index.ts             房间 API、Durable Object、WebSocket 与过期清理
  room-model.ts        轮次校验与双人协商
scripts/
  prepare-engines.mjs   下载固定构建并校验
  check-dist.mjs        Cloudflare 限制检查、离线清单
public/
  audio/               同源中文语音素材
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
