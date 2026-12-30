# Changelog

## DSH 0.4.0-rc.2

- First public patch stack for the pinned upstream desktop source.
- Build and inspect Windows x64 unsigned test installers with independent branding and application identity.
- Include an Acme example with upstream reporting entries and update endpoints disabled.
- Show the distribution release in Settings, hide channels when the updater is off, and expose the preview badge setting.
- Register brand headlines for desktop welcome and project launchers, and allow migration modules to retry on startup.
- Confirm typed permission changes, allow distributors to tune bundled skill discovery, and handle the restricted Windows PowerShell working directory.
- Keep host verification available after installation when creating unsigned Windows application directories with `--defer-host-smoke`.
- Name the workspace folder under the user's documents with `workspaceDirectoryName`.
- Ship third-party notices in the package, open them from About, and reject build-machine paths in packaged text.
- Leave no installer backup when updates are off, and return the real exit code from quiet uninstall.
- Let confined commands write in the user's own folders on data volumes, where Windows grants Modify without the right to set integrity labels.
