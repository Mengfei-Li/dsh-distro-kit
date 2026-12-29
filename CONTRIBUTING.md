# Contributing

Use a clean checkout and run `node --test`, `node scripts/audit.mjs`, and `node kit.mjs apply`. To check particular private names or paths, pass `--forbid` once per literal or set `DISTRO_AUDIT_FORBID` to newline-separated literals.

Keep patches in manifest order and in LF format. Use `dsh-distro-kit contributors <noreply@example.com>` in patch mail headers, express dates in UTC, and keep upstream license and provenance notices. Document the upstream source pin and the checks you ran.
