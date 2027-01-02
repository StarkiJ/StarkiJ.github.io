# StarkiJ.github.io

[个人主页](https://starkij.github.io/)，包含浏览器起始页、工具和小游戏。

## 本地预览

直接打开 [index.html](index.html) 即可浏览。若 `StarkiJ.notes` 与本仓库位于同一目录，页面还会加载本地笔记。

如需在本地加载 Offer 公开示例，在项目根目录运行以下命令，然后打开[本地主页](http://127.0.0.1:8000/index.html)。

```sh
python -m http.server 8000 --bind 127.0.0.1
```

预览服务也能访问 Git 忽略的本地文件，请保留 `--bind 127.0.0.1`。

## 浏览器起始页

打开[在线起始页](https://starkij.github.io/start/)或本地的 [start/index.html](start/index.html)。点击搜索框旁的箭头可管理搜索引擎和快捷指令。输入关键词后点击网站图标，可在该网站内搜索。清空搜索引擎后，搜索按钮变为「添加引擎」，仅支持内置站内搜索的网站仍可搜索。

右键点击图标可编辑快捷方式，拖动图标可排序。触屏设备上先长按图标进入管理模式。

在右上角的「设置」中选择主题、调整布局。先选择「山水」「海岸」「城市」或「极简」系列，再点击下方的主题缩略图即时预览。切换系列不会改变当前主题。点击「查看效果」可收起面板，点击「保存」保留更改，点击「取消」恢复原设置。

在线版和本地版的配置分别保存在浏览器中，可通过「配置备份」导出和导入当前版本的 JSON 文件。网站或搜索引擎列表缺失时使用预设值，空列表保持为空。默认引擎缺失或无效时选用列表中的第一个。主题缺失或无法识别时使用「青山晨雾」。

读取配置时，布局数值会按滑块步长就近取整，低于最小值时使用最小值。格式错误的布局项单独恢复默认值，其他设置保持不变。

起始页默认向 [I5P](https://www.i5p.com/zh/apidoc) 查询公网 IP、地区和运营商。点击左下角的 IP 可复制，点击地区或运营商可刷新。在设置中关闭「显示 IP、地区和运营商」并保存后，页面将停止查询。

### 自定义 Chrome 和 Edge 的新标签页

1. [下载扩展](start/Starki-NewTab.zip)并解压，或直接使用项目中的 [start/extension/](start/extension/) 目录。
2. 打开 `chrome://extensions/` 或 `edge://extensions/`，开启「开发者模式」，点击「加载已解压的扩展程序」，选择包含 `manifest.json` 的目录。
3. 按 `Ctrl+T` 验证。要更换页面，在扩展选项中填写网址或本地文件的绝对路径并保存。

扩展使用 `favicon` 权限读取网站图标。使用本地文件时，可能还需在扩展详情中开启「允许访问文件网址」。

## 维护公开站点

- 新增工具或游戏时，在 `tools/<名称>/` 或 `games/<名称>/` 下创建 `index.html`，并在[首页](index.html)添加卡片。为可索引页面设置完整的 `canonical` 网址。
- 在 [site-content.json](site-content.json) 中修改导航。使用统一页头的页面需引用 [styles.css](styles.css)，并在正文开头预留 `<header class="site-header"></header>`。

在项目根目录运行维护命令，需 Node.js 22 或更高版本。

```sh
npm run generate   # 更新页头、站点地图和资源版本
npm run check      # 运行单元测试和站点检查
npm run check:all  # 包含上述检查和浏览器测试，需 Windows 和 Edge
```

### 打包新标签页扩展

修改扩展后，用暂存的源码更新下载包。

```sh
git add start/extension
git -c core.autocrlf=false archive --format=zip -o start/Starki-NewTab.zip "$(git write-tree):start/extension"
git add start/Starki-NewTab.zip
```

### 相关文档

[起始页备份](start/data/README.md) · [节点战争](games/node-wars/README.md) · [家谱备份](tools/family-atlas/data/README.md) · [Offer 对比数据](tools/offer-compare/data/README.md)
