#!/bin/sh
# scripts/find10/run.sh build|final|joined|once|old|try|memory [folder]
if [ "$1" = memory ]; then
  # Beside the thread's file of the last build (scripts/find10/win.sh).
  node_modules/.bin/rolldown scripts/find10/memory.ts --platform node --format esm --no-codeSplitting --file .shots/Duo/out/main/find10-memory.mjs >/dev/null 2>out/test/find10.log || { cat out/test/find10.log; exit 1; }
  exec node --expose-gc --disable-warning=ExperimentalWarning .shots/Duo/out/main/find10-memory.mjs "$2"
fi
node_modules/.bin/rolldown scripts/find10/run.ts --platform node --format esm --no-codeSplitting --file out/test/find10.mjs >/dev/null 2>out/test/find10.log || { cat out/test/find10.log; exit 1; }
node --disable-warning=ExperimentalWarning out/test/find10.mjs "$@"
