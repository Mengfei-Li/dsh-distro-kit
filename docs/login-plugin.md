# 接入自己的登录插件

登录示例在 [examples/acme/login-plugin](../examples/acme/login-plugin)。它把一个按钮挂到 DSH 的布局，使用官方客户端 API 演示加入和移除本地模型配置。按钮只用回环地址上的演示数据。接入账号系统时，可以保留插件入口，替换按钮流程和模型配置。

## 试用示例

在仓库根运行以下命令。`npm pack` 只打包这一份本地插件。根项目无需安装 npm 依赖。

```powershell
New-Item -ItemType Directory -Force examples/acme/bundles | Out-Null
npm pack ./examples/acme/login-plugin --pack-destination examples/acme/bundles
```

在 `examples/acme/distro.json` 增加下面这一项，并用它构建。

```json
"preinstalledBundles": [
  { "name": "@acme/login-demo", "tarballs": "bundles" }
]
```

打开应用后，在底部动作区点演示入口。示例模型地址为 `http://127.0.0.1:18763/v1`。只有本机运行与 OpenAI Completions 兼容的合成服务时，示例模型才会返回结果。

## 移植到自己的服务

1. 改 `package.json`、`cordis.patch.yml` 和 `client.js` 中的包名与条目标识。保留 `dsh.bundle.patch` 和客户端注入声明，核对新上游版本的插件 API。
2. 按你的服务做登录、续期、退出及错误提示。通过官方凭据接口写入用户凭据，模型配置只引用凭据标识。安装包和配置文件里只放公开信息。
3. 把插件包放到配置指向的 tarball 目录。发布新版时更新包版本并替换同名的旧包，避免一个目录里同名包的多个版本。
4. 使用独立的测试用户与合成账号检查首次进入、登录失败、退出、重启和恢复。`welcomeGate: "none"` 可以让用户先到工作区，再打开你的登录入口。
