# 节点战争 · 联机服务器

[玩家使用说明](../../games/node-wars/README.md#局域网对战) · [游戏引擎](../../games/node-wars/src/README.md) · [发布工作流](../../.github/workflows/node-wars-lan.yml)

## 从源码运行

在仓库根目录使用 Node.js 22 以上版本和 npm。安装只影响 `server/node-wars`，原有静态站点和单机游戏不需要安装任何包。

```powershell
npm.cmd ci --prefix server/node-wars --ignore-scripts
npm.cmd --prefix server/node-wars start
```

命令行启动时打开打印的本机地址。默认尝试 TCP 3000～3009 中首个可用端口。房主和访客都可建房，房间号仅在当前服务器内有效。任何能访问该服务器的人都能看到房间列表。只在可信网络中使用。切换网卡后重启程序，重新分享链接。

## 构建和发布

使用 Windows x64、Node.js 24 x64 和 Windows SDK 的 SignTool。在仓库根目录执行以下命令。

```powershell
npm.cmd --prefix server/node-wars test
npm.cmd --prefix server/node-wars run build
npm.cmd --prefix server/node-wars run test:exe
```

单文件产物是 `server/node-wars/dist/NodeWarsServer.exe`。首次构建会从 Node.js 官方仓库获取对应运行时的 LICENSE。构建器将服务端代码打包进 Node 单文件应用，并按 [assets.js](assets.js) 的清单嵌入游戏网页、二维码库和许可文件。分发时只需复制 EXE。目标电脑无需安装运行时。程序未签名。双击启动会打开本机大厅，命令行可传 `--no-open` 跳过自动打开。

游戏页面始终从 [node-wars-lan](https://github.com/StarkiJ/StarkiJ.github.io/releases/tag/node-wars-lan) 下载。发布新版时同步更新本目录的 `package.json`、`package-lock.json` 和工作流中的发布说明。推送 main 后，在同一提交上推送对应的版本标签，例如 `node-wars-lan-v1.2.1`。**Node Wars LAN** 工作流会核对版本、构建和测试 EXE，随后更新固定 Release 的标题、构建提交、EXE 和 SHA-256 校验文件。无需移动原标签。

也可在 GitHub Actions 选择 main 手动运行，默认仅生成构建产物，勾选 `publish` 可更新公开下载。升级时房主重新下载并启动程序，访客刷新即可。

## 验证

- `npm.cmd --prefix server/node-wars test` 使用模拟时钟验证选阵营、换位确认、换图保留席位、四方同一步出兵、身份、冷却、断线恢复、房主转交、AI 补位、终局、重开和 HTTP / WebSocket 访问边界。
- `npm.cmd --prefix server/node-wars run test:browser` 使用仓库已有的 Windows Edge 测试工具，启动两个独立浏览器，核对邀请链接、二维码解码、准备、倒计时、双向操作、刷新重连和退出。默认只监听回环地址。
- `npm.cmd --prefix server/node-wars run test:exe` 使用已打包程序运行同一流程。追加 `-- --lan` 可用实际局域网网卡地址验证，测试期间服务可从所在子网访问。
- 在第二台实体设备上，检查同一 Wi-Fi 下的扫码、手动输地址和断网重连。确认更改房间设置会取消其他人的准备，离开或刷新不会暂停对局。
- 在仓库根目录运行 `npm.cmd run check` 和 `node tests/browser/site-smoke.mjs` 回归单机与站点。

## 模块与协议

| 模块 | 职责 |
| --- | --- |
| [launch.js](launch.js) · [build.js](build.js) | 端口选择、Windows 启动和单文件构建 |
| [server.js](server.js) · [assets.js](assets.js) | 提供清单内的资源，处理 WebSocket、请求来源、心跳和慢连接 |
| [rooms.js](rooms.js) | 房间生命周期、席位、临时重连凭证和房主权限 |
| [match.js](../../games/node-wars/src/core/match.js) | 与本地对局共用席位控制、指令队列、电脑调度与战斗结算 |
| [lobby.js](public/lobby.js) · [remote.js](../../games/node-wars/src/session/remote.js) | 大厅、邀请与二维码、连接恢复、快照插值 |

浏览器在同一来源的 `/ws` 上交换 JSON。服务端发来 `hello` 和 `list`，玩家通过 `create`、`join` 或 `resume` 获得自己的 `seat`，全员共享 `room`。只有房主能改地图 `map`、调整策略与时间 `settings`、开始对局 `start` 和终局后返回房间 `rematch`。其他人通过 `ready` 切换状态。退出用 `leave`。房间邀请链接只含房间号，个人重连凭证仅保存在当前浏览器标签页的会话存储里。

房主在开战前发送 `settings`，其中 `commandInterval` 以秒为单位，`pace` 包含策略 `level`、开局等待步数 `first` 和决策间隔步数 `interval`。服务器按共用的 `rules.timings` 校验，再同步给全体玩家并重置准备状态。倒计时结束时为第 0 步。换图、换位和再来一局均保留时间设置。

开局前发送 `side` 选择地图中的阵营。空位直接切换，已有人时产生一条有效期 20 秒的换位申请。接收方可用 `swap` 携带请求编号同意或拒绝，发起方可撤回。任一玩家离开、断线或房主调整设置后申请失效。换位保留房主身份与重连凭证，双方各自收到更新后的 `seat`，所有访客需重新准备。改图优先保留仍存在的阵营。

玩家发送 `order`，内容为 `action`、`from`、可选的 `to` 和 `ratio`。服务端从连接取得阵营，决定执行步和顺序，按每秒 30 步推进，通常每 3 步广播一次 `frame`。步数、兵力、AI 和胜负均由服务器决定。客户端只绘制和插值。房间全部离开后回收，进程退出不保存战局。

主菜单的「开始对战」在本机运行。准备页点「邀请朋友」可把 `map`、`side`、`pace` 和 `commandInterval` 作为 `setup` 传入大厅。点「按配置建房」后，服务器在 `create` 时校验全部参数，再创建房间并分配房主阵营。

地图参数与单机偏好共用 `generator.recipe` 和 `generator.fromRecipe`。预设图传 `id` 和 `sideCount`，随机图传版本、种子、节点数、势力数和连线密度。各阵营峰值与出局步数随 `frame.state` 一起发送。只有终局快照附带 `highlights`，重连后仍可查看本局关键事件。

## 迁移到公网

将本目录的运行代码与仓库中的游戏资源保持原有相对路径，在 Linux 或 Windows 上使用同一个 Node.js 服务。把反向代理放在服务前面，转发网页和 `/ws` 的 WebSocket 升级请求，保留外部 Host。下例用于同机代理，示例域名需替换。

```sh
npm ci --prefix server/node-wars --omit=dev --ignore-scripts
HOST=127.0.0.1 PORT=3000 PUBLIC_ORIGIN=https://play.example.com node server/node-wars/launch.js
```

默认局域网模式只接受本机或已连接 IPv4 子网的来源。配置 `PUBLIC_ORIGIN` 后，邀请链接、Host 与浏览器 Origin 校验切换到指定域名，子网限制解除。HTTPS 页面自动使用 WSS。现有 GitHub Pages 可以链接到该大厅。

当前版本按可信局域网设计。面向陌生人开放前，应在入口配置 HTTPS、访问控制、创建房间和连接的限流，并根据需要增加身份与持久化。房间状态在内存中，多进程部署需将同一房间路由到同一实例。
