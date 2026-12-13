# Windows setup window: compile the harmless preview (scripts/visual/setup60.nsi, never the real installer), capture it
# at 100%, 150% and 200% in light and dark, and check what can be checked without looking:
#   - the compiled exe declares DPI awareness (without it Windows stretches the window and the text goes soft),
#   - the text and progress colours in build/setup-window.nsh meet contrast thresholds (read from the file),
#   - what a screen reader is given (UI Automation names and kinds of the window's controls).
# The preview does nothing but show the window for two seconds: no registry, files or processes of Ensemble.
param([string]$Out = '')
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path "$PSScriptRoot\..\..").Path
$folder = if ($Out) { $Out } else { Join-Path $root '.shots\setup63' }
New-Item -ItemType Directory -Force -Path $folder | Out-Null
$cache = Join-Path $env:LOCALAPPDATA 'electron-builder\Cache\nsis'
$compiler = Join-Path $cache 'nsis-3.0.4.1\makensis.exe'
$plugins = Join-Path $cache 'nsis-resources-3.4.1\plugins\x86-unicode'
$version = (Get-Content "$root\package.json" -Raw | ConvertFrom-Json).version
$problems = New-Object System.Collections.Generic.List[string]

# ---- contrast, from the file ----
function Lum([int]$r, [int]$g, [int]$b) {
  $c = @($r, $g, $b) | ForEach-Object { $v = $_ / 255.0; if ($v -le 0.03928) { $v / 12.92 } else { [math]::Pow(($v + 0.055) / 1.055, 2.4) } }
  0.2126 * $c[0] + 0.7152 * $c[1] + 0.0722 * $c[2]
}
function Ratio([string]$a, [string]$b) {
  $x = Lum ([Convert]::ToInt32($a.Substring(0, 2), 16)) ([Convert]::ToInt32($a.Substring(2, 2), 16)) ([Convert]::ToInt32($a.Substring(4, 2), 16))
  $y = Lum ([Convert]::ToInt32($b.Substring(0, 2), 16)) ([Convert]::ToInt32($b.Substring(2, 2), 16)) ([Convert]::ToInt32($b.Substring(4, 2), 16))
  $hi = [math]::Max($x, $y); $lo = [math]::Min($x, $y)
  [math]::Round(($hi + 0.05) / ($lo + 0.05), 2)
}
# Win32 COLORREF 0xBBGGRR to RRGGBB
function FromBgr([string]$h) { $h = $h.Substring(2).PadLeft(6, '0'); $h.Substring(4, 2) + $h.Substring(2, 2) + $h.Substring(0, 2) }
$nsh = Get-Content "$root\build\setup-window.nsh" -Raw
Write-Output 'Contrast (WCAG: text needs 4.5, the bar against its track 3):'
foreach ($m in [regex]::Matches($nsh, '!insertmacro label "([^"]+)" \d+ \d+ (\d+) \d+ ([0-9A-F]{6}) ([0-9A-F]{6})')) {
  $name = $m.Groups[1].Value; $pt = $m.Groups[2].Value
  foreach ($t in @(@('light', $m.Groups[3].Value, 'FBFAF7'), @('dark', $m.Groups[4].Value, '090B10'))) {
    $r = Ratio $t[1] $t[2]
    Write-Output ("  {0,-24} {1,2} pt  {2,-5} {3}  on {4}  {5}:1" -f $name, $pt, $t[0], $t[1], $t[2], $r)
    if ($r -lt 4.5) { $problems.Add("Text '$name' is $r:1 in $($t[0]) (needs 4.5).") }
    if ([int]$pt -lt 9) { $problems.Add("Text '$name' is $pt pt (too small).") }
  }
}
$fill = [regex]::Matches($nsh, 'SendMessage \$ensTrack 0x409 0 (0x[0-9A-F]+)')
$track = [regex]::Matches($nsh, 'SendMessage \$ensTrack 0x2001 0 (0x[0-9A-F]+)')
foreach ($i in 0, 1) {
  $theme = if ($i -eq 0) { 'light' } else { 'dark' }
  $r = Ratio (FromBgr $fill[$i].Groups[1].Value) (FromBgr $track[$i].Groups[1].Value)
  Write-Output ("  progress fill vs track   {0,-5} {1} on {2}  {3}:1" -f $theme, (FromBgr $fill[$i].Groups[1].Value), (FromBgr $track[$i].Groups[1].Value), $r)
  if ($r -lt 3) { $problems.Add("The progress bar is $r:1 against its track in $theme (needs 3).") }
}

Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName Accessibility
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Drawing;
using System.Runtime.InteropServices;
public class SetupCapture63 {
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


Add-Type -ReferencedAssemblies Accessibility -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using Accessibility;
public class A11yDump {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, EnumProc cb, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern int GetDlgCtrlID(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("oleacc.dll")] static extern int AccessibleObjectFromWindow(IntPtr h, uint id, ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out IAccessible acc);
  [DllImport("oleacc.dll", CharSet = CharSet.Unicode)] static extern uint GetRoleText(uint role, StringBuilder s, uint n);
  static string Text(IntPtr h) { var b = new StringBuilder(256); GetWindowText(h, b, 256); return b.ToString(); }
  static string Class(IntPtr h) { var b = new StringBuilder(128); GetClassName(h, b, 128); return b.ToString(); }
  static string One(IntPtr h) {
    var iid = new Guid("618736E0-3C3D-11CF-810C-00AA00389B71");
    IAccessible acc;
    string name = "", role = "", value = "";
    if (AccessibleObjectFromWindow(h, 0xFFFFFFFC, ref iid, out acc) == 0 && acc != null) {
      try { name = acc.get_accName(0) ?? ""; } catch { }
      try { var r = acc.get_accRole(0); var b = new StringBuilder(64); if (r is int) { GetRoleText((uint)(int)r, b, 64); role = b.ToString(); } } catch { }
      try { value = acc.get_accValue(0) ?? ""; } catch { }
    }
    uint pid; uint thread = GetWindowThreadProcessId(h, out pid);
    return string.Format("{0,-14} thread={7,-6} class={1,-18} id={2,-5} visible={3,-5} text=\"{4}\" | name=\"{5}\" value=\"{6}\"", role, Class(h), GetDlgCtrlID(h), IsWindowVisible(h), Text(h), name, value, thread);
  }
  public static List<string> Dump(IntPtr top) {
    var rows = new List<string>();
    rows.Add("WINDOW         " + One(top).Substring(15));
    EnumChildWindows(top, (h, l) => { rows.Add(One(h)); return true; }, IntPtr.Zero);
    return rows;
  }
}
'@

foreach ($scale in 96, 144, 192) {
  foreach ($light in 0, 1) {
    $theme = if ($light) { 'light' } else { 'dark' }
    $exe = "$folder\preview-$scale-$theme.exe"
    $image = "$folder\setup-$scale-$theme.png"
    & $compiler /V2 "/DBUILD_RESOURCES_DIR=$root\build" "/DVERSION=$version-preview" "/DOUTPUT=$exe" "/DPLUGINS=$plugins" "/DENSEMBLE_PREVIEW_LIGHT=$light" "/DENSEMBLE_PREVIEW_SCALE=$scale" "$PSScriptRoot\setup60.nsi"
    if ($LASTEXITCODE) { throw 'NSIS compile failed' }
    # The manifest NSIS wrote into the exe: DPI aware?
    $bytes = [IO.File]::ReadAllText($exe, [Text.Encoding]::GetEncoding(28591))
    if ($bytes -notmatch '<dpiAware[^>]*>\s*true\s*</dpiAware>') { $problems.Add("preview-$scale-$theme.exe does not declare DPI awareness.") }
    $job = Start-Process -WindowStyle Hidden -FilePath $exe -PassThru
    Start-Sleep -Milliseconds 800
    $job.Refresh()
    [SetupCapture63]::Take($job.MainWindowHandle, $image, $scale)
    if (!$job.WaitForExit(8000) -or $job.ExitCode) { throw 'Preview failed' }
    $quiet = Start-Process -WindowStyle Hidden -FilePath $exe -ArgumentList '/S' -PassThru
    if (!$quiet.WaitForExit(8000) -or $quiet.ExitCode) { throw 'Silent check failed' }
    Write-Output "Preview and silent check passed. $image"
  }
}
# What a screen reader is given: what each control of the window says about itself through Windows' accessibility
# interface (MSAA, which UI Automation and Narrator build on): its role, name and value. The preview is hidden, held for
# 12 s (a compile option of the preview only), and nothing is clicked.
$exe = "$folder\preview-accessibility.exe"
& $compiler /V2 "/DBUILD_RESOURCES_DIR=$root\build" "/DVERSION=$version-preview" "/DOUTPUT=$exe" "/DPLUGINS=$plugins" "/DENSEMBLE_PREVIEW_LIGHT=1" "/DENSEMBLE_PREVIEW_SCALE=96" "/DPREVIEW_HOLD_MS=12000" "$PSScriptRoot\setup60.nsi"
if ($LASTEXITCODE) { throw 'NSIS compile failed' }
$jobA = Start-Process -WindowStyle Hidden -FilePath $exe -PassThru
Start-Sleep -Milliseconds 1500
$jobA.Refresh()
try {
  $rows = [A11yDump]::Dump($jobA.MainWindowHandle)
  $rows | Set-Content "$folder\accessibility-tree.txt" -Encoding UTF8
  Write-Output "What a screen reader is given ($($rows.Count) controls), saved in $folder\accessibility-tree.txt :"
  $rows | ForEach-Object { Write-Output "  $_" }
  $text = $rows -join "`n"
  if ($text -notmatch 'WINDOW\s.*name="Ensemble Setup') { $problems.Add('The window has no readable title.') }
  # The product, version and status are read from one named control on the window's own (responsive) thread.
  if ($text -notmatch 'text="Ensemble [^"]*: Installing[^"]*"\s*\|\s*name="Ensemble [^"]*: Installing') { $problems.Add('The product, version and status are not given to a screen reader by name.') }
  # The progress bar is a real progress bar that reports its real value.
  if ($text -notmatch 'progress bar\s+thread=\d+\s+class=msctls_progress32\s+id=1001\s+visible=True\s+text="" \| name="" value="\d+%"') { $problems.Add('The progress bar is not exposed as a progress bar with a value.') }
} finally {
  if (!$jobA.WaitForExit(15000)) { $jobA.Kill() }
}
if ($problems.Count) { $problems | ForEach-Object { Write-Output "PROBLEM: $_" }; exit 1 }
Write-Output 'All checks passed.'
