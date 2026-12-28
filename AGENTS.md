# AGENTS.md

Guidelines for contributors and coding agents working in `GPT-WebExporter`.

## Environment Requirements

- **Node.js**: `>=22.0.0` (declared in `package.json` under `engines.node` and required by `import.meta.dirname` in `scripts/build.mjs`).
- Verify your local runtime before making changes:

  ```sh
  node -v
  ```

## Local Validation & CI Parity Commands

GitHub Actions (`.github/workflows/ci.yml`) runs `npm ci`, `npm test`, and `npm run build` on `ubuntu-latest` with Node.js 22 for every pull request targeting `main` and every push to `main`. Run these commands from the repository root before opening or updating a pull request:

```sh
npm ci
npm run check         # Run Biome lint, format, and import-order checks (strict exit code)
npm run lint          # Run Biome static analysis only
npm run format:check  # Verify formatting without modifying files
npm run format        # Auto-format supported source files with Biome
npm test              # Run the Node.js unit test suite
npm run build         # Build extension bundles and copy static assets into dist/
```

### Expected Results

- `npm ci`: Installs exact dependencies from `package-lock.json`.
- `npm run check`: Runs Biome lint, format, and import-order checks with a strict non-zero exit code on issues.
- `npm test`: Runs `node --test tests/*.test.mjs`. Without private local fixtures (`fixtures/`), the synthetic tests should pass and the private-fixture tests should skip cleanly.
- `npm run build`: Runs `node scripts/build.mjs` to bundle the extension into `dist/` via `esbuild` and regenerate `THIRD_PARTY_NOTICES.txt`.

## Pre-Commit Hooks

- Git hooks are managed by [Lefthook](https://lefthook.dev/) (`lefthook.yml`) and installed automatically via `npm run prepare` during `npm install`.
- On `git commit`, Lefthook runs Biome checks on staged files and blocks commits with formatting or lint failures.
- Do not bypass hooks with `--no-verify` or disable lint rules globally to make checks pass.

## Repository Conventions & Guardrails

- **Formatting & linting**: Managed by Biome (`biome.json`) and aligned with `.editorconfig` (tab indentation, LF line endings).
- **Generated output (`dist/`)**: Do not manually edit or lint files in `dist/`. `scripts/build.mjs` generates minified bundles and copies extension assets into `dist/`.
- **Chrome extension globals**: `biome.json` configures the `chrome` global only for `extension/background.js`, `src/collector.js`, and `src/export-job.js` while keeping strict `noUndeclaredVariables` enabled everywhere else.
- **Git blame**: To ignore the one-time baseline Biome reformatting commit in `git blame`, configure:

  ```sh
  git config blame.ignoreRevsFile .git-blame-ignore-revs
  ```
- Do not modify existing test cases in `tests/` or weaken test assertions to mask failures.
- Keep `package-lock.json` in sync whenever dependencies change so `npm ci` remains reproducible in CI.

## Release Commands

Verify version parity across `package.json` and `extension/manifest.json` (and optionally `dist/manifest.json` and a release tag):

```sh
npm run verify:version
npm run verify:version -- --check-dist
RELEASE_TAG=v0.1.4 npm run verify:version -- --require-tag --check-dist
```

Package deterministic release archives (`GPT-WebExporter-v<version>.zip`, `GPT-WebExporter-v<version>-source.zip`) and `SHA256SUMS.txt` into `releases/v<version>/` (or a custom directory via `--out-dir`):

```sh
npm run package:release
```

Run the full local verification and release packaging pipeline in one command:

```sh
npm test && npm run build && npm run verify:version -- --check-dist && npm run package:release
```

To simulate a tagged CI release locally for version `X.Y.Z`:

```sh
RELEASE_TAG=vX.Y.Z sh -c 'npm test && npm run build && npm run verify:version -- --require-tag --check-dist && npm run package:release -- --require-tag'
```

## Release checklist

1. Bump `"version"` in both `package.json` and `extension/manifest.json` to the same `X.Y.Z` semantic version.
2. Run `npm test && npm run build && RELEASE_TAG=vX.Y.Z npm run verify:version -- --require-tag --check-dist && RELEASE_TAG=vX.Y.Z npm run package:release -- --require-tag`.
3. Commit the updated files (including rebuilt `dist/` and `THIRD_PARTY_NOTICES.txt` if changed).
4. Push a matching `vX.Y.Z` git tag to trigger `.github/workflows/release.yml`, which verifies tests and version parity, packages both ZIPs and `SHA256SUMS.txt`, generates build provenance attestations, and publishes the GitHub Release.
