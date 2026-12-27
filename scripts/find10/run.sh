#!/bin/sh
# scripts/find10/run.sh build|final [folder]
node_modules/.bin/rolldown scripts/find10/run.ts --platform node --format esm --file out/test/find10.mjs >/dev/null 2>out/test/find10.log || { cat out/test/find10.log; exit 1; }
node --disable-warning=ExperimentalWarning out/test/find10.mjs "$@"
