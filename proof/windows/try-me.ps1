# Tests on a real Windows PC whether the downloadable app can work there. Nothing here is the app itself.
# To run it, paste this line in PowerShell:
#   irm https://raw.githubusercontent.com/Workamigo/workamigo.github.io/main/proof/windows/try-me.ps1 | iex
# To run it from a copy on this PC (a folder or a .zip of the repository), nothing uploaded:
#   $env:WL_TRY_ME_SOURCE = 'Z:\design'; Get-Content -Raw "$env:WL_TRY_ME_SOURCE\proof\windows\try-me.ps1" | iex
# It needs no administrator rights. It gets Node and the test files into one folder in your user folder, runs
# try-me.mjs, and deletes that folder at the end. Only plain ASCII in this file: Windows PowerShell 5.1 reads it.
# GitHub's Windows computer runs it with WL_TRY_ME_UNATTENDED=1.
& {
  $ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'
  $alone = $env:WL_TRY_ME_UNATTENDED -eq '1'; $code = 3; $node = $null; $runner = $null; $proc = $null; $source = $env:WL_TRY_ME_SOURCE
  $nodeVersion = 'v22.24.0'; $zipAddress = 'https://codeload.github.com/Workamigo/workamigo.github.io/zip/refs/heads/main'
  $say = { param($text) [Console]::WriteLine($text) }
  if ($PSVersionTable.PSEdition -eq 'Core' -and -not $IsWindows) { & $say 'This test is for a Windows PC.'; return }
  if ($Host.Name -match 'ISE') { & $say 'Please use the normal PowerShell window, not PowerShell ISE.'; return }
  if ($source -and -not (Test-Path -LiteralPath $source)) { & $say "WL_TRY_ME_SOURCE isn't there: $source"; return }
  $work = [IO.Path]::Combine([Environment]::GetFolderPath('UserProfile'), 'workamigo-test-' + [Guid]::NewGuid().ToString('N').Substring(0, 8))

  # What Windows itself is. This PowerShell may be an x64 one running emulated on an ARM64 PC, and then its own
  # PROCESSOR_ARCHITECTURE says AMD64. The machine's own setting doesn't.
  $arch = [string][Microsoft.Win32.Registry]::GetValue('HKEY_LOCAL_MACHINE\SYSTEM\CurrentControlSet\Control\Session Manager\Environment', 'PROCESSOR_ARCHITECTURE', '')
  if (-not $arch) { $arch = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE } }
  $kind = switch ($arch) { 'AMD64' { 'x64' } 'ARM64' { 'arm64' } default { '' } }
  if (-not $kind) { & $say "This kind of PC isn't supported: $arch"; return }

  # Starts Node in this same window, so its questions show up and Ctrl+C reaches it.
  $start = {
    param([string[]]$words)
    $i = New-Object Diagnostics.ProcessStartInfo; $i.FileName = $node; $i.UseShellExecute = $false; $i.WorkingDirectory = $work
    $i.Arguments = (($words | ForEach-Object { '"' + $_ + '"' }) -join ' ')
    [Diagnostics.Process]::Start($i)
  }

  & $say ''
  & $say 'WINDOWS TEST. About 25 minutes. You are needed at the start and near the end.'
  & $say "This PC is $kind (this PowerShell runs as $env:PROCESSOR_ARCHITECTURE)."
  & $say ''
  & $say 'What it does:'
  & $say '  1. Installs Claude Code with Anthropic''s own installer, if it is missing.'
  & $say '     Claude Code STAYS on this PC afterwards.'
  & $say '  2. Signs in to Claude for the test. You press Authorize in your browser.'
  & $say '  3. Reads files in your Google Drive folder "Workamigo", and changes nothing there.'
  & $say '     Saves test files in a new Drive folder and moves that folder to the trash.'
  & $say '  4. Fills in a practice form on this PC with made-up details. Nothing is sent.'
  & $say ''
  & $say 'Everything else goes in this one folder, which is deleted at the end:'
  & $say "  $work"
  & $say 'A Claude sign-in that is already on this PC stays as it is.'
  & $say 'To stop, press Ctrl+C and wait until it has cleaned up. Don''t close the window.'
  & $say ''
  if (-not $alone) { [void](Read-Host 'Press Enter to start, or Ctrl+C to leave') }

  try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [void][IO.Directory]::CreateDirectory($work)

    $name = "node-$nodeVersion-win-$kind"; $zip = [IO.Path]::Combine($work, 'node.zip')
    & $say "Getting Node for $kind ($name, about 35 MB) and the test files."
    $sums = [string](Invoke-RestMethod -UseBasicParsing "https://nodejs.org/dist/$nodeVersion/SHASUMS256.txt")
    $want = [regex]::Match($sums, '(?m)^([0-9a-f]{64})\s+' + [regex]::Escape("$name.zip") + '\s*$').Groups[1].Value
    if (-not $want) { throw 'nodejs.org gave no checksum for Node' }
    Invoke-WebRequest -UseBasicParsing "https://nodejs.org/dist/$nodeVersion/$name.zip" -OutFile $zip
    $file = [IO.File]::OpenRead($zip); $sha = [Security.Cryptography.SHA256]::Create()
    try { $got = [BitConverter]::ToString($sha.ComputeHash($file)).Replace('-', '').ToLowerInvariant() } finally { $file.Dispose(); $sha.Dispose() }
    if ($got -ne $want) { throw 'the Node download is not the published one, so it was not used' }
    [IO.Compression.ZipFile]::ExtractToDirectory($zip, $work); [IO.File]::Delete($zip)
    $node = [IO.Path]::Combine($work, $name, 'node.exe')

    $kit = [IO.Path]::Combine($work, 'kit'); [void][IO.Directory]::CreateDirectory($kit)
    if ($source -and (Test-Path -LiteralPath $source -PathType Container)) { # not the window's own parts: those are for the computer they were made on
      & $say 'Using the test files from the folder you gave.'
      $root = (Resolve-Path -LiteralPath $source).ProviderPath
      Copy-Item -Recurse -LiteralPath ([IO.Path]::Combine($root, 'src')) -Destination $kit
      $to = [IO.Path]::Combine($kit, 'proof', 'window'); [void][IO.Directory]::CreateDirectory($to)
      Get-ChildItem -LiteralPath ([IO.Path]::Combine($root, 'proof')) | Where-Object { $_.Name -ne 'window' } | ForEach-Object { Copy-Item -Recurse -LiteralPath $_.FullName -Destination ([IO.Path]::Combine($kit, 'proof')) }
      Get-ChildItem -LiteralPath ([IO.Path]::Combine($root, 'proof', 'window')) | Where-Object { -not $_.PSIsContainer } | ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination $to }
    } else {
      $zip = $source
      if (-not $zip) { $zip = [IO.Path]::Combine($work, 'kit.zip'); Invoke-WebRequest -UseBasicParsing $zipAddress -OutFile $zip } else { & $say 'Using the test files from the zip you gave.'; $zip = (Resolve-Path -LiteralPath $zip).ProviderPath }
      [IO.Compression.ZipFile]::ExtractToDirectory($zip, $kit)
      if (-not [IO.Directory]::Exists([IO.Path]::Combine($kit, 'proof'))) { # GitHub's zip has one folder around everything
        $inside = @([IO.Directory]::GetDirectories($kit) | Where-Object { [IO.Directory]::Exists([IO.Path]::Combine($_, 'proof')) }); if ($inside.Count) { $kit = $inside[0] }
      }
    }
    $runner = [IO.Path]::Combine($kit, 'proof', 'windows', 'try-me.mjs')
    if (-not [IO.File]::Exists($runner)) { $runner = $null; throw 'the test files did not arrive' }

    $proc = & $start @($runner, $work)
    while (-not $proc.WaitForExit(250)) { }
    $code = $proc.ExitCode
  } catch {
    & $say ''; & $say ('It stopped: ' + $_.Exception.Message)
  } finally {
    # Also after Ctrl+C: the tests clean up by themselves, so wait for them first. Do it here if they couldn't.
    if ($proc -and -not $proc.HasExited -and -not $proc.WaitForExit(240000)) { try { $proc.Kill(); [void]$proc.WaitForExit(10000) } catch { } }
    $state = [IO.Path]::Combine($work, 'state.json')
    if ($runner -and [IO.File]::Exists($state) -and -not [IO.File]::ReadAllText($state).Contains('"cleaned":true')) {
      try { $again = & $start @($runner, 'clean', $work); if (-not $again.WaitForExit(180000)) { $again.Kill() } } catch { }
    }
    foreach ($turn in 1..10) {
      if ([IO.Directory]::Exists($work)) { try { [IO.Directory]::Delete($work, $true) } catch { [Threading.Thread]::Sleep(1000) } }
    }
    if ([IO.Directory]::Exists($work)) { # rd also removes read-only files
      try { $rd = New-Object Diagnostics.ProcessStartInfo; $rd.FileName = 'cmd.exe'; $rd.Arguments = '/d /c rd /s /q "' + $work + '"'; $rd.UseShellExecute = $false; $rd.CreateNoWindow = $true; [void][Diagnostics.Process]::Start($rd).WaitForExit(60000) } catch { }
    }
    & $say ''
    if ([IO.Directory]::Exists($work)) { & $say 'One thing is left. Restart the PC, then delete this folder:'; & $say "  $work" }
    else { & $say 'The test folder is deleted. Claude Code stays, if it was installed.' }
    if ($code -eq 0 -or $code -eq 1) { & $say 'Now take a photo of the table above, or copy it, and send it to Claude.' }
  }
  if ($alone -and $code -ne 0) { throw "the test ended with $code" }
}
