import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const SEMVER_PATTERN = /^[0-9]+\.[0-9]+\.[0-9]+$/;
export const TAG_PATTERN = /^v[0-9]+\.[0-9]+\.[0-9]+$/;

export function parseSemverTag(tag) {
  if (typeof tag !== 'string' || !TAG_PATTERN.test(tag)) {
    throw new Error(
      `Invalid release tag ${JSON.stringify(tag)}: expected strict format vX.Y.Z (matching ${TAG_PATTERN}).`
    );
  }
  return tag.slice(1);
}

async function readJsonVersion(filePath, label) {
  let raw;
  try {
    raw = await fs.readFile(filePath, 'utf8');
  } catch (err) {
    throw new Error(`Unable to read ${label} (${filePath}): ${err.message}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`Invalid JSON in ${label} (${filePath}): ${err.message}`);
  }
  const version = parsed?.version;
  if (typeof version !== 'string' || !SEMVER_PATTERN.test(version)) {
    throw new Error(
      `Invalid version in ${label}: ${JSON.stringify(version)} (expected strict X.Y.Z semantic version).`
    );
  }
  return version;
}

export async function verifyVersionParity({
  rootDir = path.resolve(import.meta.dirname, '..'),
  tag = undefined,
  requireTag = false,
  checkDist = false,
} = {}) {
  const errors = [];
  const versions = {};

  const targets = [
    { key: 'packageJson', label: 'package.json', filePath: path.join(rootDir, 'package.json') },
    {
      key: 'extensionManifest',
      label: 'extension/manifest.json',
      filePath: path.join(rootDir, 'extension', 'manifest.json'),
    },
  ];
  if (checkDist) {
    targets.push({
      key: 'distManifest',
      label: 'dist/manifest.json',
      filePath: path.join(rootDir, 'dist', 'manifest.json'),
    });
  }

  for (const target of targets) {
    try {
      versions[target.key] = await readJsonVersion(target.filePath, target.label);
    } catch (err) {
      errors.push(err.message);
    }
  }

  let tagVersion = null;
  if (tag !== undefined && tag !== '') {
    try {
      tagVersion = parseSemverTag(tag);
    } catch (err) {
      errors.push(err.message);
    }
  } else if (requireTag) {
    errors.push('Release tag is required (pass --tag vX.Y.Z or set RELEASE_TAG=vX.Y.Z).');
  }

  if (tagVersion !== null) {
    for (const target of targets) {
      const fileVersion = versions[target.key];
      if (fileVersion && fileVersion !== tagVersion) {
        errors.push(
          `Version mismatch: ${target.label} has "${fileVersion}", but release tag "${tag}" expects "${tagVersion}".`
        );
      }
    }
  } else if (versions.packageJson) {
    for (const target of targets.slice(1)) {
      const fileVersion = versions[target.key];
      if (fileVersion && fileVersion !== versions.packageJson) {
        errors.push(
          `Version mismatch: ${target.label} has "${fileVersion}", but package.json has "${versions.packageJson}".`
        );
      }
    }
  }

  if (errors.length > 0) {
    throw new Error(errors.join('\n'));
  }

  return {
    version: tagVersion ?? versions.packageJson,
    tag: tagVersion ? `v${tagVersion}` : null,
    versions,
  };
}

function parseArgs(argv) {
  const options = {
    tag: process.env.RELEASE_TAG || undefined,
    requireTag: false,
    checkDist: false,
    rootDir: path.resolve(import.meta.dirname, '..'),
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--tag') {
      if (i + 1 >= argv.length) {
        throw new Error('Missing value for --tag.');
      }
      options.tag = argv[++i];
    } else if (arg.startsWith('--tag=')) {
      options.tag = arg.slice('--tag='.length);
    } else if (arg === '--require-tag') {
      options.requireTag = true;
    } else if (arg === '--check-dist') {
      options.checkDist = true;
    } else if (arg === '--root') {
      if (i + 1 >= argv.length) {
        throw new Error('Missing value for --root.');
      }
      options.rootDir = path.resolve(argv[++i]);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return options;
}

const isMain =
  process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isMain) {
  try {
    const options = parseArgs(process.argv.slice(2));
    const result = await verifyVersionParity(options);
    const suffix = result.tag ? ` (tag ${result.tag})` : '';
    console.log(`Version parity verified: ${result.version}${suffix}`);
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
