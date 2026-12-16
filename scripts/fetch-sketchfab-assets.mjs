#!/usr/bin/env node
/**
 * Open-MilSim Official CC0 & CC-BY 3D Asset Fetcher (Apache-2.0)
 *
 * Downloads the 37 CC0 Public Domain and CC Attribution (CC-BY) 3D models
 * cataloged in src/data/DT_AssetRegistry.json using Sketchfab's documented
 * Data API v3 (`Authorization: Token <SKETCHFAB_API_TOKEN>`).
 *
 * Usage:
 *   SKETCHFAB_API_TOKEN="<your-token>" pnpm run assets:fetch
 *   SKETCHFAB_API_TOKEN="<your-token>" pnpm run assets:fetch -- --only wpn_ar_c4a,wpn_ar_k76m
 *
 * Get your personal API token cleanly from:
 *   https://sketchfab.com/settings/password
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const REGISTRY_PATH = path.join(ROOT, 'src', 'data', 'DT_AssetRegistry.json');
const MODELS_DIR = path.join(ROOT, 'public', 'models');
const MANIFEST_PATH = path.join(MODELS_DIR, 'manifest.json');

const ALLOWED_LICENSES = new Set(['CC Attribution', 'CC0 Public Domain', 'CC-BY', 'CC0']);

function parseOnlyFilter() {
  const idx = process.argv.indexOf('--only');
  if (idx === -1 || !process.argv[idx + 1]) return null;
  return new Set(
    process.argv[idx + 1]
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );
}

function isValidGlb(buf) {
  return buf.length >= 20 && buf.readUInt32LE(0) === 0x46546c67; // ASCII "glTF"
}

function listInstalledModels() {
  if (!fs.existsSync(MODELS_DIR)) return [];
  return fs
    .readdirSync(MODELS_DIR)
    .filter((f) => f.endsWith('.glb'))
    .sort();
}

function writeManifest() {
  const installed = listInstalledModels();
  fs.writeFileSync(MANIFEST_PATH, JSON.stringify({ installed }, null, 2) + '\n', 'utf8');
  return installed;
}

async function fetchModel(entry, token) {
  if (!ALLOWED_LICENSES.has(entry.license)) {
    console.log(`  [SKIP] ${entry.assetId}: license "${entry.license}" is not CC0 / CC-BY.`);
    return false;
  }

  const outPath = path.join(MODELS_DIR, `${entry.assetId}.glb`);
  if (fs.existsSync(outPath) && fs.statSync(outPath).size > 1024) {
    console.log(`  [OK]   ${entry.assetId}.glb already installed.`);
    return true;
  }

  const dlResp = await fetch(`https://api.sketchfab.com/v3/models/${entry.uid}/download`, {
    headers: {
      Authorization: `Token ${token}`,
      Accept: 'application/json',
    },
  });

  if (!dlResp.ok) {
    const body = await dlResp.text().catch(() => '');
    console.error(`  [FAIL] ${entry.assetId} (${entry.uid}): HTTP ${dlResp.status} ${body.slice(0, 140)}`);
    return false;
  }

  const dlJson = await dlResp.json();
  const glbUrl = dlJson?.glb?.url;
  const gltfUrl = dlJson?.gltf?.url;

  if (glbUrl) {
    const binResp = await fetch(glbUrl);
    if (!binResp.ok) {
      console.error(`  [FAIL] ${entry.assetId}: GLB download HTTP ${binResp.status}`);
      return false;
    }
    const buf = Buffer.from(await binResp.arrayBuffer());
    if (!isValidGlb(buf)) {
      console.error(`  [FAIL] ${entry.assetId}: downloaded binary failed glTF magic header check.`);
      return false;
    }
    fs.writeFileSync(outPath, buf);
    console.log(
      `  [SAVED] ${entry.assetId}.glb (${(buf.length / 1024 / 1024).toFixed(2)} MB) — "${entry.name}" by ${entry.author} (${entry.license})`,
    );
    return true;
  }

  if (gltfUrl) {
    // Fallback: download glTF zip and extract any embedded .glb if present
    const tmpZip = path.join(MODELS_DIR, `.tmp_${entry.assetId}.zip`);
    const tmpDir = path.join(MODELS_DIR, `.tmp_${entry.assetId}`);
    try {
      const zipResp = await fetch(gltfUrl);
      if (!zipResp.ok) return false;
      fs.writeFileSync(tmpZip, Buffer.from(await zipResp.arrayBuffer()));
      fs.mkdirSync(tmpDir, { recursive: true });
      execFileSync('unzip', ['-qo', tmpZip, '-d', tmpDir]);
      const foundGlb = fs.readdirSync(tmpDir).find((f) => f.toLowerCase().endsWith('.glb'));
      if (foundGlb) {
        fs.copyFileSync(path.join(tmpDir, foundGlb), outPath);
        console.log(`  [SAVED] ${entry.assetId}.glb (extracted from archive)`);
        return true;
      }
      console.log(`  [WARN] ${entry.assetId}: Sketchfab returned unpacked glTF archive without .glb; skipping.`);
      return false;
    } finally {
      fs.rmSync(tmpZip, { force: true });
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  console.error(`  [FAIL] ${entry.assetId}: no glb/gltf download URL returned by Sketchfab.`);
  return false;
}

async function main() {
  fs.mkdirSync(MODELS_DIR, { recursive: true });
  const registry = JSON.parse(fs.readFileSync(REGISTRY_PATH, 'utf8'));
  const entries = Object.values(registry.entries ?? {});
  const filter = parseOnlyFilter();
  const targets = filter ? entries.filter((e) => filter.has(e.assetId)) : entries;

  const token = process.env.SKETCHFAB_API_TOKEN?.trim();
  if (!token) {
    const installed = writeManifest();
    console.log('Open-MilSim Sketchfab CC0 / CC-BY Asset Fetcher');
    console.log('===============================================');
    console.log(`Registry entries: ${entries.length} (CC0 & CC-BY only)`);
    console.log(`Currently installed in public/models/: ${installed.length}`);
    console.log('');
    console.log('To download photorealistic CC0/CC-BY GLBs legally via Sketchfab Data API v3:');
    console.log('  1. Copy your personal API token from https://sketchfab.com/settings/password');
    console.log('  2. Run: SKETCHFAB_API_TOKEN="<token>" pnpm run assets:fetch');
    console.log('');
    console.log('Or drop manually downloaded .glb files into public/models/<assetId>.glb and re-run');
    console.log('`pnpm run assets:fetch` to refresh public/models/manifest.json automatically.');
    process.exit(0);
  }

  console.log(`Fetching ${targets.length} CC0/CC-BY models from Sketchfab v3 API...`);
  let okCount = 0;
  for (const entry of targets) {
    const ok = await fetchModel(entry, token);
    if (ok) okCount += 1;
    // Polite rate-limit spacing
    await new Promise((r) => setTimeout(r, 450));
  }

  const installed = writeManifest();
  console.log(`\nDone: ${okCount}/${targets.length} fetched. Total installed in manifest.json: ${installed.length}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
