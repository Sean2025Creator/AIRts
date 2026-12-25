# 山河争衡部署与运维

[在线客户端](https://airts.seannashome.top/) · [下载单文件](https://airts.seannashome.top/AIRts.html) · [健康检查](https://airts.seannashome.top/health)

## 服务链路

浏览器通过 HTTPS 和 WSS 访问西安 Nginx。Nginx 转到本机 `127.0.0.1:18101`，经 FRP 加密隧道到 NAS 的 `127.0.0.1:8791`，再由 Docker 转发到 `server:3000`。公网入口使用现有域名证书和 443 端口，80 端口重定向到 HTTPS。两个中转端口均只绑定回环地址。

- `index.html` 是固定连接 `wss://airts.seannashome.top/live` 的发布包，内嵌 JS 和渲染资源。`/AIRts.html` 提供相同的客户端。机器人策略只在服务端加载，`/strategy.json` 应返回 404。
- 玩家身份保存在浏览器本地。网页与下载文件的存储空间通常分开，换浏览器、移动文件或清理站点数据后可能无法找回原身份。
- 线上是开放战局。访问者可以观战，上传有效的 JSON 规则后即可入场。服务端在发布时编译规则，实战直接查表。部署未增加邀请码或账户系统。
- `airts-server-1` 使用非 root 用户、只读根文件系统和独立卷 `airts_world`。存档位于 `/data/realms.json`。首次上线时新建空卷，未导入本地数据。测试阵容和指挥官仅用于 `bench/`。
- 空世界继续发送观战帧，首名玩家入场时开始计算纪元时间。重启和常规更新保留正式服进度。存档包含玩家身份和策略，应限制备份访问权限。

## 发布和更新

本地使用 Node.js 22.12 或更高版本。在仓库根目录执行以下命令。上传前确认本地构建目标与线上域名一致。

```sh
npm ci
npm run build
npm test
tar -czf /tmp/airts-release.tar.gz Dockerfile .dockerignore compose.yml package.json package-lock.json index.html server.js atlas.js codec.js common.js land.js replication.js release.js sim/*.js sdk/strategy.json
```

通过已有的 NAS 管理通道传输发布包。将其解压到 AIRts 发布目录，始终使用 Compose 项目名 `airts`。首次部署前检查 `docker volume ls`，如果已有同名卷，先确认它的归属。更新前保存上一个发布包并备份正式卷。镜像仅安装生产依赖。

```sh
docker compose config -q
docker compose up -d --build --wait --wait-timeout 90
docker compose ps
curl -fsS http://127.0.0.1:8791/health
docker compose logs --tail 50 server
```

每次发布或回滚要一起替换服务端和同批构建的 `index.html`，无需手填客户端版本。服务启动后核对 `/health` 中的 `protocol` 和 `clientVersion`，后者应等于下载文件开头的 `data-client-version`。页面内容变化后，已打开的旧网页需要刷新，旧下载版需要重新下载并在原路径替换。

### 首次接入 FRP

1. 备份两端现有配置。在西安 `/etc/frp/frps.toml` 的 `allowPorts` 数组增加 `{ single = 18101 }`，保留 `proxyBindAddr = "127.0.0.1"` 及原有端口。执行 `frps verify -c /etc/frp/frps.toml`。
2. 在 NAS `/root/frp/frpc.toml` 末尾追加一次 [代理片段](frpc-airts.toml)。沿用原有认证和 TLS，执行 `/root/frp/frpc verify -c /root/frp/frpc.toml`。
3. 两端校验通过后依次重启 `frps` 和 `frpc`。共享代理会短暂重连，复核原代理及 AIRts 均恢复。西安本机访问 `http://127.0.0.1:18101/health` 应返回 JSON。
4. 将 [公网配置](airts.conf) 安装到西安 `/etc/nginx/conf.d/airts.conf`。检查证书路径与域名，执行 `nginx -t && systemctl reload nginx`。常规游戏更新不需要重启 FRP。
5. 比较下载文件和 `index.html` 的 SHA-256。分别通过本地文件和网页打开，确认收到战场快照、后续帧，能打开加入对话框。正式服只做观战测试，入局验收使用临时世界。

## NAS 首页与只读监控

在 NAS 80 端口首页完成 HTTPS 跳转和登录，点击 SERVICES 下的 **AIRTS · 山河争衡**。登录后也可直接访问 `/airts/`。页面由 NAS 网关独立提供，游戏停机时仍能查看故障状态。公网游戏域名没有这条监控路由。

- [卡片](../monitor/card.html) 每 60 秒更新 LAN 和 WAN 两个状态灯。[详情页](../monitor/index.html) 每 10 秒刷新，也可手动刷新。后台标签页暂停采样，回到前台立即检测。图中保留本次打开页面以来最近 30 次检测，关闭页面后清除。
- `/airts/local` 请求 NAS 宿主机的 `/health`，`/airts/public` 经西安 HTTPS 入口及 FRP 请求同一服务。网关校验证书并指定域名，公网探测直接指向西安 IP。耗时包含浏览器到 NAS 的往返。健康检查只验证 HTTP 响应，不代表完整的 WebSocket、DNS 或玩家策略执行测试。
- 重新发布时，在 NAS 的 `dsh-https/html/airts/` 安装监控 `index.html`。将 [网关模板](../monitor/airts.inc.template) 的 `@NAS_HOSTS@`、`@ALLOW_PRIVATE@` 和 `@VPS_IP@` 分别替换成 NAS 主机名匹配规则、已有私网 allow 指令和西安 IP，保存为 `dsh-https/nginx/airts.inc`。在 IP 和域名两个 NAS 首页 server 块中各引入一次 `include /etc/nginx/conf.d/airts.inc;`。模板复用 nasmon 登录验证，探测上游不转发用户 Cookie。
- 运行 `docker exec dsh-https nginx -t && docker exec dsh-https nginx -s reload`。将卡片片段加入 `/opt/nasmon/web/index.html` 的 SERVICES 区，再分别同步 NAS 维护副本和桌面 iStoreOS 首页副本。检查未登录时页面及两个探测都转到登录页，登录后两种入口都能看到数据。

## 回滚

- 游戏更新失败时，在同一项目目录恢复上一版发布包并重新构建。保留 `airts_world`，不要使用带删卷参数的下线命令。回退到不兼容的存档版本前，先停服并保全现有存档。
- 撤回公网入口时仅移除 AIRts 的 Nginx 站点、代理段和 18101 白名单条目。先校验再重载，检查其余代理。撤回监控时移除卡片、两处 include 和专属静态目录，保留原有 NAS 登录与其他服务。
- 主机地址、登录凭据、密钥和完整 FRP 配置由 NAS 私有工程管理。首次上线备份位置见 NAS 的 `维护记录/AIRts部署与监控.md`。
