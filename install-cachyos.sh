#!/usr/bin/env bash
set -euo pipefail

# V28: Always execute from the repository directory regardless of caller CWD
cd "$(dirname "$(readlink -f "$0")")"

echo "=== Velt CachyOS / Arch Linux Local Installer ==="

# 1. Architecture & distribution check
ARCH="$(uname -m)"
if [ "$ARCH" != "x86_64" ]; then
  echo "[Error] Unsupported architecture: $ARCH (x86_64 required)." >&2
  exit 1
fi
if ! command -v pacman >/dev/null 2>&1; then
  echo "[Error] This installer requires Arch Linux / CachyOS (pacman not found)." >&2
  exit 1
fi

# 2. Check Node.js (>= 20) & npm without performing an unsafe Arch partial upgrade
NEED_NODE=0
if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  NEED_NODE=1
else
  NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]" 2>/dev/null || echo 0)"
  if [ "${NODE_MAJOR:-0}" -lt 20 ]; then
    echo "[Warning] Node.js v20+ is required (found v$(node -v))."
    NEED_NODE=1
  fi
fi

if [ "$NEED_NODE" -eq 1 ]; then
  echo "[Notice] Installing nodejs & npm requires a full system sync (pacman -Syu) on Arch/CachyOS to avoid partial upgrades."
  read -r -p "Run 'sudo pacman -Syu --needed nodejs npm' now? [y/N] " ans
  if [[ ! "$ans" =~ ^[Yy]$ ]]; then
    echo "Aborted by user."
    exit 1
  fi
  sudo pacman -Syu --needed nodejs npm
fi

# 3. Reproducible dependency install & tests
echo "Installing npm dependencies (npm ci)..."
npm ci

echo "Running unit tests..."
npm test

# 4. Generate update-config.json if not already present
if [ ! -f "update-config.json" ]; then
  printf '{"owner":"dopontmy","repo":"velt"}\n' > update-config.json
  echo "Generated default update-config.json (dopontmy/velt)."
fi

# 5. Build packages + local SHA256 checksums (V27)
echo "Building Velt-CachyOS.pacman & Velt-Linux.AppImage..."
npm run build:cachyos
node tools/generate-checksums.js dist

# 6. Install with explicit confirmation (no silent --noconfirm)
if [ -f "dist/Velt-CachyOS.pacman" ]; then
  echo ""
  echo "Built package: dist/Velt-CachyOS.pacman"
  if [ -f "dist/Velt-CachyOS.pacman.sha256" ]; then
    cat dist/Velt-CachyOS.pacman.sha256
  fi
  read -r -p "Install dist/Velt-CachyOS.pacman via 'sudo pacman -U'? [y/N] " inst_ans
  if [[ "$inst_ans" =~ ^[Yy]$ ]]; then
    sudo pacman -U dist/Velt-CachyOS.pacman
    echo "Done! Launch Velt from your Application Menu or by running 'velt'."
  else
    echo "Skipped pacman installation. Package remains in dist/Velt-CachyOS.pacman."
  fi
elif [ -f "dist/Velt-Linux.AppImage" ]; then
  chmod +x dist/Velt-Linux.AppImage
  echo "Built dist/Velt-Linux.AppImage! Run it with: ./dist/Velt-Linux.AppImage"
else
  echo "[Error] Build finished, but neither dist/Velt-CachyOS.pacman nor dist/Velt-Linux.AppImage was found!" >&2
  exit 1
fi
