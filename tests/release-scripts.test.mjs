import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { packageRelease, sha256Hex } from "../scripts/package-release.mjs";
import {
	parseSemverTag,
	verifyVersionParity,
} from "../scripts/verify-version.mjs";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");

async function createTempRepo({
	pkgVersion = "1.2.3",
	manifestVersion = "1.2.3",
	distVersion = "1.2.3",
	includeDist = true,
} = {}) {
	const dir = await fs.mkdtemp(
		path.join(os.tmpdir(), "gpt-webexporter-release-test-"),
	);
	await fs.mkdir(path.join(dir, "extension"), { recursive: true });
	await fs.mkdir(path.join(dir, "src"), { recursive: true });
	await fs.writeFile(
		path.join(dir, "package.json"),
		JSON.stringify({ name: "gpt-webexporter", version: pkgVersion }, null, 2),
	);
	await fs.writeFile(
		path.join(dir, "extension", "manifest.json"),
		JSON.stringify(
			{
				manifest_version: 3,
				name: "GPT-WebExporter",
				version: manifestVersion,
			},
			null,
			2,
		),
	);
	await fs.writeFile(
		path.join(dir, "src", "index.js"),
		"export const ok = true;\n",
	);

	if (includeDist) {
		await fs.mkdir(path.join(dir, "dist", "docs", "images"), {
			recursive: true,
		});
		await fs.writeFile(
			path.join(dir, "dist", "manifest.json"),
			JSON.stringify(
				{ manifest_version: 3, name: "GPT-WebExporter", version: distVersion },
				null,
				2,
			),
		);
		await fs.writeFile(
			path.join(dir, "dist", "background.js"),
			'console.log("bg");\n',
		);
		await fs.writeFile(
			path.join(dir, "dist", "docs", "images", "demo.png"),
			Buffer.from([0x89, 0x50, 0x4e, 0x47]),
		);
	}

	execFileSync("git", ["init", "-q"], { cwd: dir });
	execFileSync("git", ["config", "user.email", "test@example.com"], {
		cwd: dir,
	});
	execFileSync("git", ["config", "user.name", "Test User"], { cwd: dir });
	execFileSync(
		"git",
		["add", "package.json", "extension/manifest.json", "src/index.js"],
		{ cwd: dir },
	);
	execFileSync("git", ["commit", "-q", "-m", "init"], { cwd: dir });

	// Untracked local conversation sample that must never enter the source ZIP.
	await fs.mkdir(path.join(dir, "fixtures"), { recursive: true });
	await fs.writeFile(
		path.join(dir, "fixtures", "private-conversation.html"),
		"<html>secret</html>",
	);

	return dir;
}

test("parseSemverTag accepts strict vX.Y.Z tags and rejects malformed or injected tags", () => {
	assert.equal(parseSemverTag("v0.1.4"), "0.1.4");
	assert.equal(parseSemverTag("v12.34.56"), "12.34.56");

	for (const bad of [
		"0.1.4",
		"v0.1",
		"v0.1.4-rc.1",
		"v0.1.4+build",
		"v0.1.4;echo pwn",
		"",
	]) {
		assert.throws(() => parseSemverTag(bad), /Invalid release tag/);
	}
});

test("verifyVersionParity succeeds when package.json, extension/manifest.json, dist/manifest.json, and tag match", async () => {
	const dir = await createTempRepo({
		pkgVersion: "0.2.0",
		manifestVersion: "0.2.0",
		distVersion: "0.2.0",
	});
	try {
		const result = await verifyVersionParity({
			rootDir: dir,
			tag: "v0.2.0",
			requireTag: true,
			checkDist: true,
		});
		assert.equal(result.version, "0.2.0");
		assert.equal(result.tag, "v0.2.0");
	} finally {
		await fs.rm(dir, { recursive: true, force: true });
	}
});

test("verifyVersionParity reports the specific mismatched file against the release tag", async () => {
	const dir = await createTempRepo({
		pkgVersion: "0.1.5",
		manifestVersion: "0.1.4",
		distVersion: "0.1.5",
	});
	try {
		await assert.rejects(
			() =>
				verifyVersionParity({
					rootDir: dir,
					tag: "v0.1.5",
					requireTag: true,
					checkDist: true,
				}),
			/extension\/manifest\.json has "0\.1\.4", but release tag "v0\.1\.5" expects "0\.1\.5"/,
		);
	} finally {
		await fs.rm(dir, { recursive: true, force: true });
	}
});

test("verifyVersionParity rejects non-semver versions and missing required tag", async () => {
	const dir = await createTempRepo({
		pkgVersion: "0.1.4-beta",
		manifestVersion: "0.1.4",
	});
	try {
		await assert.rejects(
			() => verifyVersionParity({ rootDir: dir }),
			/Invalid version in package\.json/,
		);
	} finally {
		await fs.rm(dir, { recursive: true, force: true });
	}

	const validDir = await createTempRepo();
	try {
		await assert.rejects(
			() => verifyVersionParity({ rootDir: validDir, requireTag: true }),
			/Release tag is required/,
		);
	} finally {
		await fs.rm(validDir, { recursive: true, force: true });
	}
});

test("packageRelease creates deterministic extension/source ZIPs and valid SHA256SUMS.txt excluding untracked files", async () => {
	const dir = await createTempRepo({
		pkgVersion: "0.3.1",
		manifestVersion: "0.3.1",
		distVersion: "0.3.1",
	});
	const out1 = path.join(dir, "out-1");
	const out2 = path.join(dir, "out-2");
	try {
		const res1 = await packageRelease({
			rootDir: dir,
			outDir: out1,
			tag: "v0.3.1",
			requireTag: true,
		});
		const res2 = await packageRelease({
			rootDir: dir,
			outDir: out2,
			tag: "v0.3.1",
			requireTag: true,
		});

		// Byte-for-byte determinism across repeated runs.
		assert.deepEqual(res1.checksums, res2.checksums);
		const extBuf1 = await fs.readFile(res1.extensionZipPath);
		const extBuf2 = await fs.readFile(res2.extensionZipPath);
		const srcBuf1 = await fs.readFile(res1.sourceZipPath);
		const srcBuf2 = await fs.readFile(res2.sourceZipPath);
		assert.equal(Buffer.compare(extBuf1, extBuf2), 0);
		assert.equal(Buffer.compare(srcBuf1, srcBuf2), 0);

		// SHA256SUMS.txt matches actual ZIP digests.
		const sumsText = await fs.readFile(res1.checksumsPath, "utf8");
		assert.equal(
			sumsText,
			[
				`${sha256Hex(srcBuf1)}  GPT-WebExporter-v0.3.1-source.zip`,
				`${sha256Hex(extBuf1)}  GPT-WebExporter-v0.3.1.zip`,
				"",
			].join("\n"),
		);

		// Verify ZIP integrity and contents using unzip.
		execFileSync("unzip", ["-t", res1.extensionZipPath], { stdio: "pipe" });
		execFileSync("unzip", ["-t", res1.sourceZipPath], { stdio: "pipe" });

		const extListing = execFileSync("unzip", ["-Z1", res1.extensionZipPath], {
			encoding: "utf8",
		})
			.trim()
			.split("\n");
		assert.deepEqual(extListing, [
			"background.js",
			"docs/images/demo.png",
			"manifest.json",
		]);

		const srcListing = execFileSync("unzip", ["-Z1", res1.sourceZipPath], {
			encoding: "utf8",
		})
			.trim()
			.split("\n");
		assert.deepEqual(srcListing, [
			"extension/manifest.json",
			"package.json",
			"src/index.js",
		]);
		assert.equal(
			srcListing.some((name) => name.includes("fixtures")),
			false,
		);
	} finally {
		await fs.rm(dir, { recursive: true, force: true });
	}
});

test("release workflow enforces least-privilege permissions, tag validation, checksums, and attestations", async () => {
	const workflow = await fs.readFile(
		path.join(REPO_ROOT, ".github", "workflows", "release.yml"),
		"utf8",
	);

	// Workflow-level permissions are contents: read only.
	assert.match(workflow, /^permissions:\n {2}contents: read\n/m);
	// Write permissions are scoped only to publish-release.
	assert.match(
		workflow,
		/publish-release:[\s\S]*?permissions:\n {6}contents: write\n {6}id-token: write\n {6}attestations: write/,
	);
	// Never interpolate github.ref_name directly inside shell run: blocks.
	const runBlocks = [
		...workflow.matchAll(/^\s*run:\s*(?:\|\n((?:[ \t]+.*\n)*)|(.*))/gm),
	];
	for (const match of runBlocks) {
		const body = match[1] ?? match[2] ?? "";
		assert.equal(
			body.includes("${{ github.ref_name }}"),
			false,
			"github.ref_name must not be interpolated directly in run: commands",
		);
	}
	// Strict tag regex and build provenance attestation present.
	assert.match(workflow, /\^v\[0-9\]\+\\\.\[0-9\]\+\\\.\[0-9\]\+\$/);
	assert.match(workflow, /uses:\s*actions\/attest-build-provenance@v2/);
	assert.match(workflow, /SHA256SUMS\.txt/);
});
