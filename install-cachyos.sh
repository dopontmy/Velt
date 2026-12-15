#!/usr/bin/env bash
set -e

echo "=== Velt CachyOS / Arch Linux Local Installer ==="

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  echo "Installing nodejs & npm..."
  sudo pacman -S --needed --noconfirm nodejs npm
fi

echo "Installing npm dependencies..."
npm install

echo "Building Velt-CachyOS.pacman & Velt-Linux.AppImage..."
npm run build:cachyos

if [ -f "dist/Velt-CachyOS.pacman" ]; then
  echo "Installing dist/Velt-CachyOS.pacman via pacman..."
  sudo pacman -U --noconfirm dist/Velt-CachyOS.pacman
  echo "Done! You can now launch Velt from your Application Menu or by running 'velt'."
else
  echo "Built dist/Velt-Linux.AppImage! Run it with: chmod +x dist/Velt-Linux.AppImage && ./dist/Velt-Linux.AppImage"
fi
