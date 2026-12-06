# TrienChanger Project Rules

1. **Auto-deploy workflow (GitHub -> Railway)**:
   - This repository deploys automatically to Railway whenever changes are pushed to `origin/main` (`https://github.com/trienphatlk54/tchanger.git`).
   - After finishing and verifying code edits in this project, automatically run `.\deploy.ps1 -Message "<concise summary>"` (or `node --check` on `server.mjs`, `public/app.js`, `public/player.js`, `git add -A`, `git commit`, `git push origin main`) so GitHub and Railway stay updated, unless the user explicitly asks to keep changes local only.
   - If running `git push` from a non-interactive agent shell, set `$env:GCM_INTERACTIVE='never'` and `$env:GIT_TERMINAL_PROMPT='0'` first so it fails fast instead of hanging if credentials expire.

2. **Security & Secrets**:
   - NEVER stage, commit, or push `.env`, `.env.*` (except `.env.example`), tokens, passwords, or upstream URLs in client-facing files (`public/*`).
   - Keep `server.mjs` container/cloud port dynamic (`process.env.PORT || 3180`) and bind `0.0.0.0` in cloud/container environments.
