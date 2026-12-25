# 节点战争 · 程序结构

[项目首页](../README.md) · [游戏规则](../docs/design.md) · [验收标准](../docs/acceptance.md)

浏览器将本地模块挂在 `NodeWars` 下。对局核心同时导出 CommonJS 接口，供房主程序和测试使用。核心不访问 DOM、网络或存储。

| 模块 | 职责 |
| --- | --- |
| [presets.js](maps/presets.js) · [generator.js](maps/generator.js) | 固定地图与出生点、按种子生成随机地图 |
| [maps.js](maps/maps.js) | 无向图校验、邻接关系、路径与行军步数 |
| [map-picker.js](ui/map-picker.js) · [pace-picker.js](ui/pace-picker.js) | 单机和联机共用地图预览、策略和时间设置 |
| [rules.js](core/rules.js) | 派兵校验、产兵、战斗、统计与胜负判定 |
| [engine.js](core/engine.js) | 创建和推进对局，统一修改状态并返回事件 |
| [ai.js](core/ai.js) | 从步初局势生成各电脑的指令 |
| [match.js](core/match.js) | 分配真人和电脑阵营、接收指令、调度电脑、推进对局 |
| [input.js](ui/input.js) · [viewport.js](ui/viewport.js) | Pointer Events、键盘、D3 视图变换及命中坐标换算 |
| [renderer.js](ui/renderer.js) | 战场布局、派兵预览、SVG 绘制与行军插值 |
| [feedback.js](ui/feedback.js) | 合并战报，更新操作提示、战况与结算 |
| [clock.js](clock.js) · [preferences.js](preferences.js) | 固定步长、倍速与帧调度，开局偏好校验和读写 |
| [game.js](ui/game.js) | 连接战场输入与渲染，跟踪本机视角和结算 |
| [local.js](session/local.js) · [remote.js](session/remote.js) | 本地时钟与设置、远端连接与快照插值 |

[页面布局](../styles/layout.css)、[战场图形](../styles/battlefield.css)和[响应式样式](../styles/responsive.css)按此顺序加载。战场高度与窄屏模式由 CSS 决定，绘制和命中共用同一套 SVG 坐标。

## 对局入口

[入口脚本](../script.js)默认在浏览器内启动对局，直接打开文件也可游玩。[房主程序](../../../server/node-wars/README.md)提供相同的页面，联机入口额外加载大厅，浏览器提交指令并接收快照。两种入口共用同一套战场操作和显示。

`new Match(map, { players, pace, commandInterval })` 在本地浏览器或房间内运行。`players` 列出有人控制的阵营，其余阵营由电脑控制。房间通过连接确定阵营，玩家离开或重连超时后调用 `release(side)`，清空该席位的待执行指令并交给电脑。

## 时间与结算

每游戏秒 30 步。单机的 `requestAnimationFrame` 按 1× 或 2× 累加时间，切速前先计入旧倍速经过的时间。每个整步独立决策和结算，待执行指令只消费一次，余量用于插值。第一次有效指令在第 0 步执行。隐藏页面即暂停，继续时重置帧时间，重开时取消旧回调。

引擎只按 `map.spawns` 和地图种子初始化战局，预设图默认种子为 0。每步按地图顺序汇集各真人席位的指令，`ai.decide(state, map, schedule, sides)` 从同一步初局势为电脑生成指令。所有指令交给 `engine.step(state, map, orders)` 校验和结算。

对局设置和回放参数 `commandInterval` 使用秒，默认 0.2，即 6 步，设为 0 时不限制间隔。`engine.setCommandInterval` 更新间隔步数，保留各阵营的 `lastCommand`。引擎按顺序对有效手动派兵和路线变更检查冷却，过早发令返回 `reject`，自动出兵与停派不参加检查。

以步初 `tick = k` 为例，结算顺序如下。

1. 按 `sequence` 校验当步指令。每个起点取第一条有效手动派兵令，再执行到期的持续派兵。路线存为 `supply: { to, next }`。出发时扣兵并分配批次 ID。
2. 处理相向敌军。两批出发步为 a、b，边长为 d 步，相遇时刻为 `(a + b + d) / 2`。只结算 `(k, k + 1]` 内的边上相遇，按时刻和批次 ID 排序。端点交战留到抵达时处理。
3. 先产兵，再把第 k+1 步抵达的幸存批次按目标合并。计算全部节点结果后统一写回，清除失效路线。新到兵力最早在下一步发出。
4. 步号加一，更新每方峰值 `peaks` 和首次出局步 `defeats`。`rules.outcome` 记录全局胜方或平局，`rules.playerResult` 根据阵营得出该玩家的结果。终局后再次调用返回空事件列表。

单机在玩家出局时停表。若还剩至少两方，可从该步继续观战，保留行军、电脑调度与倍速。联机玩家出局后自动观战。观战只改变客户端视角。

单机、联机客户端和服务器共用 `rules.prepareOrder` 校验玩家指令。服务器从席位取得操作者阵营，忽略消息中的阵营、步号和顺序。

页面派兵方式 `ui.mode` 为 25、50、75、100 或 `"supply"`。指令使用 `send`（含比例）、`supply`（指定目标）或 `stop`（只需起点）。引擎发出 `depart`、`intercept`、`arrive`、`capture`、`cut`、`end` 等事件。渲染按节点和批次 ID 更新图形，布局、吸附与箭头共享 SVG 坐标，显示偏移不影响行军时间。

## 开局设置与地图

本地键 `node-wars.preferences.v1` 保存版本、单机阵营 `side`、全局指令间隔、电脑策略 `level`、开局等待与决策间隔秒数、手动比例、预设编号与方数或随机图五项参数。各字段独立校验，策略缺失或无效时使用普通策略。书签优先，确认选图或调整首图方数后才更新地图偏好。

`rules.timings` 统一管理单机和联机的时间范围、校验与换算。全局指令间隔可选 0～2 秒，电脑开局等待和决策间隔均可选 0～5 秒。每档 0.1 秒，对应 3 步。单机默认等待 0 秒、间隔 1 秒，联机默认等待 1 秒、间隔 2 秒。切换策略保留时间设置。

预览和重开复用原始地图，边用一对节点 ID 表示。`maps.build(graphlib, data)` 校验连通性和出生点，缓存邻接表，双向行军步数为 `max(1, ceil(逻辑距离 × 30 / 2.5))`。派兵只查直连路线。首次调用 `distance` 或 `path` 时才计算并缓存全图最短路。

随机图 v1 的复现依赖以下步骤，参见[地图测试](../../../tests/unit/node-wars-maps.test.js)和[Graphlib 注意事项](../lib/README.md)。

1. 用独立的 `d3.randomLcg(seed)` 在 0.25 单位网格布点。每点取 64 个候选中离已有点最远者，间距不足 4 时最多采样 512 次。排除全体共线，按坐标排序编号。
2. 从 Delaunay 邻接边中剔除距第三点不超过 2 单位的边。候选图须连通、无交叉。按行军步数取最小生成树，再按同一随机序列打乱剩余边。稀疏、标准、密集分别补入 15%、35%、60%，四舍五入。
3. 轮流以各点为首个出生点，按最短路贪心加入离已有起点最远的节点。每方至少有一个相邻空点。最大化「最近两方距离 − 首扩步数极差 − 18 × 可扩张邻点数极差」。整图最多尝试 8 次。

## 电脑决策

`pace` 含策略 `level`、首次决策步 `first` 与间隔步数 `interval`。`first: 0` 从第 0 步决策，`interval: 0` 在存储和回放中保留原值，决策和进攻预测按每步一次计算。`ai.reschedule` 按[改速规则](../docs/design.md#电脑对手)更新调度。各方独立打破同分，不消耗地图生成器的随机序列。

各档按抵达步合并可见援军并推算产兵，保留预计首次失守时刻。普通和困难还会试算抽兵后的防守和分轮集火，按全局冷却结束后的首个决策时刻估算第二批出发时间。预测会受途中拦截与后续指令影响，每轮重算。

引擎用 `lastCapture` 和 `contests` 记录近期争夺。连续打平时降低目标优先级，反复易主时提高集结目标。后方增援沿己方子图按行军时间做多源 Dijkstra，扣除已在途和中继兵力，只转运已抵达的兵。中继失守后重新寻路。

困难策略允许正在接收援军的中继继续转发，优先从安全后方向缺兵的前线设置 `supply`，相同路线不重复下令。紧急救援直接 `send`，避免等到下一秒。每轮在检查冷却前为暴露的起点生成 `stop`，序号为 −1，先于普通指令执行。设线与出兵仍经统一引擎校验。

## 无页面回放与对战

在仓库根目录用 Node.js 22 以上版本运行[对战脚本](../../../scripts/node-wars.js)。[单局模拟](../../../scripts/lib/node-wars-match.js)共用游戏引擎，固定关卡的局势比较和中场快照仅在 `baseline` 中采集。

```sh
node scripts/node-wars.js baseline
node scripts/node-wars.js suite --summary
node scripts/node-wars.js review --summary
node scripts/node-wars.js replay match.json
```

`baseline` 复跑[三足鼎立与五节点直线](../docs/acceptance.md#第四阶段)。`suite` 与 `review` 用于[成组评估](../docs/acceptance.md#第六阶段)，去掉 `--summary` 输出逐局 JSON。任取一行保存为 UTF-8 的 `match.json` 即可重放，也可使用以下配置。

```json
{
  "map": "triad", "seed": 0, "limit": 36000,
  "bots": { "orange": "hard", "purple": "hard" },
  "orders": [
    { "tick": 0, "sequence": 0, "side": "blue", "action": "send", "from": "A", "to": "B", "ratio": 50 }
  ]
}
```

- `map` 可用预设 ID、`"line"` 或含 `version`、`seed`、`nodeCount`、`sideCount`、`density` 的随机图参数。首图用 `"map": "first-encounter"`，在同层指定 `sideCount` 为 2、3 或 4，默认两方。
- 外层 `seed` 控制对战，`rotate` 循环左移出生点，`initial` 按节点 ID 覆盖 `[owner, troops, progress]`。
- `bots` 按阵营指定预设或调度参数。脚本简写 `easy`、`normal`、`hard` 的首次决策步和间隔步数分别为 90 / 120、30 / 60、30 / 30。页面切换策略时保留时间设置。要按页面默认时间运行困难策略，可传入 `{ "level": "hard", "first": 0, "interval": 30 }`。可指定 `playerSide` 切换玩家视角。电脑互战设置 `playerSide: null`，运行到全局结算。达到 `limit` 只在摘要中标为 `timeout`。
- `replay` 输出各方指令、出发、抵达、易主、摘要与终局状态。要固定全部指令，将输出的 `orders` 放回原配置并移除 `bots`，避免电脑重复发令。持续派兵由引擎按周期执行。
