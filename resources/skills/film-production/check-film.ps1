# Local inspection only. The optional contact sheet must be a new PNG.
param(
  [Parameter(Mandatory = $true)][string]$Video,
  [ValidateRange(1, 99999)][int]$Width,
  [ValidateRange(1, 99999)][int]$Height,
  [ValidateRange(0.01, 86400)][double]$Seconds,
  [ValidateRange(0.01, 1000)][double]$Fps,
  [switch]$RequireAudio,
  [string]$Sheet
)
$ErrorActionPreference = 'Stop'
function Stop-Inspection([string]$Reason) {
  [ordered]@{ result = 'incomplete'; reason = $Reason } | ConvertTo-Json -Compress
  exit 2
}
try {
  $file = Get-Item -LiteralPath $Video
  if ($file -isnot [System.IO.FileInfo] -or $file.Extension -notmatch '^\.(mp4|mov|m4v|webm)$') {
    Stop-Inspection 'Choose a local MP4, MOV, M4V or WebM file.'
  }
  $probe = (Get-Command ffprobe.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
  $decode = (Get-Command ffmpeg.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
  if (!$probe -or !$decode) { Stop-Inspection 'FFmpeg and FFprobe must be on PATH.' }
  $inputArgs = @('-protocol_whitelist','file','-format_whitelist','mov,matroska,webm','-i',$file.FullName)
  $info = & $probe -v error -show_entries 'format=duration:stream=index,codec_type,codec_name,width,height,duration,avg_frame_rate:stream_disposition=attached_pic' -of json @inputArgs
  if ($LASTEXITCODE) { Stop-Inspection 'FFprobe could not read the export.' }
  $meta = $info -join ' ' | ConvertFrom-Json
  $v = $meta.streams | Where-Object { $_.codec_type -eq 'video' -and !$_.disposition.attached_pic } | Select-Object -First 1
  $a = $meta.streams | Where-Object codec_type -eq 'audio' | Select-Object -First 1
  if (!$v -or !$v.width -or !$v.height) { Stop-Inspection 'No playable video stream found.' }
  $ratio = $v.avg_frame_rate.Split('/')
  if ($ratio.Length -ne 2 -or [double]$ratio[1] -le 0) { Stop-Inspection 'Unknown frame rate.' }
  $rate = [double]$ratio[0] / [double]$ratio[1]
  if ($rate -le 0) { Stop-Inspection 'No measurable frame rate.' }
  $length = if ($v.duration) { [double]$v.duration } else { [double]$meta.format.duration }
  if ($length -le 0) { Stop-Inspection 'Unknown duration.' }

  $scan = @('-map',"0:$($v.index)",'-vf','scale=min(640\,iw):-2,blackdetect=d=0.35:pix_th=0.04,freezedetect=n=-50dB:d=1.5')
  if ($a) { $scan += @('-map',"0:$($a.index)",'-af','silencedetect=n=-50dB:d=1,volumedetect') }
  # Windows PowerShell represents native stderr as error records. Inspect the exit
  # status and final progress explicitly. Avoid treating informational lines as errors.
  $ErrorActionPreference = 'Continue'
  $decoderError = '\[(error|fatal|panic)\]'
  $log = & $decode -hide_banner -nostdin -nostats -loglevel level+info -xerror -progress pipe:1 @inputArgs @scan -f null - 2>&1 |
    ForEach-Object { "$_" } | Where-Object { $_ -match $decoderError -or $_ -match '^(frame=|progress=)|black_start:|freeze_start:|silence_start:|max_volume:|mean_volume:' }
  $status = $LASTEXITCODE
  $ErrorActionPreference = 'Stop'
  $frames = ($log | Where-Object { $_ -match '^frame=\d+$' } | Select-Object -Last 1) -replace '^frame=', ''
  if ($status -or $log -notcontains 'progress=end' -or [int]$frames -lt 1) { Stop-Inspection 'Video did not decode completely.' }
  $flags = @()
  $peak = $null
  $mean = $null
  foreach ($line in $log) {
    if ($line -match '(black|freeze|silence)_start:\s*([-0-9.]+)') {
      $flags += [ordered]@{ kind = $Matches[1]; at = [double]$Matches[2] }
    } elseif ($line -match 'max_volume:\s*([-0-9.]+)') { $peak = [double]$Matches[1] }
    elseif ($line -match 'mean_volume:\s*([-0-9.]+)') { $mean = [double]$Matches[1] }
  }
  $failures = @()
  $warnings = @()
  # Some codecs emit errors but the null muxer still exits successfully.
  # Keep the timestamps available and require inspection of the source.
  $errors = @($log | Where-Object { $_ -match $decoderError }).Count
  if ($errors) { $warnings += 'Decoder reported errors. Check the source and re-export before delivery.' }
  if ($Width -and $v.width -ne $Width) { $failures += "Expected width $Width" }
  if ($Height -and $v.height -ne $Height) { $failures += "Expected height $Height" }
  if ($Seconds -and [math]::Abs($length - $Seconds) -gt [math]::Max(0.05, 1 / $rate)) { $failures += "Expected $Seconds seconds" }
  if ($Fps -and [math]::Abs($rate - $Fps) -gt 0.01) { $failures += "Expected $Fps fps" }
  if ($RequireAudio -and !$a) { $failures += 'Missing required audio' }
  if ($a) {
    if ($null -eq $peak) { Stop-Inspection 'Could not measure the audio stream.' }
    if ($peak -le -90) {
      if ($RequireAudio) { $failures += 'Required audio appears silent' }
      else { $warnings += 'Audio appears silent' }
    }
    if ($peak -ge -0.1) { $warnings += 'Peak near full scale. Listen for distortion.' }
    if ($a.duration -and $v.duration -and [math]::Abs([double]$a.duration - $length) -gt 0.15) { $warnings += 'Check the ending. Audio and picture lengths differ.' }
  }
  if ($Sheet) {
    $Sheet = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Sheet)
    if ([IO.Path]::GetExtension($Sheet) -ne '.png' -or (Test-Path -LiteralPath $Sheet) -or $Sheet.Contains('%')) {
      Stop-Inspection 'The contact sheet needs a new PNG file name without percent signs.'
    }
    $span = $length.ToString('0.########', [Globalization.CultureInfo]::InvariantCulture)
    $grid = "setpts=PTS-STARTPTS,fps=12/$span,scale=384:216:force_original_aspect_ratio=decrease,pad=384:216:(ow-iw)/2:(oh-ih)/2,setsar=1,tile=3x4:padding=6:margin=6:color=0x101218"
    & $decode -v error -nostdin -n -xerror @inputArgs -map "0:$($v.index)" -vf $grid -frames:v 1 -update 1 $Sheet
    if ($LASTEXITCODE -or !(Test-Path -LiteralPath $Sheet)) { Stop-Inspection 'Could not create the contact sheet.' }
  }
  $result = if ($errors) { 'incomplete' } elseif ($failures.Count) { 'failed' } elseif ($flags.Count -or $warnings.Count) { 'inspect' } else { 'technical-pass' }
  [ordered]@{
    result=$result; width=$v.width; height=$v.height; seconds=$length
    averageFps=[math]::Round($rate, 4); frames=[int]$frames; codec=$v.codec_name
    audio=$a.codec_name; peakDb=$peak; meanDb=$mean
    failures=$failures; warnings=$warnings; decoderErrors=$errors; cueCount=$flags.Count; sheet=$Sheet
    cues=@($flags | Sort-Object { $_.at } | Select-Object -First 30)
  } | ConvertTo-Json -Depth 4 -Compress
  if ($errors) { exit 2 }
  if ($failures.Count) { exit 1 }
  exit 0
} catch { Stop-Inspection $_.Exception.Message }
