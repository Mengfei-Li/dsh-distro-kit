# 配置参考

配置使用标准 JSON，`$comment` 可放说明。编辑器可以用 `$schema` 指向仓库的 `distro.schema.json`。字段错误会带字段名。配置中的路径以 `distro.json` 所在目录为基准，可用 `../` 指向相邻目录。空对象 `{}` 使用补丁的上游默认分支。示例显式关闭上报及更新，便于核对效果。

| 字段 | 填写方式 |
| --- | --- |
| `appId` | 反域名标识，如 `org.example.acme.desktop`。发行后保持稳定。 |
| `dataName` | 独立数据目录名。用小写字母、数字、短横线或下划线。修改后会使用另一套用户数据。 |
| `cliName` | 随包命令名，如 `acme`。 |
| `protocolScheme` | 系统打开链接的前缀，如 `acme-desktop`。 |
| `productName` | 应用与安装器产品名，使用自己的品牌。 |
| `productVersion` | 发行方版本，例如 `2.0.0`。用三段 0–65535 的数字，省略时跟随底座版本。 |
| `displayName` | 界面展示名。未填时使用产品名。 |
| `shortcutName` | Windows 桌面、开始菜单和「应用和功能」中的名称。采用本发行独有的名称。 |
| `companyName` | 安装包、程序版本信息与卸载项的发行方。 |
| `artifactPrefix` | 生成文件名前缀，例如 `acme-desktop`。 |
| `copyrightLine` | 原生显示的版权行。原项目与依赖的许可随源码保留。 |
| `assetDir` | 原生图标和安装器位图目录。文件清单见下。 |
| `brand` | `logo` 必填，另可填 `logoDark`、`name`、`slogan`。Logo 可用 PNG、WebP、JPEG 或 SVG。套件自动预装品牌插件。标语用于嵌入首页和独立首页。 |
| `importFrom` | 可选的首次导入模块。包含 `source`、`module` 和可选 `options`，见下方。 |
| `modelRequestIdentity` | `{ "product": "acme-desktop", "url": "https://acme.example.org/" }`。用于模型请求的产品标识。 |
| `welcomeGate` | `official` 保留官方欢迎流程。`none` 直接进入工作区。 |
| `disableOfficialReporting` | `true` 关闭内置清单中的上报和相应入口。 |
| `disabledEntries` | 需额外关闭的官方 Profile 条目 ID 数组。上游找不到条目时，打包报错。 |
| `updateFeed` | `off`、`official`，或 `{"baseUrl":"https://updates.example.org/acme/","channel":"stable"}`。也支持 `nightly`。自定义源在基础路径后加 `win-x64/`。 |
| `mandatoryUpdatePolicy` | `off`、`official` 或带 `origin` 和可选 `allowedPageOrigins` 的对象。`origin` 是 HTTPS 源的协议和域名，允许页同样填 HTTPS origin。 |
| `unsignedLabel` | 未签名版的界面后缀。空字符串隐藏该文字，文件仍未签名。 |
| `hidePreviewBadge` | 设为 `true` 时隐藏桌面客户端的预览徽标。省略时沿用上游展示。 |
| `workspaceDirectoryName` | 「文档」里默认工作区的上级文件夹名。用小写字母、数字、短横线或下划线。省略时沿用上游的文件夹名。 |
| `preinstalledBundles` | 暂存目录清单，如 `[{"name":"@example/login","tarballs":"bundles"}]`。包须包含 `dsh.bundle.patch`。 |

建议发行时显式填写 `updateFeed` 和 `mandatoryUpdatePolicy`。启用自身发行身份后，省略或 `null` 会走补丁的关闭分支。设置为 `official` 会保留底座的 unsigned 预设行为，取决于上游当版设置。

自有自动更新源由上游签名打包流程写入安装包。套件的 `build` 使用官方 unsigned 命令，接受 `off` 或 `official`。为签名流程准备的自定义源可用 `validate` 检查，并在得到签名安装包后用 `verify --installer` 核对地址。

## 发行和安装

`productVersion` 出现在安装包文件名、Windows 文件版本、「应用和功能」和「关于」中，桌面设置也会显示该版本。「关于」同时显示 DSH 底座版本，插件兼容检查与数据迁移继续使用底座版本。覆盖安装时提高 `productVersion`，保持 `appId`、`dataName` 和 `productName` 稳定。将 `updateFeed` 显式设为 `off` 时，桌面设置隐藏更新渠道。

Windows 安装默认只为当前用户注册，可用 `/S` 静默安装，`/D=` 作为最后一个参数可指定目录。卸载支持 `/S`，默认保留用户资料，并核对快捷方式所指向的安装，再移除自己的快捷方式。

## 首次导入

`source` 是运行时的旧资料绝对路径，可用 `${LOCALAPPDATA}`、`${APPDATA}`、`${HOME}` 或 `${USERPROFILE}` 开头。`module` 是相对配置文件的独立 `.mjs` 文件，可内置所需依赖或使用 Node 内建模块。它由发行方随包提供，在桌面主进程运行。

模块默认导出一个异步函数，接收 `{ importFrom, destination, options, loadYaml }`。`importFrom` 是已展开的旧目录，`destination` 是尚未创建的临时目录，`options` 来自配置，`loadYaml` 用于读取旧 YAML。只读旧目录，把待导入的数据写入 `destination`。模块成功后，桌面会将临时目录移动到正式目录，再交给 DSH 继续迁移。

默认在目标资料已存在或找不到旧目录时跳过。模块抛错时会提示用户，应用仍可启动。每套 Electron 用户资料记录一次尝试。发行方应使用独立的 `appId` 和 `dataName`，可从 [`examples/acme/import-example.mjs`](../examples/acme/import-example.mjs) 开始。

若要在以后启动时继续导入，设置 `options.retryOnStartup: true`。此时桌面每次启动都调用模块的具名导出 `importOnStartup({ importFrom, destination, options, locale })`。模块接收正式目标路径，自行负责暂存、查重与恢复。模块返回 `{ status: 'imported' | 'skipped' | 'disabled' }` 时进入应用。失败时可返回 `message` 和 `detail`，供原生对话框显示并让用户选择重试或跳过。

## 图标和安装图片

`assetDir` 下面保存这些文件。可运行 `node examples/acme/draw-assets.mjs` 重画示例。

| 路径 | 示例尺寸 |
| --- | --- |
| `resources/icon-windows.png` | 256 × 256 |
| `resources/icon-macos.png` | 512 × 512 |
| `resources/tray-windows.ico` | 32 × 32 |
| `installer/assets/brand.png`、`brand-dark.png` | 600 × 196 |
| `installer/assets/brand-2x.png`、`brand-dark-2x.png` | 1200 × 392 |
| `installer/assets/uninstaller-sidebar.png` | 164 × 314 |

## 错误与续跑

`--work` 指定工作目录，可以取较短的路径。中间文件在 `.dsh-kit/`，每一步的日志位于其版本目录下的 `logs/`。改图标、配置或插件包后重跑打包。改补丁集时使用新的工作目录。对于磁盘写满或构建被强制中断的情况，先确认原构建进程已退出，再按终端提示处理残留的锁文件。

`verify` 默认读取 `dist/latest.json` 对应的安装包和记录的 SHA-256。可以用 `--installer FILE.exe` 检查另一份安装包，此模式需另外核对 SHA-256。从最终安装包解出内容做静态检查，界面、安装卸载和网络行为仍应实测。
