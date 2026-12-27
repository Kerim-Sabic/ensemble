#!/bin/sh
# scripts/find10/win.sh <work folder> <pictures>: builds, then scripts/visual/find10.mjs in a fresh folder of its own.
set -e
[ -n "$NOBUILD" ] || npx electron-vite build --outDir "$(pwd -W 2>/dev/null || pwd)/.shots/Duo/out" >out/test/find10-build.log 2>&1 || { tail -20 out/test/find10-build.log; exit 1; }
node scripts/visual/find10.mjs "$1/run-$(date +%s)" "$2"
