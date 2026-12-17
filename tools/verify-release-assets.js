#!/usr/bin/env node
/**
 * V10: Fail-closed pre-publish verification ensuring all 6 expected release assets exist and are non-empty,
 * and that every .sha256 file has a valid hash matching its canonical filename.
 */
const fs = require('fs');
const path = require('path');
const { parseHash } = require('../updater-verify');

const REQUIRED_RELEASE_ASSETS = [
  'Velt-Setup.exe',
  'Velt-Setup.exe.sha256',
  'Velt-Linux.AppImage',
  'Velt-Linux.AppImage.sha256',
  'Velt-CachyOS.pacman',
  'Velt-CachyOS.pacman.sha256'
];

function verifyReleaseAssetsDir(dirPath, fsMod = fs) {
  const errors = [];
  for (const name of REQUIRED_RELEASE_ASSETS) {
    const full = path.join(dirPath, name);
    if (!fsMod.existsSync(full)) {
      errors.push(`Missing required release asset: ${name}`);
      continue;
    }
    const stat = fsMod.statSync(full);
    if (!stat.isFile() || stat.size <= 0) {
      errors.push(`Release asset is empty or not a file: ${name}`);
      continue;
    }
    if (name.endsWith('.sha256')) {
      const targetName = name.slice(0, -'.sha256'.length);
      const raw = fsMod.readFileSync(full, 'utf8');
      if (!parseHash(raw, targetName)) {
        errors.push(`Invalid checksum or filename mismatch inside: ${name}`);
      }
    }
  }
  return { ok: errors.length === 0, errors };
}

if (require.main === module) {
  const targetDir = process.argv[2] || path.join(process.cwd(), 'release-files');
  const res = verifyReleaseAssetsDir(targetDir);
  if (!res.ok) {
    console.error('[Release Check] FAILED:');
    for (const e of res.errors) console.error('  -', e);
    process.exit(1);
  }
  console.log(`[Release Check] OK: All ${REQUIRED_RELEASE_ASSETS.length} release assets verified in ${targetDir}`);
}

module.exports = { REQUIRED_RELEASE_ASSETS, verifyReleaseAssetsDir };
