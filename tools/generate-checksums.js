#!/usr/bin/env node
/**
 * V27: Generates lowercase `<filename>.sha256` checksum files in `dist/` for local & CI builds.
 */
const fs = require('fs');
const path = require('path');
const { sha256File } = require('../updater-verify');

const CANONICAL_ASSETS = ['Velt-Setup.exe', 'Velt-Linux.AppImage', 'Velt-CachyOS.pacman'];

async function generateChecksumsInDir(distDir) {
  const generated = [];
  if (!fs.existsSync(distDir)) return generated;
  for (const name of CANONICAL_ASSETS) {
    const filePath = path.join(distDir, name);
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) continue;
    const digest = await sha256File(filePath);
    const outPath = `${filePath}.sha256`;
    fs.writeFileSync(outPath, `${digest}  ${name}\n`, 'ascii');
    generated.push({ name, sha256: digest, outPath });
  }
  return generated;
}

if (require.main === module) {
  const dir = process.argv[2] || path.join(__dirname, '..', 'dist');
  generateChecksumsInDir(dir)
    .then((items) => {
      if (!items.length) {
        console.error(`[Checksums] No canonical release artifacts found in ${dir}`);
        process.exit(1);
      }
      for (const it of items) {
        console.log(`[Checksums] ${it.sha256}  ${it.name} -> ${it.outPath}`);
      }
    })
    .catch((err) => {
      console.error('[Checksums] Error:', err.message);
      process.exit(1);
    });
}

module.exports = { CANONICAL_ASSETS, generateChecksumsInDir };
