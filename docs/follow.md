# 跟版手册

每个受支持的标签有一个 `patches/<版本>/manifest.json`，固定官方提交、补丁文件名与顺序。构建时先核对官方标签对应的提交。`upstream.json` 指定默认版本。

```powershell
node kit.mjs follow --from dsh-v0.4.0-rc.2 --to dsh-v0.4.0-rc.3
```

命令在 `.dsh-kit/follow/<标签>/run-*/` 创建浅克隆，按顺序试打补丁，并写 `report.json`。前置补丁失败可能导致后续补丁也报冲突。全数打上时，`candidate/` 保存可供审阅的原补丁和更新了基线的清单。

默认等价比较在同一份检出中安装依赖，读取打补丁前后的 Windows x64 unsigned Electron Builder 配置，并把两份 JSON 存在报告旁。此检查覆盖打包配置，运行时仍需单独验收。若只试补丁，用 `--apply-only`。默认比较与出包应在一次正式跟版中各做一次。

## 有冲突时

1. 看每项的 `diagnostic`，先解决顺序靠前的冲突。查看上游升级指南 `docs/upgrade-guide/` 和发生变化的调用位置。
2. 在单独的检出中重做冲突补丁。优先查看是否已经有等价的官方能力，如果有就移除对应补丁。按提交分别导出，更新清单中的顺序与文件名，保留第三方许可和公开署名。从干净标签再次试打整套补丁。
3. 放入 `patches/<新版本>/` 后，在 Windows x64 切到新的 `--work` 目录，使用 `build --upstream <新标签>` 跑完整发布。对成品跑 `verify`，并用隔离目录启动检查。前后两份打包配置均等价、且新包实测通过后，再更新 `upstream.json`。
4. 定时工作流只在日志中提示比当前锁更新的官方标签。运行 `node scripts/audit.mjs` 检查待提交的补丁、文件与图片元数据。
