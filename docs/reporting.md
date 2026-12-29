# 关闭官方上报

`disableOfficialReporting: true` 把禁用清单加入桌面随包 Profile 的最后一层。准备阶段按发布版条目 ID 和包名核对上游 Profile，防止改名后静默失效。`verify` 从安装包检查禁用标记。

| 范围 | Profile 条目 ID |
| --- | --- |
| 会话日志 | `session-log-deepseek`、`ui-settings-session-log` |
| 会话与桌面遥测 | `session-telemetry-otel`、`desktop-product-telemetry` |
| 插件包清单 | `plugin-package-inventory-deepseek` |
| 产品分析 | `product-analytics` |
| 命令和消息反馈 | `command-feedback`、`message-feedback`、`ui-message-feedback` |

`disabledEntries` 可追加禁用的官方 Profile 条目。0.4.0-rc.2 补丁也识别语音输入、实时分享和朗读三个可选插件包的条目，仍需按 ID 显式选用。配置 `brand` 时，会额外禁用官方首页品牌条目并装入自己的品牌插件。更新请求由 `updateFeed` 和 `mandatoryUpdatePolicy` 管理。模型、插件、账号和工具的联网仍遵守各自设置，有需要时对安装包做隔离运行和网络抓包。
