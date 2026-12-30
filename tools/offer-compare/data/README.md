# Offer 分析对比数据文件

公开页面默认读取 `examples.json` 中的代称示例。为保证示例和自动化测试结果
可复现，该文件固定使用 2026 年税务年份，不随系统日期自动变化；实际比较时
可在页面设置中修改税务年份。

如需在本机使用真实 Offer，请创建同目录下的
`private.json`。Git 忽略本目录中除 `README.md` 和 `examples.json` 外的所有文件和子目录。
私有数据与公开示例都采用页面“导出 JSON”得到的
完整规范化结构：顶层固定包含 `version`、`settings` 和 `offers`，
可继承的 Offer 字段使用 `null` 表示采用默认设置。
为便于阅读和维护，`schedule.days` 中的每个工作日对象固定写在一行；
页面导出的 JSON 也使用相同排版。

每个 Offer 可以通过 `socialInsuranceRate` 覆盖默认个人社保比例，
通过 `housingFundBaseMonthly` 单独指定公积金月缴存基数（单位为元，支持 0），
并通过 `schedule.lunchBreakHours`、`schedule.dinnerBreakHours` 覆盖
默认休息时长；留为 `null` 时继续继承 `settings`。休息时长按 Offer
统一设置，不再细分到排班表中的单个班次。

公积金基数为 `null` 或缺省时，取月薪与城市预设上限中的较低值。未收录该城市或年度时采用月薪。手动值始终优先，可精确到分。城市名支持“北京”和“北京市”等写法。工具按当地公布的所选年度标准和配置的缴存月数年化估算。

2026 年预设覆盖北上广深及最近一期公布的 15 座新一线城市。[2025 年完整名单](https://www.yicai.com/news/102638963.html) · [2026 年起停止发布分级结果的说明](https://www.datayicai.com/reports/916)

苏州和成都的单方月缴存额向上取整到元。深圳、重庆、武汉和东莞采用基数乘以比例、保留到分的估算口径，其余预设按单方月缴存额四舍五入到元。表内上限适用于普通在职职工。

| 城市 | 缴存年度 | 月基数上限 | 政策来源 |
| --- | --- | ---: | --- |
| 北京 | 2026-07 至 2027-06 | 36,348 元 | [北京市人民政府](https://www.beijing.gov.cn/zhengce/zhengcefagui/202608/t20260824_4834975.html) |
| 上海 | 2026-07 至 2027-06 | 37,731 元 | [上海市人民政府](https://www.shanghai.gov.cn/gwk/affairs/content/0064@f3d788ec72e9404ebcbf3d27fda98435) |
| 广州 | 2026-07 起 | 41,697 元 | [广州市越秀区政府](https://www.yuexiu.gov.cn/zmhd/hygq/content/post_10966810.html) |
| 深圳 | 2026-07 起 | 48,471 元 | [深圳市公积金中心](https://www.sz.gov.cn/hdjl/ywzsk/jsj/zfgjj/content/post_12893587.html) · [上限金额](https://m.bendibao.com/bsy608251.html) |
| 成都 | 2026 自然年 | 32,969 元 | [成都公积金管委会通知（转载）](https://hrlib.ciic-cloud.cn/news/info?id=01m0w61940aehp09mac7n49c32) · [缴存额计算](https://m.cd.bendibao.com/live/211864.shtm) |
| 杭州 | 2026-07 起 | 42,151 元 | [杭州公积金中心通知（转载）](https://apiv4.cst123.cn/cst/news/shareDetail?id=1265385379872112640) |
| 重庆 | 2026 自然年 | 31,393 元 | [重庆市公积金中心文件](https://public.ciicbj.cn/hrlib/kb/template/2026/08/26/01m0yvstyp3vd9bcgtyh1kr9br.pdf) |
| 武汉 | 2026 自然年 | 36,072.25 元 | [武汉公积金中心](https://gjj.wuhan.gov.cn/hdjl/zcwd/zwzx_content_2024.html?metadataid=69282) |
| 苏州 | 2026-07 起 | 40,600 元 | [苏州市政府](https://www.suzhou.gov.cn/szsrmzf/bmwj/202607/4ebad3bfb66a40a09eb0997a93899cd2.shtml) · [缴存实施细则](https://www.wujiang.gov.cn/zgwj/c112414/202501/c4d1e493970648c6803e33248d59045d.shtml) |
| 西安 | 2026-07 起 | 32,726 元 | [西安公积金中心](https://zfgjj.xa.gov.cn/gzdt/tzgg/2070405479618592769.html) |
| 南京 | 2026-07 起 | 42,400 元 | [南京公积金中心](https://gjj.nanjing.gov.cn/zwgk/tzgg/202607/t20260717_5878580.html) |
| 长沙 | 2026-07 起 | 32,744 元 | [长沙晚报引述市公积金中心](https://gxlg.icswb.com/h/151/20260708/986000.html) |
| 郑州 | 2026-07 起 | 28,849 元 | [郑州公积金中心](https://zzgjj.zhengzhou.gov.cn/gjjg/10200396.jhtml) |
| 天津 | 2026-07 起 | 28,917 元 | [天津公积金中心](https://www.zfgjj.cn/tjgjjcms/mainSiteApp/content/app_zwgk/app_zcwj/app_bsgfxwj/app_bsgfxwj/379421.html) |
| 合肥 | 2026 自然年 | 31,564 元 | [合肥市公积金中心通知（转载）](https://www.thepaper.cn/newsDetail_forward_33482220) |
| 青岛 | 2026-07 起 | 34,342.75 元 | [青岛政务网](https://www.qingdao.gov.cn/ywdt/zwzl/zxwdpt_00/zxwdpt_39/202607/t20260706_10652736.shtml) |
| 东莞 | 2026-07 起 | 27,700 元 | [东莞市公积金中心](https://dggjj.dg.gov.cn/zzzq/xwzx/content/post_4577666.html) |
| 宁波 | 2026-07 起 | 38,907 元（暂行） | [海曙区政府](https://www.haishu.gov.cn/col/col1229100020/art/2026/art_ed8daf35d53e482893accae0bcb57abd.html) |
| 佛山 | 2026-07 起 | 31,395 元 | [佛山市公积金中心通告（转载）](https://static.nfnews.com/content/202606/29/c12573188.html) |

## 启动与重置

页面优先显示当前浏览器中有效的自动保存数据。没有可用存档时，依次使用
`private.json`、`examples.json`，两者均不可用时从空白数据开始。

即使已有浏览器存档，初始化时仍先请求 `private.json`，读取或校验失败时再请求
`examples.json`。页面将这一结果保留为重置用的快照，然后读取浏览器存档。
修改本机文件后需刷新页面才能更新快照。

页面编辑只保存在当前浏览器。要更新本机文件，请导出 JSON 并手动替换
`private.json`。可在仓库根目录运行 `npm run check:private` 校验该文件。
默认测试只校验公开示例和测试样本。
