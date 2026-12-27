// What the reading helper is on Windows: Windows' own text recognition (Windows.Media.Ocr), asked by Windows PowerShell 5.1.
// One line in for each page, one line out. It ends when its input ends, so it never outlives the app. Nothing of it is
// written to the disk, no program is compiled, and it has no single line that reaches the network.
// Handed over on the command line, so: no double quotes in it, and as short as it can be.
export const WINDOWS = String.raw`
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$R='ContentType=WindowsRuntime'
function T($n,$a){ [Type]($n+','+$a+','+$R) }
$Ocr=T 'Windows.Media.Ocr.OcrEngine' 'Windows.Foundation'; $Res=T 'Windows.Media.Ocr.OcrResult' 'Windows.Foundation'
$G='Windows.Graphics.Imaging'; $Dec=T ($G+'.BitmapDecoder') $G; $Tr=T ($G+'.BitmapTransform') $G; $Sb=T ($G+'.SoftwareBitmap') $G; $Enc=T ($G+'.BitmapEncoder') $G
$D='Windows.Data.Pdf'; $Pdf=T ($D+'.PdfDocument') $D; $Po=T ($D+'.PdfPageRenderOptions') $D
$Mem=T 'Windows.Storage.Streams.InMemoryRandomAccessStream' 'Windows.Storage.Streams'; $Lang=T 'Windows.Globalization.Language' 'Windows.Globalization'
$m=[System.WindowsRuntimeSystemExtensions].GetMethods()|?{$_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1}
$as=($m|?{$_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation${'`'}1'})[0]; $aa=($m|?{$_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction'})[0]
function W($op,$t){ $as.MakeGenericMethod($t).Invoke($null,@($op)).GetAwaiter().GetResult() }
$out=New-Object IO.StreamWriter([Console]::OpenStandardOutput(),(New-Object Text.UTF8Encoding $false)); $out.AutoFlush=$true
function Say($o){ $out.WriteLine((ConvertTo-Json $o -Compress)) }
$engines=@{}
function E($l){ if(!$engines.ContainsKey($l)){ $engines[$l]= if($l){ $Ocr::TryCreateFromLanguage($Lang::new($l)) }else{ $Ocr::TryCreateFromUserProfileLanguages() } }; $engines[$l] }
$first=E ''; $have=@($Ocr::AvailableRecognizerLanguages|%{$_.LanguageTag})
if(!$first -and $have.Count){ $first=E $have[0]; $engines['']=$first }
Say @{ ready=1; langs=($have -join ' '); use= if($first){$first.RecognizerLanguage.LanguageTag}else{''} }
$doc=$null; $docAt=''; $docFs=$null
while($null -ne ($line=[Console]::In.ReadLine())){
  if(!$line){ continue }
  $q=$line|ConvertFrom-Json; $a=@{ id=$q.id }; $fs=$null; $ms=$null; $b=$null
  try {
    $e=E ([string]$q.lang); if(!$e){ $e=$first }
    if(([int][IO.File]::GetAttributes($q.f)) -band 0x441000){ throw 'away' }
    $turn=[int]$q.turn
    if($null -ne $q.page){
      if($docAt -ne $q.f){
        if($docFs){ $docFs.Dispose(); $docFs=$null }; $docAt=''; $doc=$null
        $docFs=[IO.File]::Open($q.f,'Open','Read','ReadWrite,Delete')
        try { $doc=W ($Pdf::LoadFromStreamAsync([System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($docFs))) $Pdf } catch { throw 'locked' }
        $docAt=$q.f
      }
      $p=$doc.GetPage([uint32]($q.page-1)); $o=$Po::new(); $k=$q.max/[Math]::Max($p.Size.Width,$p.Size.Height)
      $o.DestinationWidth=[uint32][Math]::Max(1.0,$p.Size.Width*$k); $o.DestinationHeight=[uint32][Math]::Max(1.0,$p.Size.Height*$k); $o.BitmapEncoderId=$Enc::BmpEncoderId
      $ms=$Mem::new(); $null=$aa.Invoke($null,@($p.RenderToStreamAsync($ms,$o))).GetAwaiter().GetResult(); $p.Dispose(); $src=$ms
    } else {
      $fs=[IO.File]::Open($q.f,'Open','Read','ReadWrite,Delete'); $src=[System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($fs)
    }
    $d=W ($Dec::CreateAsync($src)) $Dec
    $pw=[double]$d.PixelWidth; $ph=[double]$d.PixelHeight
    if($pw*$ph -gt 1.5e8){ throw 'large' }
    $s=[Math]::Min([double]$q.max/[Math]::Max($pw,$ph),[double]$q.up)
    $t=$Tr::new(); $t.ScaledWidth=[uint32][Math]::Max(40.0,[Math]::Round($pw*$s)); $t.ScaledHeight=[uint32][Math]::Max(40.0,[Math]::Round($ph*$s)); $t.InterpolationMode='Fant'
    if($turn -eq 90){ $t.Rotation='Clockwise90Degrees' } elseif($turn -eq 180){ $t.Rotation='Clockwise180Degrees' } elseif($turn -eq 270){ $t.Rotation='Clockwise270Degrees' }
    $b=W ($d.GetSoftwareBitmapAsync('Bgra8','Premultiplied',$t,'RespectExifOrientation','DoNotColorManage')) $Sb
    if($q.jpg){
      $ms=$Mem::new(); $j=W ($Enc::CreateAsync($Enc::JpegEncoderId,$ms)) $Enc; $j.SetSoftwareBitmap($b); $null=$aa.Invoke($null,@($j.FlushAsync())).GetAwaiter().GetResult()
      $to=New-Object IO.MemoryStream; $ms.Seek(0); [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($ms).CopyTo($to); $a.jpg=[Convert]::ToBase64String($to.ToArray()); $to.Dispose(); Say $a; continue
    }
    $r=W ($e.RecognizeAsync($b)) $Res
    $n=0; $w=New-Object Collections.Generic.List[string]
    foreach($l in $r.Lines){ foreach($x in $l.Words){ $c=$x.BoundingRect; $w.Add([string]::Join([char]9,@($n,[Math]::Round($c.X),[Math]::Round($c.Y),[Math]::Round($c.Width),[Math]::Round($c.Height),$x.Text))) }; $n++ }
    $a.w=$b.PixelWidth; $a.h=$b.PixelHeight; $a.full=[Math]::Max($pw,$ph); $a.angle=[double]$r.TextAngle; $a.words=[string]::Join([char]10,$w)
  } catch {
    $x=$_.Exception; while($x.InnerException){ $x=$x.InnerException }
    $a.no= if($x.Message -match '^(away|large|locked)$'){ $x.Message } elseif($x.HResult -eq -2003292336){ 'kind' } else { 'broken' }
    $a.why=[string]$x.Message
  } finally { if($b){ $b.Dispose() }; if($ms){ $ms.Dispose() }; if($fs){ $fs.Dispose() } }
  Say $a
}
`
