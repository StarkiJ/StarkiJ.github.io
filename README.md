# StarkiJ.github.io

个人 GitHub Pages 静态主页，包含工具和小游戏。页面使用原生 HTML、CSS 和 JavaScript。

## 本地预览

双击 [index.html](index.html) 即可浏览。通过 `file://` 打开时，共享导航会尝试加载相邻目录的 `../StarkiJ.notes/entry.js`。本地笔记和搜索索引由独立仓库维护。没有该目录时，主页仍可正常使用。

若要预览公开版或让 Offer 对比自动加载 JSON，在项目根目录启动静态服务器并打开 [本地主页](http://127.0.0.1:8000/index.html)。通过 HTTP 或 HTTPS 访问时不会请求本地笔记。

```text
python -m http.server 8000 --bind 127.0.0.1
```

## 维护公开站点

在 [site-content.json](site-content.json) 维护公开导航。修改后运行 `npm run generate` 更新页面、站点地图和 Offer 资源版本。生成和检查公开站点无需本地笔记仓库。

## 检查

需要 Node.js 22 或更高版本：

```text
npm run check          # 测试、生成内容、页面、链接与资源检查
npm run test:browser   # 浏览器冒烟测试；需要 Windows 和 Microsoft Edge
npm run check:all      # 运行上述全部检查
```

修改 Offer 页引用的 JavaScript 或 CSS 后，运行 `npm run version:offer-assets` 更新资源版本。PowerShell 无法运行 `npm.ps1` 时可使用 `npm.cmd`。

Offer 对比的公开示例与本机私有数据格式见[数据说明](tools/offer-compare/data/README.md)。
