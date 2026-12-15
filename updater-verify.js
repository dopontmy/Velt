const fs = require('fs');
const crypto = require('crypto');

const GITHUB_API = 'https://api.github.com';
const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/;

/**
 * Computes the lowercase hex SHA256 digest of a file using streaming.
 * @param {string} filePath
 * @returns {Promise<string>}
 */
function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex').toLowerCase()));
  });
}

/**
 * Parses a "<hash>  filename" or bare "<hash>" SHA256 file.
 * Returns lowercase 64-char hex string or null if invalid.
 * @param {string} text
 * @returns {string|null}
 */
function parseHash(text) {
  if (typeof text !== 'string') return null;
  const firstLine = text.replace(/^\uFEFF/, '').trim().split(/\r?\n/)[0] || '';
  const match = firstLine.trim().match(/^([a-fA-F0-9]{64})(?:\s+\*?(.+))?$/);
  if (!match) return null;
  const hex = match[1].toLowerCase();
  return SHA256_HEX_REGEX.test(hex) ? hex : null;
}

/**
 * Verifies the downloaded installer against the release's `<assetName>.sha256` asset.
 * Fail-closed: throws on missing asset, invalid format, network error, or hash mismatch.
 * @param {string} setupPath
 * @param {{ tagName?: string, latestVersion?: string, assetName?: string }} info
 * @param {{ owner: string, repo: string }} config
 * @param {Record<string, string>} headers
 * @returns {Promise<{ ok: true, expected: string, actual: string }>}
 */
async function verifyInstaller(setupPath, info, config, headers = {}) {
  if (!config || !config.owner || !config.repo) {
    throw new Error('SHA256 verification failed: missing repository configuration.');
  }

  const tag = (info && info.tagName) || (info && info.latestVersion ? `v${info.latestVersion}` : '');
  if (!tag) {
    throw new Error('SHA256 verification failed: missing release tag.');
  }

  const expectedAssetName = ((info && info.assetName) || 'Velt-Setup.exe').toLowerCase() + '.sha256';

  const releaseUrl = `${GITHUB_API}/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/releases/tags/${encodeURIComponent(tag)}`;
  const relRes = await fetch(releaseUrl, { headers });
  if (!relRes.ok) {
    throw new Error(`SHA256 verification failed: could not fetch release ${tag} (HTTP ${relRes.status}).`);
  }

  const release = await relRes.json();
  const assets = Array.isArray(release.assets) ? release.assets : [];
  const shaAsset =
    assets.find((a) => String(a.name || '').toLowerCase() === expectedAssetName) ||
    assets.find((a) => String(a.name || '').toLowerCase() === 'velt-setup.exe.sha256');
  if (!shaAsset || !shaAsset.url) {
    throw new Error(`SHA256 verification failed: ${expectedAssetName} asset is missing from this release.`);
  }

  const assetHeaders = { ...headers, Accept: 'application/octet-stream' };
  const apiRes = await fetch(shaAsset.url, { headers: assetHeaders, redirect: 'manual' });
  let downloadRes = apiRes;
  if ([301, 302, 303, 307, 308].includes(apiRes.status)) {
    const redirectUrl = apiRes.headers.get('location');
    if (!redirectUrl) {
      throw new Error('SHA256 verification failed: missing redirect location for checksum asset.');
    }
    downloadRes = await fetch(redirectUrl);
  }

  if (!downloadRes.ok) {
    throw new Error(`SHA256 verification failed: could not download checksum asset (HTTP ${downloadRes.status}).`);
  }

  const rawText = await downloadRes.text();
  const expected = parseHash(rawText);
  if (!expected) {
    throw new Error('SHA256 verification failed: invalid checksum file format.');
  }

  const actual = await sha256File(setupPath);
  if (actual !== expected) {
    throw new Error(`SHA256 mismatch! Expected ${expected.slice(0, 12)}..., got ${actual.slice(0, 12)}...`);
  }

  return { ok: true, expected, actual };
}

module.exports = {
  verifyInstaller,
  sha256File,
  parseHash
};
