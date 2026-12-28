# 发版

## 一次性准备

在发布机安装 GitHub CLI、Android SDK Build Tools 36、Java、Node.js、Python 3、tar 和 unzip。下文默认使用 `~/.config/lunadeck`，可用 `LUNADECK_HOME` 修改。只在自己控制的仓库与工作树上运行发布脚本。

1. 在 `private/` 中保存 PKCS#12 格式的 `android.p12`，别名为 `release`，把密码放在 `keystore-pass` 的第一行。密钥库与密钥使用同一密码。
2. 为界面更新创建 P-256 签名密钥 `hotupdate.pem`，把对应公钥导出为 SPKI DER，单行 Base64 保存为 `hotupdate.pub`。将这段公钥写入 GitHub Actions 仓库变量 `OTA_PUBLIC_KEY`。没有此变量时，构建的 APK 禁用热更新。
3. 给目录设置 `0700`、密钥文件设置 `0600` 并离线备份签名材料。仅把公钥上传到构建环境，禁止把私钥、连接配置或登录口令提交到仓库。发布者需要保管同一套签名密钥，后续 APK 才能覆盖安装。
4. 在 `private/deploy` 创建本机可执行部署脚本。脚本依次接收制品目录、版本号、提交 SHA。由它校验部署隐私、传输服务端包、原子切换当前目录，执行登录与匿名检查，放置 CDN 文件和更新清单，上传已签名 APK 到私有存储并校验回读结果。任一步失败则返回非零状态。此入口仅在发布机执行。

## 发布一次变更

先检查并暂存需要提交的文件。推送主分支后 [Build 工作流](../.github/workflows/build.yml) 会执行类型检查、编译和 HTTP 联调，再构建未签名的 Android 包。日常发版使用以下命令。

```sh
export ANDROID_BUILD_TOOLS=/path/to/sdk/build-tools/36.0.0
tools/ship.sh "说明本次变更"
```

脚本根据线上标签计算 `YY.MM.DD.n`，使用上海时区，序号从 1 开始。Android 的数字版本取 `YYMMDD × 1000 + n`。脚本等待指定提交的构建成功，下载匹配的制品，核对公钥、权限和多端资源，签名后调用私有部署脚本。部署成功后才创建 GitHub Release。已有提交且尚未创建发行标签时，使用 `tools/ship.sh --resume` 继续。已经发布的版本禁止覆盖。

## 热更新

Android 登录后会请求需要鉴权的 `/api/update`。升级包位于同一 HTTPS 域名的 `/releases/<版本号>.zip`，请求中不带会话。清单只允许界面资源升级。它包含版本、原生运行时版本、压缩包长度、SHA-256 和 ECDSA 签名。签名的 UTF-8 消息按 `Lunadeck|版本|运行时|长度|摘要` 拼接。

原生端确认签名、递增版本、下载长度与摘要后，在应用私有目录中解压。首次加载新资源需要界面报告启动完成，下次启动时会放弃未确认版本。发生原生接口不兼容的变更时增加 `android/app/build.gradle` 的 `WEB_RUNTIME` 值，并分发新 APK。系统浏览器、相机、Android 权限和原生依赖的变更都需要重新安装 APK。
