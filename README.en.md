# DSH Distro Kit

This is an **unofficial**, MIT-licensed toolkit. It uses DeepSeek Harness desktop source and one JSON file to build a Windows installer with your own branding. It is independently maintained and has no official partnership or endorsement from upstream. See the [license](LICENSE), [notices](NOTICE), and [upstream brand guidelines](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.4.0-rc.2/BRAND_GUIDELINES.md).

[简体中文](README.md)

## Requirements

Tested on **Windows x64** only. macOS and Linux are untested. The kit currently pins `dsh-v0.4.0-rc.2`.

Install [Node.js](https://nodejs.org/) 24.22.3 or a newer 24.x, [Git](https://git-scm.com/downloads), [PowerShell 7](https://github.com/PowerShell/PowerShell/releases), the [.NET 10 x64 SDK](https://dotnet.microsoft.com/download/dotnet/10.0), [Visual Studio Build Tools](https://visualstudio.microsoft.com/downloads/) with Desktop development with C++, and [7-Zip](https://www.7-zip.org/). The Windows system `tar` works. Allow at least 15 GiB and use a dedicated work directory with a short path. Setup, first downloads, and compilation depend on your machine and network. Budget about 1–2 hours for a first full attempt.

## Try the Acme example

Download and extract this repository or clone it, then open PowerShell at the repository root.

```powershell
npm install -g pnpm@11.28.5
node kit.mjs check
node kit.mjs apply
node kit.mjs validate --config examples/acme/distro.json
```

`check` checks the toolchain, free space, and connectivity. Open a new PowerShell window to pick up newly installed tools. `apply` downloads the pinned upstream source and applies the patches without installing upstream dependencies. `validate` checks the example configuration and its referenced files.

```powershell
node kit.mjs build --config examples/acme/distro.json
node kit.mjs verify --config examples/acme/distro.json
```

`build` calls the upstream Windows x64 unsigned packaging command. Add `--through preflight` to stop before packaging. On failure, open the log named in the error, fix the problem, and rerun the same command. Use a new `--work` directory when changing the patch stack. Find the installer, `SHA256SUMS.txt`, and license notices in `dist/distro-*/`. `dist/latest.json` records the current directory. When using `--work`, pass the same directory to all commands.

`verify` inspects an installer from your own build or another trusted source and checks identifiers, configuration, and selected brand assets. Pass the path to `7z.exe` with `--seven-zip` if 7-Zip is installed elsewhere. To inspect an existing test installer from the same configuration, pass `--installer`. Test installation, startup, sign-in, and network behavior before release. The Windows GitHub workflow keeps checksums, notices, and logs.

Open licenses and notices from About or the installation's `LICENSES` folder. For unattended removal on Windows, run the registered `QuietUninstallString`. It waits for cleanup and returns its exit code. Calling the NSIS uninstaller directly with `/S` still uses NSIS's asynchronous self-copy entry point.

## Use your own brand

```powershell
node kit.mjs init
node kit.mjs validate --config distro.json
node kit.mjs build --config distro.json
node kit.mjs verify --config distro.json
```

After `init`, edit `distro.json` and replace the images in `assets/` before validation and packaging. Acme is fictional. Use your own product name, icons, and installer artwork. Avoid upstream's full name as a product name and any implication of upstream authorization.

- Set `productName`, `displayName`, `companyName`, `shortcutName`, `productVersion`, and `artifactPrefix` for installation and display. Use `appId`, `dataName`, `cliName`, and `protocolScheme` to distinguish your build from other distributions.
- Set `assetDir` and `brand` to replace native artwork and home-page branding. Real model names, protocols, and copyright notices are preserved.
- The starter configuration and Acme example set `updateFeed` and `mandatoryUpdatePolicy` to `off`, disabling the automatic update feed and mandatory update page. A custom automatic update feed requires upstream's signed packaging process, HTTPS hosting, and the expected update files.
- Both configurations set `disableOfficialReporting: true` to disable nine upstream logging, telemetry, and feedback entries. `disabledEntries` can add entries. Network access by models, accounts, tools, and plugins depends on their own settings.
- Use trusted configurations, installers, plugins, and import modules. Plugins and first-start import modules run as application code. Keep local packaging inputs in the directory containing the configuration file or its subdirectories.

[Configuration reference](docs/config.md) · [Login plugin example](docs/login-plugin.md) · [Reporting settings](docs/reporting.md)

Distributors are responsible for account and model services, privacy disclosures, code signing, updates, and distribution. Unsigned test installers may trigger Windows SmartScreen. Ship the notices from the output directory with the installer, preserve dependency licenses and notices, and check redistribution terms and corresponding-source obligations for added plugins, artwork, and third-party components. See [NOTICE](NOTICE).

## Follow upstream

Run `node kit.mjs follow --to NEW_TAG` and review patch conflicts and the default packaging configuration. Resolve conflicts and verify a fresh installer before updating the patch stack and source pin. The scheduled workflow reports newer tags in its logs. See the [maintenance guide](docs/follow.md).
