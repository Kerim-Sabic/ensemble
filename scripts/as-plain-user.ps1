# Runs a node script as somebody without administrator rights: GitHub's machines are administrators, most people are not.
# Makes a local account for it, so it runs on GitHub's throwaway machines only (.github/workflows/windows-setup.yml).
param(
  [Parameter(Mandatory)][string]$Script,
  [string]$Arguments = '',
  [Parameter(Mandatory)][string]$Log,
  [string[]]$Writable = @(),
  [int]$Minutes = 25
)
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
  Write-Host 'This makes a Windows account, so it only runs on a GitHub-hosted machine. Nothing was done.'
  exit 1
}
$ErrorActionPreference = 'Stop'
$name = 'plainuser'
$work = (Get-Location).Path
$logs = Split-Path $Log
New-Item -ItemType Directory -Force $logs | Out-Null

# The password is made here, used once below and written nowhere.
$password = ConvertTo-SecureString ([guid]::NewGuid().ToString('N') + 'aA1!') -AsPlainText -Force
if (Get-LocalUser | Where-Object Name -eq $name) {
  Set-LocalUser -Name $name -Password $password
} else {
  New-LocalUser -Name $name -Password $password -AccountNeverExpires | Out-Null
  Add-LocalGroupMember -Group 'Users' -Member $name
}

# It may read the project and write the logs. Node looks at every folder on the way there.
function Grant([string]$path, [string]$right) {
  icacls $path /grant "${name}:$right" /Q | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "icacls $path" }
}
$up = Split-Path $work
while ($up) { Grant $up '(RX)'; $up = Split-Path $up }
Grant $work '(OI)(CI)RX'
foreach ($folder in @($logs) + $Writable) { Grant $folder '(OI)(CI)M' }

# Starts with that person's own folders, not with those of the account that started it.
$inner = Join-Path $logs 'run-as-plain-user.ps1'
$codeFile = Join-Path $logs 'exit-code.txt'
Remove-Item $codeFile, $Log -ErrorAction SilentlyContinue
@"
`$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
`$home_ = (Get-ItemProperty "HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList\`$sid").ProfileImagePath
`$env:USERPROFILE = `$home_
`$env:APPDATA = "`$home_\AppData\Roaming"
`$env:LOCALAPPDATA = "`$home_\AppData\Local"
`$env:TEMP = `$env:TMP = "`$home_\AppData\Local\Temp"
New-Item -ItemType Directory -Force `$env:TEMP | Out-Null
`$env:GITHUB_ACTIONS = '$env:GITHUB_ACTIONS'
`$env:RUNNER_ENVIRONMENT = '$env:RUNNER_ENVIRONMENT'
`$env:ELECTRON_BUILDER_CACHE = '$env:ELECTRON_BUILDER_CACHE'
Set-Location '$work'
cmd.exe /d /c "whoami > ""$Log"" 2>&1 & ""$((Get-Command node).Source)"" $Script $Arguments >> ""$Log"" 2>&1"
Set-Content '$codeFile' `$LASTEXITCODE
"@ | Set-Content $inner -Encoding UTF8

$start = New-Object Diagnostics.ProcessStartInfo 'powershell.exe', "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$inner`""
$start.UseShellExecute = $false
$start.CreateNoWindow = $true
$start.UserName = $name
$start.Domain = $env:COMPUTERNAME
$start.Password = $password
$start.LoadUserProfile = $true
$start.WorkingDirectory = $work
$run = [Diagnostics.Process]::Start($start)
$ended = $run.WaitForExit($Minutes * 60000)
if (Test-Path $Log) { Get-Content $Log -Encoding UTF8 } else { Write-Host 'It wrote nothing.' }
if (-not $ended) { throw "Not finished after $Minutes minutes." }
if (-not (Test-Path $codeFile)) { throw 'It ended before the script did.' }
exit [int](Get-Content $codeFile)
