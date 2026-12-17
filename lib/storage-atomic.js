const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/**
 * V24: Atomic JSON write using temp file + fsync + backup (.bak) + rename.
 * Supports restricted file permissions (e.g. mode: 0o600 for auth-session.json — V15).
 */
function saveJsonAtomic(filePath, data, options = {}, fsMod = fs) {
  const { mode = null, keepBackup = true } = options;
  const dir = path.dirname(filePath);
  fsMod.mkdirSync(dir, { recursive: true });

  const serialized = JSON.stringify(data, null, 2) + '\n';
  const rand = crypto.randomBytes(6).toString('hex');
  const tmpPath = `${filePath}.tmp.${process.pid}.${rand}`;
  const bakPath = `${filePath}.bak`;

  let fd = null;
  try {
    const openMode = typeof mode === 'number' ? mode : 0o644;
    fd = fsMod.openSync(tmpPath, 'w', openMode);
    fsMod.writeFileSync(fd, serialized, 'utf8');
    if (typeof fsMod.fsyncSync === 'function') {
      try { fsMod.fsyncSync(fd); } catch {}
    }
    fsMod.closeSync(fd);
    fd = null;

    if (typeof mode === 'number' && typeof fsMod.chmodSync === 'function') {
      try { fsMod.chmodSync(tmpPath, mode); } catch {}
    }

    // Preserve previous valid file as .bak before replacing
    if (keepBackup && fsMod.existsSync(filePath)) {
      try {
        fsMod.copyFileSync(filePath, bakPath);
        if (typeof mode === 'number' && typeof fsMod.chmodSync === 'function') {
          try { fsMod.chmodSync(bakPath, mode); } catch {}
        }
      } catch {}
    }

    fsMod.renameSync(tmpPath, filePath);
    if (typeof mode === 'number' && typeof fsMod.chmodSync === 'function') {
      try { fsMod.chmodSync(filePath, mode); } catch {}
    }
    return { ok: true };
  } catch (err) {
    if (fd !== null) {
      try { fsMod.closeSync(fd); } catch {}
    }
    try { if (fsMod.existsSync(tmpPath)) fsMod.unlinkSync(tmpPath); } catch {}
    throw err;
  }
}

/**
 * V24: Safe JSON read with schema validation, corrupt-file quarantine, and .bak recovery.
 */
function loadJsonSafe(filePath, fallback, options = {}, fsMod = fs) {
  const { validate = null, onCorrupt = null, tightenMode = null } = options;
  const bakPath = `${filePath}.bak`;

  const tryRead = (target) => {
    if (!fsMod.existsSync(target)) return { exists: false };
    const raw = fsMod.readFileSync(target, 'utf8').replace(/^\uFEFF/, '');
    const parsed = JSON.parse(raw);
    if (typeof validate === 'function' && !validate(parsed)) {
      throw new Error('Schema validation failed');
    }
    return { exists: true, ok: true, data: parsed };
  };

  if (typeof tightenMode === 'number' && fsMod.existsSync(filePath) && typeof fsMod.chmodSync === 'function') {
    try { fsMod.chmodSync(filePath, tightenMode); } catch {}
  }

  try {
    const primary = tryRead(filePath);
    if (!primary.exists) return { ok: true, data: fallback, recovered: false, quarantinedPath: null };
    return { ok: true, data: primary.data, recovered: false, quarantinedPath: null };
  } catch (err) {
    // Quarantine corrupt primary file instead of silently overwriting it
    let quarantinedPath = null;
    if (fsMod.existsSync(filePath)) {
      const ts = new Date().toISOString().replace(/[:.]/g, '-');
      quarantinedPath = `${filePath}.corrupt.${ts}`;
      try { fsMod.renameSync(filePath, quarantinedPath); } catch { quarantinedPath = null; }
    }

    // Attempt recovery from .bak
    try {
      const bak = tryRead(bakPath);
      if (bak.exists && bak.ok) {
        if (typeof onCorrupt === 'function') {
          try { onCorrupt({ filePath, quarantinedPath, recoveredFromBackup: true, error: err.message }); } catch {}
        }
        return { ok: true, data: bak.data, recovered: true, quarantinedPath };
      }
    } catch {}

    if (typeof onCorrupt === 'function') {
      try { onCorrupt({ filePath, quarantinedPath, recoveredFromBackup: false, error: err.message }); } catch {}
    }
    return { ok: false, data: fallback, recovered: false, quarantinedPath, error: err.message };
  }
}

module.exports = {
  saveJsonAtomic,
  loadJsonSafe
};
