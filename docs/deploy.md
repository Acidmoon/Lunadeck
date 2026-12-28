# 部署手册

## 服务器

从发行版下载 `server.tar.gz`，校验 `SHA256SUMS` 后解压到新的只读目录。创建不允许交互登录的系统用户 `lunadeck`。数据目录 `/var/lib/lunadeck` 归它所有，权限为 `0700`。把 `/opt/lunadeck/current` 指向该版本目录。根据 Node.js 的实际位置调整 [systemd 单元](../deploy/lunadeck.service)。

在 `/etc/lunadeck/server.env` 填写实例配置。使用 root 所有的 `0600` 文件。以下域名是保留示例，部署时替换。

```ini
PUBLIC_ORIGIN=https://dashboard.example.org
PORT=8174
DATA_DIR=/var/lib/lunadeck
TRUST_PROXY=1
NODE_LABEL=主机
```

以服务用户身份在程序目录运行 `DATA_DIR=/var/lib/lunadeck node admin.mjs init /var/lib/lunadeck/initial.txt`。安全转存口令后删除临时文件。随后启动服务。重置时使用 `rotate` 并提供未存在的新文件名。备份请使用 SQLite 在线备份，或停服后连同 WAL 文件一起备份数据目录。不要复制正在写入的单个数据库文件。

## 公网入口

只把 HTTPS 反向代理暴露给外部，应用始终监听 IPv4 回环地址。代理需转发原始 Host、Origin 和 Authorization，覆盖客户端提供的 `X-Real-IP`。使用 `TRUST_PROXY=1` 前确认所有请求均经可信代理进入，并且同机的其他用户不能伪造受信任的请求。

使用 Cloudflare 时建议启用代理和严格的源站证书验证。依据[官方地址列表](https://www.cloudflare.com/ips/)限制源站入口。若 Nginx 已启用真实地址还原，用 [`$realip_remote_addr`](https://nginx.org/en/docs/http/ngx_http_realip_module.html) 核对原始连接方。不要记录请求体或鉴权头。保留服务端的响应安全头、访问频率限制和 16 KiB 请求上限。

- 仅 `/releases/<版本号>.zip` 返回公开缓存的通用界面资源。按版本号放置原始压缩包，发布后不覆盖。热更新清单放入 `DATA_DIR/update.json`。
- 面板与接口遵循 `Cache-Control: private, no-store`，不要给这些路径配置强制缓存。手机链接中的邀请位于 URL 片段，后续仅在 HTTPS 请求体内传输。
- 验收时匿名 `GET /api/me` 应返回 401，跨站提交返回 403。配置代理白名单后，绕过代理的请求应被拦截。若设备遗失，请在网页登录后撤销对应会话。

## 设备

面板主机不需要采集器。远端设备使用单独生成的高熵密钥，通过 HTTPS 主动提交四项指标。可以用 `openssl rand -hex 32` 生成每个密钥，对不含换行的密钥字符串计算 SHA-256 十六进制摘要。服务端只配置摘要。

在服务环境中将 `NODES` 设成 JSON 数组。每个对象的 `id` 是唯一标识，`name` 是显示名，`system` 是系统名，`keyHash` 是摘要。`kind` 可选 `server`、`cloud`、`desktop`、`laptop`。同一设备的不同系统使用相同显示名、不同标识和密钥。超过 90 秒未上报的设备显示为离线。两个系统同时上报时显示系统切换中。

在采集端保存只有当前用户可读的 JSON 文件。

```json
{"origin":"https://dashboard.example.org","key":"replace-with-random-device-key","mount":"/"}
```

Linux 使用 `python3 tools/collector.py <配置文件> --once` 验证上报，长驻时去掉 `--once`。[用户级服务模板](../deploy/lunadeck-collector.service) 中列出安装路径。Windows 使用 `tools/collector.ps1 -Config <配置文件> -Once`，长驻时去掉 `-Once`，磁盘示例为 `C:`。更换密钥后需更新对应摘要并重启服务。采集器不接受远程命令。

## 网站趋势

可同时使用源站和边缘两种来源，图上会分别标注。日期按 UTC 汇总，当前日期仍会变化。

- **源站**使用 `tools/origin-traffic.py <映射文件> <汇总文件>`，读取 Nginx combined 格式，默认每 5 分钟刷新。映射是站点显示名到日志路径数组的 JSON 对象，可以包含未压缩的轮转文件。[示例服务](../deploy/lunadeck-traffic.service) 用日志所有者运行并隔离网络。让 `DATA_DIR/traffic.json` 指向生成的汇总文件。响应字节数只计算回源请求，包含接口和静态资源。
- **Cloudflare**使用 `CF_ANALYTICS_TOKEN` 和 `CF_SITES`。为相应区域单独配置只读统计令牌。每个站点对象包含 `name`、`zone` 和 `host`，其中 `zone` 是区域标识，`host` 是要筛选的完整主机名。服务通过 [GraphQL Analytics API](https://developers.cloudflare.com/analytics/graphql-api/) 查询并缓存 5 分钟。可查日期范围和采样取决于套餐及数据集。不要把部署工具的 DNS 写权限令牌交给服务。
