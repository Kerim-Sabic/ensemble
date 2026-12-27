#!/bin/sh
# The proof of "On my phone" (run.ts). Listens at this computer's own network address for the seconds it runs.
set -e
cd "$(dirname "$0")/../.."
R=$(pwd -W 2>/dev/null || pwd)
mkdir -p "$1" "$2"
node node_modules/rolldown/bin/cli.mjs scripts/atphone/run.ts --platform node --format esm --dir out/test/atphone --entry-file-names run.mjs --external electron --tsconfig tsconfig.node.json >/dev/null
node --disable-warning=ExperimentalWarning out/test/atphone/run.mjs "$R" "$1" "$2"
