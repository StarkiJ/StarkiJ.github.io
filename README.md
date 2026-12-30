# StarkiJ.github.io

个人 GitHub Pages 静态主页，包含独立的浏览器起始页、工具和小游戏。页面使用原生 HTML、CSS 和 JavaScript。

## 本地预览

双击 [index.html](index.html) 即可浏览。通过 `file://` 打开时，共享导航会尝试加载相邻目录的 `../StarkiJ.notes/entry.js`。本地笔记和搜索索引由独立仓库维护。没有该目录时，主页仍可正常使用。

若要让 Offer 对比自动加载 JSON，在项目根目录启动静态服务器并打开[本地主页](http://127.0.0.1:8000/index.html)。通过 HTTP 或 HTTPS 访问时不会请求本地笔记。静态服务器会提供目录内的本机文件，包括已被 Git 忽略的 `private.json`。

```text
python -m http.server 8000 --bind 127.0.0.1
```

## 维护公开站点

1. 工具和游戏分别放在 `tools/<名称>/index.html` 和 `games/<名称>/index.html`。新增页面时，在[首页](index.html)手工添加卡片，为可索引页面设置指向完整页面地址的 `canonical`。
2. 使用统一页头的页面需引用 [styles.css](styles.css) 和 [site-navigation.js](site-navigation.js)，在正文开头预留 `<header class="site-header"></header>`。在 [site-content.json](site-content.json) 修改导航链接。
3. 运行 `npm run generate` 更新完整页头、站点地图和 Offer 脚本及样式的资源版本。浏览器起始页、开导弹、小恐龙和电子木鱼自行维护页面布局。站点地图跳过 `404.html` 和标记了 `noindex` 的页面。

### 浏览器起始页

从主页个人介绍区进入[浏览器起始页](start/index.html)，也可以直接打开 `start/index.html`。首次使用时显示 11 个预设网站。图标从各网站或其官方资源地址加载，失败时显示名称首字。

- **搜索引擎**　点击搜索按钮旁的箭头展开列表，点击名称切换默认引擎。拖动左侧手柄排序，用右侧铅笔和垃圾桶修改或删除。添加引擎时，把搜索结果网址中的关键词替换为 `{q}` 或 `%s`，填入「搜索模板」。相同的搜索地址不能重复添加。
- **快捷指令**　每个引擎均可选填指令。输入「指令 空格 关键词」按回车即可临时切换引擎，例如 `gh rust`。指令不区分大小写，不能重复。删除引擎时一并移除它的指令，首页图标不受影响。
- **站内搜索**　快捷图标仅配置网址和名称。搜索框留空时点击图标直达网站，输入关键词后点击图标搜索该网站。GitHub、力扣、YouTube 和 bilibili 使用站内搜索，其他网站通过默认引擎的 `site:` 限定域名。
- **网站**　点击图标右侧的铅笔或右键点击图标，在浮层中编辑昵称和网址，按回车保存。浮层优先从铅笔按钮向右下方展开，靠近屏幕边缘时自动调整位置。再次点击铅笔、点击外部或按 Esc 可放弃修改。点击「添加网站」可在原位新增或补齐预设。拖动图标可排序，图标和引擎列表也支持 Alt 加方向键排序。
- **布局**　电脑和手机分别保存每行数量、图标大小和名称字号。图标默认 50 px，可设为 36–64 px。电脑默认每行 8 个，手机默认每行 4 个。每行上限由搜索栏实际宽度和图标大小决定，编辑按钮和最小间距随图标大小调整。空间不足时自动减少列数，图标保持设定尺寸。临时缩小窗口不会改写已保存的数量。名称字号可填 10–20 px，电脑默认 14 px，手机默认 13 px。电脑可调整搜索栏宽度，两种布局共用标题和网站名称的显示设置。
- **设置**　调整时实时预览，点击「查看效果」可收起面板。「取消」直接放弃修改。存在未保存的修改时，点 ×、按 Esc 或点击面板外会询问是否保存。
- **备份**　直接打开文件与访问线上页面的配置相互独立，可用「导出 JSON」和「导入 JSON」迁移。导出使用已保存的引擎列表、默认引擎、网站、顺序、快捷指令和布局。起始页不会保存或导出搜索框中的关键词。导入时先校验文件并预览，点击「保存并替换」后才会替换当前配置并加载网站图标。

#### 自定义 Chrome 和 Edge 的新标签页

在起始页右上角打开「设置」，找到「新标签页扩展」，点击「下载 ZIP」并解压。旁边的「使用说明」可随时展开。也可以[直接下载扩展](start/Starki-NewTab.zip)，已有项目源码时可直接使用 [start/extension/](start/extension/) 目录。

1. 在桌面版 Chrome 打开 `chrome://extensions/`，或在 Edge 打开 `edge://extensions/`，开启「开发者模式」。
2. 选择「加载已解压的扩展程序」，选中包含 `manifest.json` 的目录。加载后请保留该目录。若已安装旧版新标签页扩展，先停用旧版。
3. 按 `Ctrl+T` 测试。默认打开 [Starki 起始页](https://starkij.github.io/start/)。若浏览器询问是否保留更改，选择保留。
4. 点击浏览器扩展菜单里的「Starki · 新标签页」，或进入其「扩展选项」。在「打开地址」中填写目标，点击「试打开」可先检查效果。点击「保存」后，下次新建标签页时生效。「恢复默认」也需保存。

目标可以是完整的 HTTP 或 HTTPS 网址，也可以是本机文件。使用本地起始页时，复制本机 `start/index.html` 的绝对路径，或用浏览器打开该文件后复制地址栏里的 `file:///` 网址。例如 `D:\Sites\StarkiJ.github.io\start\index.html` 和 `file:///D:/Sites/StarkiJ.github.io/start/index.html` 指向同一文件。若浏览器提示权限不足，在扩展详情中开启「允许访问文件网址」。

扩展只在当前浏览器配置中保存目标地址。要恢复浏览器原有的新标签页，停用或移除此扩展即可。

### 共享代码和维护说明

修改新标签页扩展后，在项目根目录运行以下命令，确保下载包与暂存的扩展源码一致。

```sh
git add start/extension
git -c core.autocrlf=false archive --format=zip -o start/Starki-NewTab.zip "$(git write-tree):start/extension"
git add start/Starki-NewTab.zip
```

跨页面共用的随机函数和文件下载功能放在 [shared](shared/)。[tools/shared](tools/shared/) 提供工具的结果展示功能。[games/shared](games/shared/) 供贪吃蛇和俄罗斯方块共用计分、暂停和输入控制。

各功能的维护说明见[起始页备份](start/data/README.md)、[节点战争](games/node-wars/README.md)、[家谱备份](tools/family-atlas/data/README.md)和 [Offer 对比数据](tools/offer-compare/data/README.md)。

## 检查

检查需要 Node.js 22 或更高版本。生成和检查公开站点无需本地笔记仓库或私有数据。

```text
npm run check          # 测试、生成内容、页面、链接与资源检查
npm run test:browser   # 浏览器冒烟测试，需要 Windows 和 Microsoft Edge
npm run check:all      # 运行上述全部检查
npm run check:private  # 可选，单独校验本机的 Offer private.json
```

若只需更新 Offer 资源版本，可运行 `npm run version:offer-assets`。PowerShell 无法运行 `npm.ps1` 时可使用 `npm.cmd`。
