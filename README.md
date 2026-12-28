# Lunadeck

供一个人自托管的个人面板，支持网页和 Android 9 及以上设备。所有实例都可以使用同一个安装包，首次连接时再配置站点。

| 组件 | 功能 |
| --- | --- |
| 设备监控 | 显示主机和远端设备的处理器、内存、磁盘、开机时长。双系统可以合并到一张卡片 |
| 网站入口 | 管理 HTTPS 书签。网页在新标签页打开，安卓端使用独立进程中的多标签浏览器 |
| 网站访问 | 按网站查看近 7 天或 30 天的请求次数和传输流量，可切换 Cloudflare 与源站统计 |
| 我的待办 | 添加、完成、重新打开或删除，手机和网页共享数据 |

服务端用 DeepSeek Harness 发布的 [Cordis](https://www.npmjs.com/package/@deepseek-ai/cordis) 管理内置插件。网页版可独立启停和重载四个组件，停用时保留数据。Vue 负责共享界面，[Capacitor](https://capacitorjs.com/) 把本地界面连接到 Android 原生功能。浏览器复用 [Mozilla Android Components](https://firefox-source-docs.mozilla.org/mobile/android/android-components/) 的浏览会话和标签页列表，网页由系统 WebView 渲染。

## 本机试用

安装 Node.js 24.13 或更新版本，在仓库根目录运行以下命令。首次初始化会生成随机口令，并写入只有当前用户可读的新文件。

```sh
npm ci
npm run check
npm run build
npm test
node dist/admin.mjs init data/owner.txt
npm start
```

打开 [本机面板](http://localhost:8174)，输入 `data/owner.txt` 中的口令。建议将口令转存到密码管理器，随后清理明文文件。服务端使用 SQLite 保存账号、会话摘要、数据与插件开关。`rotate` 命令重置口令，同时撤销所有会话。

## 手机连接

1. 为已部署的面板配置受信任的 HTTPS 域名。确保手机能够访问该地址。私有网络同样适用，手机需要先加入相应网络。
2. 在网页版登录，点击「配对手机」。使用安装包内的「扫描配对码」或「粘贴配对链接」。
3. 核对目标地址和设备名称。网页与手机显示相同的六位数字后，点击「数字一致，批准连接」。
4. 如果手机丢失，在网页版「登录与安全」移除该会话。退出当前设备会撤销其凭据。

配对邀请有效期为 120 秒，只能兑换一次。一旦关闭未批准的配对窗口，需要重新生成。手机端用 Android Keystore 保护会话，仅在面板原生请求中使用。第三方网页使用独立的浏览数据目录，网页自身的登录状态由浏览器管理。

## 部署与开发

[部署手册](docs/deploy.md) 说明运行环境、采集器和反向代理的配置。[发版说明](docs/release.md) 说明 GitHub Actions 构建、私钥保管和热更新流程。

公开发行物仅包含通用程序，不含个人设备、网址或默认账号。仓库自有代码使用 MIT 许可，第三方依赖保留各自许可。Mozilla 组件按 MPL 2.0 提供，对应版本的原始源码可在 [Mozilla Maven 仓库](https://maven.mozilla.org/maven2/org/mozilla/components/) 获取。
