'use strict';
// SHA256 ellenorzes a letoltott frissito telepitohoz.
// A release-ben a Velt-Setup.exe.sha256 asset tartalmazza az elvart hash-t.
const fs = require('fs');
const crypto = require('crypto');

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    const s = fs.createReadStream(filePath);
    s.on('error', reject);
    s.on('data', (d) => h.update(d));
    s.on('end', () => resolve(h.digest('hex')));
  });
}

function parseHash(text) {
  const m = String(text || '').trim().match(/^([a-fA-F0-9]{64})\b/);
  return m ? m[1].toLowerCase() : null;
}

async function fetchExpectedHash({ owner, repo, tagName, headers }) {
  const base = `https://api.github.com/repos/${owner}/${repo}/releases/tags/${encodeURIComponent(tagName)}`;
  const rel = await fetch(base, { headers });
  if (!rel.ok) throw new Error(`Release lekerdezes sikertelen (HTTP ${rel.status}).`);
  const data = await rel.json();
  const asset = (data.assets || []).find((a) => String(a.name || '').toLowerCase() === 'velt-setup.exe.sha256');
  if (!asset) throw new Error('A release nem tartalmaz SHA256 ellenorzo fajlt - a frissites megszakitva.');
  const res = await fetch(asset.url, { headers: { ...headers, Accept: 'application/octet-stream' }, redirect: 'follow' });
  if (!res.ok) throw new Error(`SHA256 fajl letoltese sikertelen (HTTP ${res.status}).`);
  const hash = parseHash(await res.text());
  if (!hash) throw new Error('Ervenytelen SHA256 fajl formatum.');
  return hash;
}

// Hibat dob, ha nem egyezik. Hivd meg a telepito inditasa ELOTT.
async function verifyInstaller(setupPath, info, config, headers) {
  const expected = await fetchExpectedHash({
    owner: config.owner, repo: config.repo, tagName: info.tagName, headers
  });
  const actual = await sha256File(setupPath);
  if (actual !== expected) {
    try { fs.unlinkSync(setupPath); } catch (_) {}
    throw new Error('A letoltott telepito SHA256 hash-e nem egyezik - a frissites megszakitva.');
  }
  return true;
}

module.exports = { verifyInstaller, sha256File, parseHash };
