[CmdletBinding()]
param(
    [string]$InputDir,
    [string]$OutputDir,
    [ValidateRange(1,4)][int]$Scale = 2,
    [ValidateRange(5,150)][int]$Tolerance = 48,
    [ValidateRange(0,200)][int]$Sharpen = 85,
    [switch]$Magenta, [switch]$AI,
    [switch]$NoOpen
)
$ErrorActionPreference = 'Stop'
if (!$InputDir) { $InputDir = Join-Path (Split-Path -Parent $PSScriptRoot) 'asset gif' }
if (!$OutputDir) { $OutputDir = Join-Path $PSScriptRoot 'output' }
$inputRoot = (Get-Item -LiteralPath $InputDir).FullName.TrimEnd('\') + '\'
$outputRoot = [IO.Path]::GetFullPath($OutputDir).TrimEnd('\') + '\'
if ($outputRoot.StartsWith($inputRoot, [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Choose an output folder outside the source folder.'
}
$files = @(Get-ChildItem -LiteralPath $inputRoot -Filter '*.gif' -File -Recurse | Sort-Object FullName)
if (!$files.Count) { throw 'No GIF files found.' }
$run = Join-Path $outputRoot ((Get-Date -Format 'yyyyMMdd_HHmmss') + '_' + [guid]::NewGuid().ToString('N').Substring(0,6))
$processor = Join-Path $PSScriptRoot $(if ($AI) {'Process-AI.ps1'} else {'Untitled1.ps1'})
$failed = 0
for ($i = 0; $i -lt $files.Count; $i++) {
    $file = $files[$i]
    $relative = $file.FullName.Substring($inputRoot.Length)
    $target = Join-Path $run ([IO.Path]::ChangeExtension($relative, $null))
    Write-Host "[$($i+1)/$($files.Count)] $relative"
    try {
        & $processor -InputFile $file.FullName -OutputDir $target -Scale $Scale -Tolerance $Tolerance -Sharpen $Sharpen -AutoColor:(-not $Magenta) -NoOpen
    } catch {
        $failed++
        Write-Warning ($relative + ': ' + $_.Exception.Message)
    }
}
Write-Host "Finished: $($files.Count - $failed) succeeded, $failed failed."
Write-Host "Output: $run"
if (!$NoOpen -and (Test-Path -LiteralPath $run)) { Invoke-Item -LiteralPath $run }
if ($failed) { exit 1 }
