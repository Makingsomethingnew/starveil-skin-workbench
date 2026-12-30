$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$csc = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path $csc)) {
  throw "Could not find .NET Framework 4.x C# compiler at: $csc"
}

$refRoot = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319"
$wpfRoot = Join-Path $refRoot "WPF"
$src = Join-Path $root "native\StarveilBootOverlay.cs"
$manifest = Join-Path $root "native\StarveilBootOverlay.manifest"
$outExe = Join-Path $root "native\StarveilBootOverlay.exe"

$args = @(
  "/nologo",
  "/target:winexe",
  "/platform:x64",
  "/optimize+",
  "/win32manifest:$manifest",
  "/out:$outExe",
  "/r:$wpfRoot\PresentationFramework.dll",
  "/r:$wpfRoot\PresentationCore.dll",
  "/r:$wpfRoot\WindowsBase.dll",
  "/r:$refRoot\System.Xaml.dll",
  "/r:$refRoot\System.Windows.Forms.dll",
  "/r:$refRoot\System.Drawing.dll",
  "/r:$refRoot\System.Web.Extensions.dll",
  $src
)

& $csc @args
if ($LASTEXITCODE -ne 0 -or -not (Test-Path $outExe)) {
  throw "csc.exe failed with exit code $LASTEXITCODE"
}
$sizeKB = [math]::Round((Get-Item $outExe).Length / 1KB, 1)
Write-Host "Built native overlay executable: $outExe ($sizeKB KB)"
