# AGENTS.md

Instructions for developers and coding agents working on `Nova42x/GPT-WebExporter`.

## Requirements

- Node.js 22 or later.

## Local commands

Install dependencies:

```sh
npm ci
```

Run automated tests:

```sh
npm test
```

Build the unpacked browser extension into `dist/`:

```sh
npm run build
```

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
