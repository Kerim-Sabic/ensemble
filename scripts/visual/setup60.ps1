# Compile only the preview, never the real installer. Requires the electron-builder NSIS cache.
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path "$PSScriptRoot\..\..").Path
$folder = Join-Path $root '.shots\setup60'
New-Item -ItemType Directory -Force -Path $folder | Out-Null
$cache = Join-Path $env:LOCALAPPDATA 'electron-builder\Cache\nsis'
$compiler = Join-Path $cache 'nsis-3.0.4.1\makensis.exe'
$plugins = Join-Path $cache 'nsis-resources-3.4.1\plugins\x86-unicode'
$version = (Get-Content "$root\package.json" -Raw | ConvertFrom-Json).version
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Drawing;
using System.Runtime.InteropServices;
public class SetupCapture {
  [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr win, IntPtr dc, uint flags);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr win, out Rectangle rect);
  public static void Take(IntPtr w, string file, int dpi) {
    Rectangle r;
    if (w == IntPtr.Zero || !GetWindowRect(w, out r)) throw new Exception("No preview window");
    int width = r.Width-r.X, height = r.Height-r.Y;
    if (width < 440*dpi/96 || height < 282*dpi/96) throw new Exception("The installer did not apply the expected layout");
    using (var bmp = new Bitmap(width, height))
    using (var g = Graphics.FromImage(bmp)) {
      var dc = g.GetHdc();
      try { if (!PrintWindow(w, dc, 2)) throw new Exception("PrintWindow failed"); }
      finally { g.ReleaseHdc(dc); }
      bmp.Save(file, System.Drawing.Imaging.ImageFormat.Png);
    }
  }
}
'@
foreach ($scale in 96,144) {
  foreach ($light in 0,1) {
    $theme = if ($light) { 'light' } else { 'dark' }
    $exe = "$folder\preview-$scale-$theme.exe"
    $image = "$folder\setup-$scale-$theme.png"
    & $compiler /V2 "/DBUILD_RESOURCES_DIR=$root\build" "/DVERSION=$version-preview" "/DOUTPUT=$exe" "/DPLUGINS=$plugins" "/DENSEMBLE_PREVIEW_LIGHT=$light" "/DENSEMBLE_PREVIEW_SCALE=$scale" "/DPREVIEW_HOLD_MS=3000" "$PSScriptRoot\setup60.nsi"
    if ($LASTEXITCODE) { throw 'NSIS compile failed' }
    $job = Start-Process -WindowStyle Hidden -FilePath $exe -PassThru
    # A busy computer takes longer to show the window and lay it out: tried until it is there.
    $why = 'No preview window'
    for ($i = 0; $i -lt 60 -and $why; $i++) {
      Start-Sleep -Milliseconds 150
      $job.Refresh()
      if ($job.HasExited) { break }
      if ($job.MainWindowHandle -eq 0) { continue }
      try { [SetupCapture]::Take($job.MainWindowHandle,$image,$scale); $why = $null } catch { $why = $_.Exception.InnerException.Message }
    }
    if ($why) { throw $why }
    if (!$job.WaitForExit(8000) -or $job.ExitCode) { throw 'Preview failed' }
    $quiet = Start-Process -WindowStyle Hidden -FilePath $exe -ArgumentList '/S' -PassThru
    if (!$quiet.WaitForExit(8000) -or $quiet.ExitCode) { throw 'Silent check failed' }
    Write-Output "Preview and silent check passed. $image"
  }
}
