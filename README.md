# DSH Distro Kit

这是一个**非官方**的 MIT 开源套件。它基于 DeepSeek Harness 的桌面源码，用一份 JSON 配置生成自己品牌的 Windows 安装包。项目独立维护，与上游没有官方合作或背书。见 [许可](LICENSE)、[声明](NOTICE)和[上游品牌规范](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.4.0-rc.2/BRAND_GUIDELINES.zh.md)。

[English](README.en.md)

## 环境

仅在 **Windows x64** 实测过。macOS 和 Linux 未测试。当前固定底座为 `dsh-v0.4.0-rc.2`。

安装 [Node.js](https://nodejs.org/) 24.22.3 或更新的 24.x、[Git](https://git-scm.com/downloads)、[PowerShell 7](https://github.com/PowerShell/PowerShell/releases)、[.NET 10 x64 SDK](https://dotnet.microsoft.com/download/dotnet/10.0)、[Visual Studio Build Tools](https://visualstudio.microsoft.com/downloads/) 的「使用 C++ 的桌面开发」工作负载和 [7-Zip](https://www.7-zip.org/)。Windows 自带的 `tar` 可用。构建预留至少 15 GiB，使用路径较短的独立工作目录。准备、首次下载和编译耗时取决于机器和网络，首次完整尝试请留出约 1–2 小时。

## 用 Acme 示例试跑

下载并解压本仓库或克隆，在仓库根目录打开 PowerShell。

```powershell
npm install -g pnpm@11.28.5
node kit.mjs check
node kit.mjs apply
node kit.mjs validate --config examples/acme/distro.json
```

`check` 检查构建工具、剩余磁盘和联网情况。打开新的 PowerShell 后再检查已安装的工具。`apply` 下载固定提交并试打补丁，无需安装上游依赖。`validate` 检查示例配置和引用的文件。

```powershell
node kit.mjs build --config examples/acme/distro.json
node kit.mjs verify --config examples/acme/distro.json
```

`build` 调用上游 Windows x64 未签名打包入口。使用 `--through preflight` 可只跑打包前检查。失败时打开提示里的日志，修复后重跑相同命令；更换补丁集时用新的 `--work` 目录。安装包、`SHA256SUMS.txt` 和许可声明在 `dist/distro-*/`，`dist/latest.json` 记录当前目录。指定 `--work` 时，各条命令须使用同一个目录。

`verify` 静态检查自己构建或信任的安装包，核对标识、配置和部分品牌素材。若 7-Zip 装在其他位置，用 `--seven-zip` 指定 `7z.exe`。若已有同配置的试用包，可用 `--installer` 指定文件。正式发行前另做实际安装、启动、登录和联网检查。GitHub 的 Windows 工作流仅保存校验值、声明和日志。

安装目录的 `LICENSES` 收录底座许可、第三方清单与套件声明，也可从「关于」打开。Windows 批量静默卸载用应用卸载项登记的 `QuietUninstallString`，它会等清理结束并传回退出码。直接执行 NSIS 卸载器并加 `/S` 仍使用 NSIS 的异步自复制入口。

## 换成自己的品牌

```powershell
node kit.mjs init
node kit.mjs validate --config distro.json
node kit.mjs build --config distro.json
node kit.mjs verify --config distro.json
```

运行 `init` 后，在验证和打包前编辑 `distro.json` 并替换 `assets/` 里的示例图。Acme 是虚构品牌。使用自己的产品名称、图标和安装素材，避免使用上游全名作产品名或让用户误以为经上游授权。

- 用 `productName`、`displayName`、`companyName`、`shortcutName`、`productVersion` 和 `artifactPrefix` 设置安装及显示信息。用 `appId`、`dataName`、`cliName` 和 `protocolScheme` 与其他发行版区分。
- `assetDir` 和 `brand` 分别替换原生素材和首页品牌。真实模型名称、协议和版权声明会保留。
- 初始化配置和 Acme 示例把 `updateFeed` 与 `mandatoryUpdatePolicy` 设为 `off`，关闭自动更新源和强制更新页面。自有自动更新源需要上游签名打包流程、HTTPS 托管和对应更新文件。
- 两份配置都用 `disableOfficialReporting: true` 停用九个上游日志、遥测和反馈条目；`disabledEntries` 可追加条目。模型、账号、工具和插件的联网取决于各自的配置。
- 只使用信任的配置、安装包、插件和导入模块。插件和首次导入模块会作为应用代码运行。配置引用的本地打包文件应位于配置所在目录或子目录中。

[配置字段](docs/config.md) · [登录插件示例](docs/login-plugin.md) · [上报开关范围](docs/reporting.md)

发行方负责账号与模型服务、隐私说明、代码签名、更新和分发。未签名试用包可能触发 Windows SmartScreen。发包时把输出目录里的声明一同分发，保留依赖原有许可与声明，并核对新增插件、素材和第三方组件的再发行条款及对应源码义务。详见 [NOTICE](NOTICE)。

## 跟版

运行 `node kit.mjs follow --to NEW_TAG`，检查补丁冲突与默认打包配置。解决冲突并验证新包后，再更新补丁集和底座锁定。定时工作流在日志中提示有更新的标签。见[跟版手册](docs/follow.md)。
