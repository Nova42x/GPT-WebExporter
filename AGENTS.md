# AGENTS.md

Guidelines for contributors and coding agents working in `GPT-WebExporter`.

## Environment Requirements

- **Node.js**: `>=22.0.0` (declared in `package.json` under `engines.node` and required by `import.meta.dirname` in `scripts/build.mjs`).
- Verify your local runtime before making changes:
  ```sh
  node -v
  ```

## Local CI Parity Commands

GitHub Actions (`.github/workflows/ci.yml`) runs the following commands in order on `ubuntu-latest` with Node.js 22 for every pull request targeting `main` and every push to `main`. Run the exact same commands locally before pushing:

```sh
npm ci
npm test
npm run build
```

### Expected Results

- `npm ci`: Installs exact dependencies from `package-lock.json`.
- `npm test`: Runs `node --test tests/*.test.mjs`. Without private local fixtures (`fixtures/`), all 40 synthetic tests should pass and the 15 private-fixture tests should skip cleanly.
- `npm run build`: Runs `node scripts/build.mjs` to bundle the extension into `dist/` via `esbuild` and regenerate `THIRD_PARTY_NOTICES.txt`.

## Guardrails

- Do not modify existing test cases in `tests/` or weaken test assertions to mask failures.
- Keep `package-lock.json` in sync whenever dependencies change so `npm ci` remains reproducible in CI.
