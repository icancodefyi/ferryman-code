# The website's one-line Windows install:  irm https://tryferryman.com/install.ps1 | iex
# Downloads the app, checks it against its SHA-512, puts it in your user folder with a Start menu shortcut, and opens it.
# Needs no administrator rights and changes no Windows security setting. Run it again to update.
# FERRYMAN_FEED, FERRYMAN_INSTALL_DIR and FERRYMAN_NO_OPEN=1 are for tests.
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'
  $feed = if ($env:FERRYMAN_FEED) { $env:FERRYMAN_FEED } else { 'https://tryferryman.com/updates/code/win' }
  $dir = if ($env:FERRYMAN_INSTALL_DIR) { $env:FERRYMAN_INSTALL_DIR } else { Join-Path $env:LOCALAPPDATA 'Programs\Ferryman Code' }
  $exe = Join-Path $dir 'Ferryman Code.exe'
  $work = "$dir.new"
  $old = "$dir.old"
  try {
    if (-not [Environment]::Is64BitOperatingSystem -or [Environment]::OSVersion.Version.Build -lt 17763) { throw 'it needs 64-bit Windows 10 (1809) or newer.' }
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    try { $info = Invoke-RestMethod -UseBasicParsing "$feed/portable.json" } catch { throw "couldn't reach tryferryman.com. Check your connection and try again." }
    if ($info.file -notmatch '^[A-Za-z0-9._-]+\.zip$' -or $info.sha512 -notmatch '^[0-9a-f]{128}$') { throw 'the download list looks wrong. Please try again later.' }
    if (Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe }) { throw "it's open. Quit Ferryman Code, then run this again." }

    foreach ($leftover in $work, $old) { if (Test-Path -LiteralPath $leftover) { Remove-Item -LiteralPath $leftover -Recurse -Force } }
    New-Item -ItemType Directory -Force $work | Out-Null
    $zip = Join-Path $work 'app.zip'
    Write-Host "Downloading Ferryman Code $($info.version)..."
    & "$env:SystemRoot\System32\curl.exe" -fL --progress-bar -o $zip "$feed/$($info.file)"
    if ($LASTEXITCODE -ne 0) { throw 'the download stopped. Run the command again.' }
    if ((Get-FileHash -LiteralPath $zip -Algorithm SHA512).Hash.ToLowerInvariant() -ne $info.sha512) { throw "the download didn't match its checksum, so it was deleted." }
    Write-Host 'Installing...'
    & "$env:SystemRoot\System32\tar.exe" -xf $zip -C $work
    if ($LASTEXITCODE -ne 0) { throw "the download couldn't be unpacked." }
    Remove-Item -LiteralPath $zip
    if (-not (Test-Path -LiteralPath (Join-Path $work 'Ferryman Code.exe'))) { throw "the download didn't contain the app." }

    if (Test-Path -LiteralPath $dir) { Rename-Item -LiteralPath $dir (Split-Path $old -Leaf) }
    try { Rename-Item -LiteralPath $work (Split-Path $dir -Leaf) }
    catch { if (Test-Path -LiteralPath $old) { Rename-Item -LiteralPath $old (Split-Path $dir -Leaf) }; throw "couldn't put the app in place. Any earlier version is still there." }

    $link = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Programs')) 'Ferryman Code.lnk'))
    $link.TargetPath = $exe
    $link.WorkingDirectory = $dir
    $link.IconLocation = Join-Path $dir 'resources\icon.ico'
    $link.Save()
    if (Test-Path -LiteralPath $old) { Remove-Item -LiteralPath $old -Recurse -Force -ErrorAction SilentlyContinue }
    Write-Host 'Installed. Ferryman Code is in your Start menu. Your chats and settings are untouched.'
    if ($env:FERRYMAN_NO_OPEN -ne '1') {
      try { Start-Process -FilePath $exe -WorkingDirectory $dir }
      catch { Write-Host "`nWindows didn't let it open: $($_.Exception.Message)" -ForegroundColor Yellow; Write-Host 'Please send us this message: https://tryferryman.com/code/problem-reports' }
    }
  } catch {
    if (Test-Path -LiteralPath $work) { Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue }
    Write-Host "`nFerryman Code was not installed: $($_.Exception.Message)" -ForegroundColor Red
    if ($env:CI) { throw }
  }
}
