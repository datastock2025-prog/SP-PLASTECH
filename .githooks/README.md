# Git hooks

This folder holds version-controlled git hooks so every clone shares the same
safeguards.

## Enable (once per clone)

```bash
git config core.hooksPath .githooks
```

## What runs

- **pre-commit** → `scripts/check-no-secrets.cjs`
  Blocks a commit if it stages `.env`, `.env.*` (except `.env.example`), key
  files (`*.pem`, `*.key`, `*.p12`, `*.pfx`, `*.jks`, `*.keystore`), a
  `secrets/` folder, credential JSON, or content that looks like a real secret
  (private keys, remote DB URLs with passwords, AWS/GitHub/OpenAI tokens).

The same check runs in CI (`node scripts/check-no-secrets.cjs --all`), so a
secret cannot reach `main` even if the local hook is skipped.
