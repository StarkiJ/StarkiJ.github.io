# 节点战争 · 依赖与许可

[项目首页](../README.md) · [程序结构](../src/README.md)

使用 npm 发行包中的浏览器构建，按相对路径在游戏脚本之前加载。无需 CDN 或运行时安装。升级时一并更新版本、发行文件及原始许可。

| 依赖 | 本地文件与许可 | 用途 |
| --- | --- | --- |
| [D3 7.9.0](https://github.com/d3/d3/releases/tag/v7.9.0) | [d3.min.js](d3.min.js) · [ISC](d3.LICENSE) | SVG 数据绑定、坐标变换、Delaunay 与种子随机数 |
| [@dagrejs/graphlib 4.0.5](https://github.com/dagrejs/graphlib/tree/v4.0.5) | [graphlib.min.js](graphlib.min.js) · [MIT](graphlib.LICENSE) | 连通性、最小生成树和加权最短路 |

## Graphlib 注意事项

- 显式设置 `directed: false`。[Prim](https://github.com/dagrejs/graphlib/blob/v4.0.5/lib/alg/prim.ts) 返回的图只取边集合，按两端点从原图恢复无向边和权重。
- [Dijkstra](https://github.com/dagrejs/graphlib/blob/v4.0.5/lib/alg/dijkstra.ts) 显式用 `nodeEdges` 遍历两个方向，避免反向路径缺失。

联机服务器、对战脚本和[地图测试](../../../tests/unit/node-wars-maps.test.js)共用 [Node.js 加载器](../src/libraries.js)，通过 `vm` 运行与浏览器相同的依赖文件。
