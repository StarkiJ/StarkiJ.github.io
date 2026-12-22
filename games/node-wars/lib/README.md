# 第三方库接入清单

[项目目录](../README.md) · [程序结构](../src/README.md)

第一阶段已从 npm 的 `d3@7.9.0`（ISC）和 `@dagrejs/graphlib@4.0.5`（MIT）发行包提取下列浏览器文件和原始许可。已核对发行包校验值、各包的 `license` 字段及随包声明。游戏运行时无需 npm 或外部网络。

| 项目 | 上游文件 → 本地文件 | 在本游戏中的用途 |
| --- | --- | --- |
| [D3 7.9.0](https://github.com/d3/d3/releases/tag/v7.9.0) | `dist/d3.min.js` → `d3.min.js`，保留 [LICENSE](https://github.com/d3/d3/blob/v7.9.0/LICENSE) 为 `d3.LICENSE` | SVG 数据绑定、手势、地图三角剖分和可复现的随机数 |
| [@dagrejs/graphlib 4.0.5](https://github.com/dagrejs/graphlib/tree/v4.0.5) | `dist/graphlib.min.js` → `graphlib.min.js`，保留 [LICENSE](https://github.com/dagrejs/graphlib/blob/v4.0.5/LICENSE) 为 `graphlib.LICENSE` | 无向图、连通性、最小生成树、加权最短路 |

## 加载方式

- 与游戏页面一起分发这两个版本的浏览器脚本。保留上游版权说明及随发行包提供的其他许可声明。升级时同步更新此清单和接入检查结果。
- 按 [D3 的本地加载说明](https://d3js.org/getting-started)使用 UMD 文件。Graphlib 使用[浏览器构建](https://github.com/dagrejs/graphlib/blob/v4.0.5/build.ts)。两者的全局对象分别是 `d3` 和 `graphlib`。
- 用相对路径先加载库，再加载自有模块及入口。预设地图通过本地普通脚本提供。保留双击 HTML 和 GitHub Pages 两种运行方式，无运行时 CDN 请求。
- D3 已包含 [Delaunay](https://d3js.org/d3-delaunay/delaunay) 和 [randomLcg](https://d3js.org/d3-random#randomLcg)。不再单独引入 Delaunator 和 seedrandom。应用只维护一个模拟时钟。

## Graphlib 接口注意事项

1. 显式建立 `directed: false` 的图。节点用字符串 ID，边权用正整数行军步数。
2. [4.0.5 的 Prim 实现](https://github.com/dagrejs/graphlib/blob/v4.0.5/lib/alg/prim.ts)会新建默认图，并只写入端点。取其边集合，从候选图恢复原权重并重建无向图，再用于寻路。
3. [Dijkstra 接口](https://github.com/dagrejs/graphlib/blob/v4.0.5/lib/alg/dijkstra.ts)支持传入查边函数。显式使用 `nodeEdges` 读取两端的边，双向测试都要通过。[dijkstraAll](https://github.com/dagrejs/graphlib/blob/v4.0.5/lib/alg/dijkstra-all.ts) 用于开局预计算，局内补给按己方子图单独查询。
4. 浏览器文件与 Node 入口不同。单元测试可用 Node 的 `vm` 在独立上下文中加载上述本地浏览器文件，向地图模块注入同一组接口。规则测试可以直接传入小型固定地图，无需启动浏览器。

## 首次接入检查

- [x] 在本地文件和静态服务器下分别打开页面。两库加载完成，HTTP 页面加载后断网可派兵，断网时直接打开本地 HTML 也能开局。
- [x] 三个非共线点互为邻居。两次以 42 为种子创建的随机数实例，前 6 个值逐项一致。
- [x] 建立三条边，A–B 权重 2、B–C 权重 3、A–C 权重 9。生成树只含前两条边。重建无向图后 A 到 C 和 C 到 A 的距离均为 5。
- [x] Node.js 24.15.0 和 Edge 159 运行[同一组样例](../../../tests/helpers/node-wars-libraries.js)，结果一致，均读到 D3 7.9.0 和 Graphlib 4.0.5。详见[第一阶段记录](../docs/progress.md#第一阶段记录)。
