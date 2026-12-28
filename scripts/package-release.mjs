import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import zlib from 'node:zlib';
import { verifyVersionParity } from './verify-version.mjs';

// Fixed DOS timestamp: 1980-01-01 00:00:00 (ensures deterministic ZIP output).
const FIXED_DOS_TIME = 0x0000;
const FIXED_DOS_DATE = 0x0021;
const UTF8_FLAG = 0x0800;
const REGULAR_FILE_ATTR = (0o100644 << 16) >>> 0;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Builds a deterministic PKZIP archive buffer from { name, data } entries.
 * Entries are sorted lexicographically by POSIX path and written with fixed
 * timestamps and file permissions for byte-for-byte reproducibility.
 */
export function createDeterministicZip(entries) {
  const sorted = [...entries]
    .map((entry) => ({
      name: entry.name.split(path.sep).join('/'),
      data: Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data),
    }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of sorted) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const uncompressed = entry.data;
    const deflated = zlib.deflateRawSync(uncompressed, { level: 9 });
    const useDeflate = deflated.length < uncompressed.length;
    const method = useDeflate ? 8 : 0;
    const payload = useDeflate ? deflated : uncompressed;
    const crc = crc32(uncompressed);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(UTF8_FLAG, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(FIXED_DOS_TIME, 10);
    localHeader.writeUInt16LE(FIXED_DOS_DATE, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(uncompressed.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, payload);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE((3 << 8) | 20, 4); // Unix creator, version 2.0
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(UTF8_FLAG, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(FIXED_DOS_TIME, 12);
    centralHeader.writeUInt16LE(FIXED_DOS_DATE, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(uncompressed.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(REGULAR_FILE_ATTR, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralDirSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const endOfCentralDir = Buffer.alloc(22);
  endOfCentralDir.writeUInt32LE(0x06054b50, 0);
  endOfCentralDir.writeUInt16LE(0, 4);
  endOfCentralDir.writeUInt16LE(0, 6);
  endOfCentralDir.writeUInt16LE(sorted.length, 8);
  endOfCentralDir.writeUInt16LE(sorted.length, 10);
  endOfCentralDir.writeUInt32LE(centralDirSize, 12);
  endOfCentralDir.writeUInt32LE(offset, 16);
  endOfCentralDir.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, endOfCentralDir]);
}

async function collectDirectoryFiles(baseDir, currentDir = baseDir) {
  const dirEntries = await fs.readdir(currentDir, { withFileTypes: true });
  const files = [];
  for (const entry of dirEntries) {
    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectDirectoryFiles(baseDir, fullPath)));
    } else if (entry.isFile()) {
      const relPath = path.relative(baseDir, fullPath).split(path.sep).join('/');
      files.push({ name: relPath, fullPath });
    }
  }
  return files.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

function listTrackedFiles(rootDir) {
  const output = execFileSync('git', ['ls-files', '-z'], {
    cwd: rootDir,
    encoding: 'buffer',
  });
  return output
    .toString('utf8')
    .split('\0')
    .filter(Boolean)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

export function sha256Hex(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export async function packageRelease({
  rootDir = path.resolve(import.meta.dirname, '..'),
  outDir = undefined,
  tag = undefined,
  requireTag = false,
} = {}) {
  const distDir = path.join(rootDir, 'dist');
  try {
    await fs.access(path.join(distDir, 'manifest.json'));
  } catch {
    throw new Error(
      `Built extension directory not found at ${distDir}. Run "npm run build" before packaging.`
    );
  }

  const { version } = await verifyVersionParity({
    rootDir,
    tag,
    requireTag,
    checkDist: true,
  });

  const targetDir = outDir ? path.resolve(outDir) : path.join(rootDir, 'releases', `v${version}`);
  await fs.mkdir(targetDir, { recursive: true });

  const distFiles = await collectDirectoryFiles(distDir);
  if (distFiles.length === 0) {
    throw new Error(`No files found in ${distDir}. Run "npm run build" before packaging.`);
  }
  const extensionEntries = await Promise.all(
    distFiles.map(async (file) => ({
      name: file.name,
      data: await fs.readFile(file.fullPath),
    }))
  );

  const trackedPaths = listTrackedFiles(rootDir);
  if (trackedPaths.length === 0) {
    throw new Error(`No git-tracked files found in ${rootDir}.`);
  }
  const sourceEntries = [];
  for (const relPath of trackedPaths) {
    const fullPath = path.join(rootDir, relPath);
    const stat = await fs.lstat(fullPath);
    if (stat.isFile()) {
      sourceEntries.push({
        name: relPath,
        data: await fs.readFile(fullPath),
      });
    }
  }

  const extensionZipName = `GPT-WebExporter-v${version}.zip`;
  const sourceZipName = `GPT-WebExporter-v${version}-source.zip`;
  const checksumsName = 'SHA256SUMS.txt';

  const extensionZipBuf = createDeterministicZip(extensionEntries);
  const sourceZipBuf = createDeterministicZip(sourceEntries);

  const extensionZipPath = path.join(targetDir, extensionZipName);
  const sourceZipPath = path.join(targetDir, sourceZipName);
  const checksumsPath = path.join(targetDir, checksumsName);

  await fs.writeFile(extensionZipPath, extensionZipBuf);
  await fs.writeFile(sourceZipPath, sourceZipBuf);

  const checksumRows = [
    { name: extensionZipName, digest: sha256Hex(extensionZipBuf) },
    { name: sourceZipName, digest: sha256Hex(sourceZipBuf) },
  ].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

  const checksumsContent = checksumRows.map((row) => `${row.digest}  ${row.name}\n`).join('');
  await fs.writeFile(checksumsPath, checksumsContent, 'utf8');

  return {
    version,
    outDir: targetDir,
    extensionZipPath,
    sourceZipPath,
    checksumsPath,
    checksums: Object.fromEntries(checksumRows.map((row) => [row.name, row.digest])),
    extensionFileCount: extensionEntries.length,
    sourceFileCount: sourceEntries.length,
  };
}

function parseArgs(argv) {
  const options = {
    tag: process.env.RELEASE_TAG || undefined,
    requireTag: false,
    outDir: undefined,
    rootDir: path.resolve(import.meta.dirname, '..'),
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--out-dir') {
      if (i + 1 >= argv.length) {
        throw new Error('Missing value for --out-dir.');
      }
      options.outDir = argv[++i];
    } else if (arg.startsWith('--out-dir=')) {
      options.outDir = arg.slice('--out-dir='.length);
    } else if (arg === '--tag') {
      if (i + 1 >= argv.length) {
        throw new Error('Missing value for --tag.');
      }
      options.tag = argv[++i];
    } else if (arg.startsWith('--tag=')) {
      options.tag = arg.slice('--tag='.length);
    } else if (arg === '--require-tag') {
      options.requireTag = true;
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
    const result = await packageRelease(options);
    console.log(`Packaged release v${result.version} into ${result.outDir}:`);
    console.log(
      `  - ${path.basename(result.extensionZipPath)} (${result.extensionFileCount} files)`
    );
    console.log(`  - ${path.basename(result.sourceZipPath)} (${result.sourceFileCount} files)`);
    console.log(`  - ${path.basename(result.checksumsPath)}`);
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
