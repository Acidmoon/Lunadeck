# Lunadeck

一套供个人自托管的 Web 与 Android 面板。服务端使用 DeepSeek Harness 发布的 Cordis 管理插件，客户端共享 Vue 界面，安卓端通过 Capacitor 调用设备能力。

- 版本格式为 `YY.MM.DD.n`，按 Asia/Shanghai 自然日从 1 递增。
- 构建产物不绑定任何实例。域名、登录凭据、设备清单与第三方接入信息仅在部署时设置。
- 服务默认只监听本机，公网入口需要启用 HTTPS 的反向代理。

本项目自有代码使用 MIT 许可，依赖保留各自许可。
