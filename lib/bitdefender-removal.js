'use strict';

/**
 * Builds the Windows PowerShell command used by Velt's Bitdefender remover.
 *
 * Safety model:
 * - The official Bitdefender uninstaller always runs first.
 * - Velt never bypasses Bitdefender tamper protection or an uninstall password.
 * - Leftover cleanup is limited to Bitdefender-named services, tasks, drivers,
 *   firewall rules, registry keys and exact "Bitdefender" folders.
 * - A restore point is attempted before removal and every step is logged.
 */
function buildBitdefenderRemovalCommand() {
  return String.raw`
$ErrorActionPreference = 'Continue'
$logDir = Join-Path $env:ProgramData 'Velt'
New-Item -ItemType Directory -Path $logDir -Force | Out-Null
$logFile = Join-Path $logDir ('bitdefender-removal-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.log')
function Write-VeltLog([string]$Message) {
  $line = '[' + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + '] ' + $Message
  Write-Output $line
  Add-Content -LiteralPath $logFile -Value $line -Encoding UTF8
}
function Test-VeltAdmin {
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $principal = New-Object Security.Principal.WindowsPrincipal($identity)
  return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}
if (-not (Test-VeltAdmin)) {
  Write-VeltLog 'ERROR: Administrator privileges are required. Restart Velt as Admin, then run Bitdefender removal again.'
  exit 1
}

$uninstallRoots = @(
  'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall',
  'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall',
  'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall'
)
function Get-BitdefenderProducts {
  $products = @()
  foreach ($root in $uninstallRoots) {
    if (-not (Test-Path $root)) { continue }
    foreach ($key in Get-ChildItem $root -ErrorAction SilentlyContinue) {
      $props = Get-ItemProperty $key.PSPath -ErrorAction SilentlyContinue
      if ($props.DisplayName -like '*Bitdefender*') {
        $products += [pscustomobject]@{
          Name = [string]$props.DisplayName
          UninstallString = [string]$props.UninstallString
          QuietUninstallString = [string]$props.QuietUninstallString
          RegistryPath = [string]$key.PSPath
        }
      }
    }
  }
  return $products
}
function Get-BitdefenderServices {
  return @(Get-CimInstance Win32_Service -ErrorAction SilentlyContinue | Where-Object {
    $_.Name -like '*Bitdefender*' -or $_.DisplayName -like '*Bitdefender*' -or $_.PathName -like '*\Bitdefender\*'
  })
}
function Get-BitdefenderFolders {
  $programFilesX86 = [Environment]::GetEnvironmentVariable('ProgramFiles(x86)')
  $folders = @(
    (Join-Path $env:ProgramFiles 'Bitdefender'),
    (Join-Path $programFilesX86 'Bitdefender'),
    (Join-Path $env:ProgramData 'Bitdefender')
  )
  $usersRoot = Join-Path $env:SystemDrive 'Users'
  if (Test-Path $usersRoot) {
    foreach ($profile in Get-ChildItem $usersRoot -Directory -ErrorAction SilentlyContinue) {
      $folders += Join-Path $profile.FullName 'AppData\Local\Bitdefender'
      $folders += Join-Path $profile.FullName 'AppData\Roaming\Bitdefender'
    }
  }
  return @($folders | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -Unique)
}

$products = @(Get-BitdefenderProducts)
$services = @(Get-BitdefenderServices)
$folders = @(Get-BitdefenderFolders)
if ($products.Count -eq 0 -and $services.Count -eq 0 -and $folders.Count -eq 0) {
  Write-VeltLog 'Bitdefender was not found. Nothing to remove.'
  exit 0
}
Write-VeltLog ('Detected Bitdefender products: ' + $products.Count + ', services: ' + $services.Count + ', folders: ' + $folders.Count)
Write-VeltLog ('Removal log: ' + $logFile)

try {
  Enable-ComputerRestore -Drive ($env:SystemDrive + '\') -ErrorAction SilentlyContinue
  Checkpoint-Computer -Description 'Velt before Bitdefender removal' -RestorePointType 'MODIFY_SETTINGS' -ErrorAction Stop
  Write-VeltLog 'System restore point created.'
} catch {
  Write-VeltLog ('WARNING: Could not create a restore point: ' + $_.Exception.Message)
}

$officialFailed = $false
foreach ($product in $products) {
  $command = if ($product.QuietUninstallString) { $product.QuietUninstallString } else { $product.UninstallString }
  if (-not $command) {
    Write-VeltLog ('WARNING: No official uninstall command found for ' + $product.Name)
    $officialFailed = $true
    continue
  }
  Write-VeltLog ('Running official uninstaller for ' + $product.Name + ' ...')
  Write-VeltLog 'If Bitdefender asks for a password or tamper-protection confirmation, complete it in the Bitdefender window. Velt does not bypass that protection.'
  try {
    if ($command -match '^\s*"?([^"]+\.exe)"?\s*(.*)$') {
      $exe = $Matches[1]
      $args = $Matches[2]
      $proc = Start-Process -FilePath $exe -ArgumentList $args -Wait -PassThru -ErrorAction Stop
      Write-VeltLog ('Official uninstaller exit code: ' + $proc.ExitCode)
      if ($proc.ExitCode -ne 0) { $officialFailed = $true }
    } elseif ($command -match 'MsiExec(?:\.exe)?\s+/[IX]\s*(\{[0-9A-Fa-f-]+\})') {
      $proc = Start-Process -FilePath 'msiexec.exe' -ArgumentList ('/x ' + $Matches[1] + ' /qn /norestart') -Wait -PassThru -ErrorAction Stop
      Write-VeltLog ('Official MSI uninstall exit code: ' + $proc.ExitCode)
      if ($proc.ExitCode -ne 0) { $officialFailed = $true }
    } else {
      Write-VeltLog ('WARNING: Unrecognized official uninstall command for ' + $product.Name + ': ' + $command)
      $officialFailed = $true
    }
  } catch {
    Write-VeltLog ('WARNING: Official uninstaller failed for ' + $product.Name + ': ' + $_.Exception.Message)
    $officialFailed = $true
  }
}

$remainingProducts = @(Get-BitdefenderProducts)
if ($officialFailed -and $remainingProducts.Count -gt 0) {
  Write-VeltLog 'STOP: Bitdefender is still registered after the official uninstaller.'
  Write-VeltLog 'Open Bitdefender, disable tamper protection / uninstall password protection if you set it, restart Windows, then run this Velt action again. Velt will not bypass Bitdefender self-protection.'
  exit 2
}

Write-VeltLog 'Cleaning Bitdefender leftovers...'
foreach ($proc in @(Get-Process -ErrorAction SilentlyContinue | Where-Object {
  $_.ProcessName -like '*Bitdefender*' -or $_.Path -like '*\Bitdefender\*'
})) {
  try {
    Write-VeltLog ('Stopping process ' + $proc.ProcessName + ' (' + $proc.Id + ')')
    Stop-Process -Id $proc.Id -Force -ErrorAction Stop
  } catch { Write-VeltLog ('WARNING: Could not stop process ' + $proc.ProcessName + ': ' + $_.Exception.Message) }
}

foreach ($service in @(Get-BitdefenderServices)) {
  try {
    Write-VeltLog ('Stopping and deleting service ' + $service.Name)
    Stop-Service -Name $service.Name -Force -ErrorAction SilentlyContinue
    & sc.exe delete $service.Name | Out-Null
  } catch { Write-VeltLog ('WARNING: Service cleanup failed for ' + $service.Name + ': ' + $_.Exception.Message) }
}

foreach ($task in @(Get-ScheduledTask -ErrorAction SilentlyContinue | Where-Object {
  $_.TaskName -like '*Bitdefender*' -or $_.TaskPath -like '*Bitdefender*' -or
  (@($_.Actions | ForEach-Object { $_.Execute }) -join ' ') -like '*\Bitdefender\*'
})) {
  try {
    Write-VeltLog ('Deleting scheduled task ' + $task.TaskPath + $task.TaskName)
    Unregister-ScheduledTask -TaskName $task.TaskName -TaskPath $task.TaskPath -Confirm:$false -ErrorAction Stop
  } catch { Write-VeltLog ('WARNING: Scheduled task cleanup failed: ' + $_.Exception.Message) }
}

foreach ($driver in @(Get-CimInstance Win32_SystemDriver -ErrorAction SilentlyContinue | Where-Object {
  $_.Name -like '*Bitdefender*' -or $_.DisplayName -like '*Bitdefender*' -or $_.PathName -like '*\Bitdefender\*'
})) {
  try {
    Write-VeltLog ('Stopping and deleting driver service ' + $driver.Name)
    & sc.exe stop $driver.Name | Out-Null
    & sc.exe delete $driver.Name | Out-Null
  } catch { Write-VeltLog ('WARNING: Driver cleanup failed for ' + $driver.Name + ': ' + $_.Exception.Message) }
}

foreach ($binding in @(Get-NetAdapterBinding -ErrorAction SilentlyContinue | Where-Object {
  $_.DisplayName -like '*Bitdefender*' -or $_.ComponentID -like '*bitdefender*'
})) {
  try {
    Write-VeltLog ('Disabling network binding ' + $binding.DisplayName + ' on ' + $binding.Name)
    Disable-NetAdapterBinding -Name $binding.Name -ComponentID $binding.ComponentID -ErrorAction Stop
  } catch { Write-VeltLog ('WARNING: Network binding cleanup failed: ' + $_.Exception.Message) }
}

foreach ($rule in @(Get-NetFirewallRule -ErrorAction SilentlyContinue | Where-Object {
  $_.DisplayName -like '*Bitdefender*' -or $_.Group -like '*Bitdefender*'
})) {
  try {
    Write-VeltLog ('Deleting firewall rule ' + $rule.DisplayName)
    Remove-NetFirewallRule -Name $rule.Name -ErrorAction Stop
  } catch { Write-VeltLog ('WARNING: Firewall rule cleanup failed: ' + $_.Exception.Message) }
}

$registryKeys = @(
  'HKLM:\SOFTWARE\Bitdefender',
  'HKLM:\SOFTWARE\WOW6432Node\Bitdefender',
  'HKCU:\SOFTWARE\Bitdefender'
)
foreach ($product in @(Get-BitdefenderProducts)) { $registryKeys += $product.RegistryPath }
foreach ($key in @($registryKeys | Select-Object -Unique)) {
  if (Test-Path $key) {
    try {
      Write-VeltLog ('Deleting registry key ' + $key)
      Remove-Item -LiteralPath $key -Recurse -Force -ErrorAction Stop
    } catch { Write-VeltLog ('WARNING: Registry cleanup failed for ' + $key + ': ' + $_.Exception.Message) }
  }
}
foreach ($runKey in @(
  'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run',
  'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Run',
  'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run'
)) {
  if (-not (Test-Path $runKey)) { continue }
  $values = Get-ItemProperty $runKey -ErrorAction SilentlyContinue
  foreach ($prop in $values.PSObject.Properties) {
    if ($prop.Name -like 'PS*' ) { continue }
    if ([string]$prop.Value -like '*\Bitdefender\*') {
      try {
        Write-VeltLog ('Deleting startup entry ' + $prop.Name)
        Remove-ItemProperty -Path $runKey -Name $prop.Name -Force -ErrorAction Stop
      } catch { Write-VeltLog ('WARNING: Startup entry cleanup failed: ' + $_.Exception.Message) }
    }
  }
}

foreach ($folder in @(Get-BitdefenderFolders)) {
  $resolved = [IO.Path]::GetFullPath($folder)
  if ([IO.Path]::GetFileName($resolved.TrimEnd('\')) -ne 'Bitdefender') {
    Write-VeltLog ('SKIP unsafe folder path: ' + $resolved)
    continue
  }
  try {
    Write-VeltLog ('Deleting folder ' + $resolved)
    Remove-Item -LiteralPath $resolved -Recurse -Force -ErrorAction Stop
  } catch { Write-VeltLog ('WARNING: Folder cleanup failed for ' + $resolved + ': ' + $_.Exception.Message) }
}

try {
  Start-Service -Name 'WinDefend' -ErrorAction SilentlyContinue
  Set-MpPreference -DisableRealtimeMonitoring $false -ErrorAction SilentlyContinue
  $defender = Get-MpComputerStatus -ErrorAction Stop
  Write-VeltLog ('Windows Defender antivirus enabled: ' + $defender.AntivirusEnabled + '; real-time protection: ' + $defender.RealTimeProtectionEnabled)
} catch {
  Write-VeltLog ('WARNING: Could not verify Windows Defender status: ' + $_.Exception.Message)
}

$leftProducts = @(Get-BitdefenderProducts)
$leftServices = @(Get-BitdefenderServices)
$leftFolders = @(Get-BitdefenderFolders)
if ($leftProducts.Count -gt 0 -or $leftServices.Count -gt 0 -or $leftFolders.Count -gt 0) {
  Write-VeltLog ('RESTART REQUIRED: Bitdefender remnants remain (products: ' + $leftProducts.Count + ', services: ' + $leftServices.Count + ', folders: ' + $leftFolders.Count + '). Restart Windows, then run this Velt action again to finish cleanup.')
  exit 3
}
Write-VeltLog 'Bitdefender removal complete. Restart Windows to unload any remaining drivers and confirm Windows Defender is active.'
exit 0
`.trim();
}

module.exports = { buildBitdefenderRemovalCommand };
