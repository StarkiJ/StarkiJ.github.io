# StarkiJ.github.io

个人 GitHub Pages 静态主页，包含工具和小游戏。页面使用原生 HTML、CSS 和 JavaScript。

## 本地预览

双击 [index.html](index.html) 即可浏览。通过 `file://` 打开时，共享导航会尝试加载相邻目录的 `../StarkiJ.notes/entry.js`。本地笔记和搜索索引由独立仓库维护。没有该目录时，主页仍可正常使用。

若要让 Offer 对比自动加载 JSON，在项目根目录启动静态服务器并打开[本地主页](http://127.0.0.1:8000/index.html)。通过 HTTP 或 HTTPS 访问时不会请求本地笔记。静态服务器会提供目录内的本机文件，包括已被 Git 忽略的 `private.json`。

```text
python -m http.server 8000 --bind 127.0.0.1
```

## 维护公开站点

1. 工具和游戏分别放在 `tools/<名称>/index.html` 和 `games/<名称>/index.html`。新增页面时，在[首页](index.html)手工添加卡片，为可索引页面设置指向完整页面地址的 `canonical`。
2. 使用统一页头的页面需引用 [styles.css](styles.css) 和 [site-navigation.js](site-navigation.js)，在正文开头预留 `<header class="site-header"></header>`。在 [site-content.json](site-content.json) 修改导航链接。
3. 运行 `npm run generate` 更新完整页头、站点地图和 Offer 脚本及样式的资源版本。开导弹、小恐龙和电子木鱼自行维护页面布局。站点地图跳过 `404.html` 和标记了 `noindex` 的页面。

跨工具和游戏的随机函数放在 [shared](shared/)。[tools/shared](tools/shared/) 提供结果展示和文件下载功能。[games/shared](games/shared/) 供贪吃蛇和俄罗斯方块共用计分、暂停和输入控制。

各功能的维护说明见[节点战争](games/node-wars/README.md)、[家谱备份](tools/family-atlas/data/README.md)和 [Offer 对比数据](tools/offer-compare/data/README.md)。

## 检查

检查需要 Node.js 22 或更高版本。生成和检查公开站点无需本地笔记仓库或私有数据。

```text
npm run check          # 测试、生成内容、页面、链接与资源检查
npm run test:browser   # 浏览器冒烟测试，需要 Windows 和 Microsoft Edge
npm run check:all      # 运行上述全部检查
npm run check:private  # 可选，单独校验本机的 Offer private.json
```

若只需更新 Offer 资源版本，可运行 `npm run version:offer-assets`。PowerShell 无法运行 `npm.ps1` 时可使用 `npm.cmd`。
