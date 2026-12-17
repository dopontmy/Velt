const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const GITHUB_API = 'https://api.github.com';
const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/;
const MAX_CHECKSUM_BYTES = 64 * 1024;
const FETCH_TIMEOUT_MS = 15000;

const ALLOWED_GITHUB_API_HOSTS = new Set(['api.github.com', 'github.com']);
const ALLOWED_GITHUB_DOWNLOAD_HOSTS = new Set([
  'github.com',
  'api.github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com'
]);

function isAllowedGithubUrl(urlStr, allowedHosts = ALLOWED_GITHUB_DOWNLOAD_HOSTS) {
  if (typeof urlStr !== 'string' || !urlStr.trim()) return false;
  try {
    const u = new URL(urlStr.trim());
    return u.protocol === 'https:' && allowedHosts.has(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex').toLowerCase()));
  });
}

function parseHashEntry(text) {
  if (typeof text !== 'string') return null;
  const firstLine = text.replace(/^\uFEFF/, '').trim().split(/\r?\n/)[0] || '';
  const match = firstLine.trim().match(/^([a-fA-F0-9]{64})(?:\s+\*?(.+))?$/);
  if (!match) return null;
  const hash = match[1].toLowerCase();
  if (!SHA256_HEX_REGEX.test(hash)) return null;
  const fileName = match[2] ? match[2].trim() : null;
  return { hash, fileName };
}

function parseHash(text, expectedFileName = null) {
  const entry = parseHashEntry(text);
  if (!entry) return null;
  if (expectedFileName) {
    // V17: Fail-closed — when expectedFileName is specified, the checksum file MUST include the matching filename!
    if (!entry.fileName) return null;
    const actualBase = path.basename(entry.fileName).toLowerCase();
    const expectedBase = path.basename(String(expectedFileName)).toLowerCase();
    if (actualBase !== expectedBase) return null;
  }
  return entry.hash;
}

async function readTextBounded(res, maxBytes = MAX_CHECKSUM_BYTES) {
  const contentLen = Number(res.headers.get('content-length') || 0);
  if (contentLen > maxBytes) {
    throw new Error(`SHA256 verification failed: checksum file exceeds size limit (${maxBytes} bytes).`);
  }
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      try { reader.cancel(); } catch {}
      throw new Error(`SHA256 verification failed: checksum file exceeds size limit (${maxBytes} bytes).`);
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function verifyInstaller(setupPath, info, config, headers = {}) {
  if (!config || !config.owner || !config.repo) {
    throw new Error('SHA256 verification failed: missing repository configuration.');
  }

  const tag = (info && info.tagName) || (info && info.latestVersion ? `v${info.latestVersion}` : '');
  if (!tag) {
    throw new Error('SHA256 verification failed: missing release tag.');
  }

  const assetName = String((info && info.assetName) || '').trim();
  if (!assetName) {
    throw new Error('SHA256 verification failed: missing expected asset name.');
  }
  const expectedChecksumAssetName = `${assetName.toLowerCase()}.sha256`;

  const releaseUrl = `${GITHUB_API}/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/releases/tags/${encodeURIComponent(tag)}`;
  const relRes = await fetch(releaseUrl, { headers, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!relRes.ok) {
    throw new Error(`SHA256 verification failed: could not fetch release ${tag} (HTTP ${relRes.status}).`);
  }

  const release = await relRes.json();
  const assets = Array.isArray(release.assets) ? release.assets : [];
  // Fail-closed: NEVER fall back to another asset's checksum
  const shaAsset = assets.find((a) => String(a.name || '').toLowerCase() === expectedChecksumAssetName);
  if (!shaAsset || !shaAsset.url) {
    throw new Error(`SHA256 verification failed: ${expectedChecksumAssetName} asset is missing from this release.`);
  }

  if (!isAllowedGithubUrl(shaAsset.url, ALLOWED_GITHUB_API_HOSTS)) {
    throw new Error(`SHA256 verification failed: untrusted checksum asset URL host (${shaAsset.url}).`);
  }

  const assetHeaders = { ...headers, Accept: 'application/octet-stream' };
  const apiRes = await fetch(shaAsset.url, {
    headers: assetHeaders,
    redirect: 'manual',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
  });

  let downloadRes = apiRes;
  if ([301, 302, 303, 307, 308].includes(apiRes.status)) {
    const redirectUrl = apiRes.headers.get('location');
    if (!redirectUrl) {
      throw new Error('SHA256 verification failed: missing redirect location for checksum asset.');
    }
    const resolvedRedirect = new URL(redirectUrl, shaAsset.url).toString();
    if (!isAllowedGithubUrl(resolvedRedirect, ALLOWED_GITHUB_DOWNLOAD_HOSTS)) {
      throw new Error(`SHA256 verification failed: blocked redirect to untrusted host (${resolvedRedirect}).`);
    }
    downloadRes = await fetch(resolvedRedirect, {
      redirect: 'error',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
    });
  }

  if (!downloadRes.ok) {
    throw new Error(`SHA256 verification failed: could not download checksum asset (HTTP ${downloadRes.status}).`);
  }

  const rawText = await readTextBounded(downloadRes, MAX_CHECKSUM_BYTES);
  const expected = parseHash(rawText, assetName);
  if (!expected) {
    throw new Error(`SHA256 verification failed: invalid checksum format or filename mismatch for ${assetName}.`);
  }

  const actual = await sha256File(setupPath);
  if (actual !== expected) {
    throw new Error(`SHA256 mismatch! Expected ${expected.slice(0, 12)}..., got ${actual.slice(0, 12)}...`);
  }

  return { ok: true, expected, actual };
}

module.exports = {
  ALLOWED_GITHUB_API_HOSTS,
  ALLOWED_GITHUB_DOWNLOAD_HOSTS,
  isAllowedGithubUrl,
  verifyInstaller,
  sha256File,
  parseHashEntry,
  parseHash
};
