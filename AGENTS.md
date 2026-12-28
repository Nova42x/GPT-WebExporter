# AGENTS.md

Instructions for contributors and coding agents working in `GPT-WebExporter`.

## Local Validation Commands

Run these commands from the repository root before opening or updating a pull request:

```bash
npm run check         # Run Biome lint, format, and import-order checks (strict exit code)
npm run lint          # Run Biome static analysis only
npm run format:check  # Verify formatting without modifying files
npm run format        # Auto-format supported source files with Biome
npm run build         # Build extension bundles and copy static assets into dist/
npm test              # Run the Node.js unit test suite
```

## Pre-Commit Hooks

- Git hooks are managed by [Lefthook](https://lefthook.dev/) (`lefthook.yml`) and installed automatically via `npm run prepare` during `npm install`.
- On `git commit`, Lefthook runs Biome checks on staged files and blocks commits with formatting or lint failures.
- Do not bypass hooks with `--no-verify` or disable lint rules globally to make checks pass.

## Repository Conventions

- **Formatting & linting**: Managed by Biome (`biome.json`) and aligned with `.editorconfig` (tab indentation, LF line endings).
- **Generated output (`dist/`)**: Do not manually edit or lint files in `dist/`. `scripts/build.mjs` generates minified bundles and copies extension assets into `dist/`.
- **Chrome extension globals**: `biome.json` configures the `chrome` global only for `extension/background.js`, `src/collector.js`, and `src/export-job.js` while keeping strict `noUndeclaredVariables` enabled everywhere else.
- **Git blame**: To ignore the one-time baseline Biome reformatting commit in `git blame`, configure:

  ```bash
  git config blame.ignoreRevsFile .git-blame-ignore-revs
  ```
