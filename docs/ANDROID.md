# 弈间原生 Android

`android/` 是独立 Android 原生应用，Java 17、原生 View / Canvas、原生 ELF Fairy-Stockfish、本机 MediaPlayer、原生 WebRTC、OkHttp WebSocket。没有 WebView、Capacitor、Cordova、网页渲染器或嵌入 WASM。

Android 8.0+；支持 arm64-v8a、armeabi-v7a、x86_64，手机和平板按窗口宽高自适应。保留中国象棋、国际象棋、五档本地 AI、2–5 秒随机出棋、同屏/面对面、全屏、走子滑动、中文音效、六位房间与邀请链接、联机协商、手动麦克风、本机棋谱、回放、JSON/PGN 导入导出和 APK 更新。安卓端使用固定提交的 Fairy-Stockfish 原生多棋种引擎；网页端仍是 Pikafish / Stockfish WASM，两端引擎强度不完全一致，但走法与 FEN 通过交叉局面校验。

## GitHub 编译

工作流 `.github/workflows/android.yml` 在 Android 源码变更推送主分支时自动构建，也可以在 Actions 的 **Native Android APK → Run workflow** 手动运行。

1. 准备官方 JDK、Android SDK/NDK 和 Gradle。
2. 拼合并校验仓库内音效源素材，复制到 APK 离线资源。
3. 基于网页规则生成 668 个确定性随机与特殊走法局面，核对原生合法走法集合和走后 FEN。
4. 编译三种 CPU 的原生 Fairy-Stockfish，可离线运行；包含对应源代码和许可。
5. 运行 Java 单元测试、Android Lint、生成 APK 与测试 APK。
6. 在手机、平板两种 Android 模拟器中检查原生棋盘绘制和两种离线 AI 的合法应手。

构建的 `yijian-native-apk` artifact 包含可安装的调试预览 APK 和测试报告。正式签名配置完成后，自动发布 GitHub Release APK 和 `update.json`。调试预览版不作为应用内正式更新渠道。

## 正式签名与应用内更新

安卓覆盖升级必须始终使用同一私钥。以下仓库 Actions secrets 由仓库所有者配置，禁止将私钥放入公开仓库或日志：

- `ANDROID_KEYSTORE_BASE64`：PKCS12 签名文件的 Base64。
- `ANDROID_KEYSTORE_PASSWORD`：签名文件密码。
- `ANDROID_KEY_ALIAS`：别名，默认 `yijian`。
- `ANDROID_KEY_PASSWORD`：私钥密码；留空时使用签名文件密码。

配置后下一次构建发布 `android-v1.0.N`，包含 `yijian-android.apk`、SHA-256 更新清单和对应原生引擎源码。更新下载前后检查官方 HTTPS 地址、完整 SHA-256、包名、版本递增、与已安装应用一致的签名。只有全部通过才调用系统安装器；安装需要用户确认。应用不申请静默安装、文件系统全盘访问或设备管理员权限。

应当妥善备份同一签名文件；丢失后无法继续覆盖升级现有安装。APK 更新逻辑读取 GitHub 正式 Release，不发布未签名包，也不拿每次临时生成的调试密钥充当正式身份。

## 联机与隐私

与 `https://xq.nanpo.cc` 使用同一房间服务和协议，支持原生端与网页互相对战。席位凭据仅保存在应用私有存储。麦克风默认关闭，点击按钮后才请求系统权限并创建音轨；切后台、断线、离开房间时停止收音。没有摄像头权限。语音仍采用 STUN 直连，严格 NAT 可能需要 TURN，当前未配置 TURN。

## 验收范围

模拟器能验证原生编译、规则、绘制和离线 AI；真实安卓手机与平板上的双端语音、触摸手感、外部安装授权和跨版本覆盖升级仍需设备验收。不要把构建成功等同于所有实机流程已验证。
