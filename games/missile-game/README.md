# Missile Game

使用 SVG 和原生 JavaScript 实现的 3D 障碍躲避游戏。玩家需要操纵导弹穿过
不断旋转的障碍，并尽可能避免碰撞。

该实现最初由 Ben Mather 编写，灵感来自 Damien Clarke 的 Flash 游戏。
碰撞检测使用经过修改的 Kevin Lindsey SVG geometry library。

除 `lib/` 目录外，项目代码按照 GNU Affero General Public License 发布，
详情见 [`LICENSE`](./LICENSE)。第三方库保留各自源码中的许可与版权说明。

## 几何库加载顺序

[游戏页面](index.html) 先加载 [2D.js](lib/kevlindev/2D.js)，再加载 Ben Mather 于 2011 年修改的 [Path.js](lib/kevlindev/Path.js)，以覆盖合并文件中的路径实现。

`lib/kevlindev/` 其余七个脚本保留了单独的源码及版权说明。对应的几何对象已在 `2D.js` 中定义，页面无需逐一加载。仓库内没有从这些文件重新生成 `2D.js` 的构建步骤。
