#!/bin/sh
# scripts/find10/speed.sh <times> <work folder>: the letters of the building searches in the window, so many runs, each with the load of the computer.
[ -n "$NOBUILD" ] || npx electron-vite build --outDir "$(pwd -W 2>/dev/null || pwd)/.shots/Duo/out" >out/test/find10-build.log 2>&1 || { tail -20 out/test/find10-build.log; exit 1; }
for i in $(seq "$1"); do
  powershell -NoProfile -Command "\$l = (Get-Counter '\Processor(_Total)\% Processor Time' -SampleInterval 1 -MaxSamples 25 -ErrorAction SilentlyContinue).CounterSamples.CookedValue; 'load during it: middle ' + [int](\$l | Sort-Object)[12] + ' %, highest ' + [int](\$l | Measure-Object -Maximum).Maximum + ' %'" > "$2/load-$i.txt" &
  (sleep 7; node scripts/find10/empty.mjs 14) > "$2/empty-$i.txt" &
  ONLY=${ONLY:-letters} NOBUILD=1 sh scripts/find10/win.sh "$2/win" "$2/shots2" 2>&1 | grep "script\|err"
  wait; cat "$2/empty-$i.txt"; cat "$2/load-$i.txt"
done
