[CmdletBinding()]
param(
    [string]$InputDir,
    [string]$InputFile,
    [string]$OutputDir,
    [ValidateRange(1,4)][int]$Scale = 2,
    [ValidateRange(5,150)][int]$Tolerance = 48,
    [ValidateRange(0,200)][int]$Sharpen = 85,
    [ValidateSet('Fast','Balanced','Ultra','Pixel-Art')][string]$Profile = 'Balanced',
    [ValidateSet('AnimeSharp','UltraSharp')][string]$Model = 'AnimeSharp',
    [ValidateSet(1,2,4)][int]$Interpolation = 1,
    [ValidateRange(0,128)][int]$Padding = 16,
    [ValidateSet(256,512,1024,2048,4096,8192)][int]$AtlasSize = 4096,
    [ValidateSet('PNG','WebP')][string]$RuntimeFormat = 'PNG',
    [ValidateSet('Profile','On','Off')][string]$Temporal = 'Profile',
    [ValidateRange(0,100)][int]$Denoise,
    [ValidateRange(0,100)][int]$Despill,
    [ValidateRange(0,100)][int]$Antialias,
    [ValidateRange(0,1)][double]$MaxBackgroundLeak,
    [string]$Target,
    [string]$Background,
    [string]$RifeExe,
    [string]$RifeModel,
    [ValidateSet('CPU','GPU')][string]$RifeDevice = 'CPU',
    [switch]$NoQA,
    [switch]$Magenta,
    [switch]$AI,
    [ValidateSet('Auto','CPU','GPU')][string]$Device = 'CPU',
    [switch]$NoOpen
)
$ErrorActionPreference = 'Stop'
if ($InputFile -and $InputDir) { throw 'Choose either -InputFile or -InputDir.' }
if (!$InputFile -and !$InputDir) { $InputDir = Join-Path (Split-Path -Parent $PSScriptRoot) 'asset gif' }
if (!$OutputDir) { $OutputDir = Join-Path $PSScriptRoot 'output' }
$source = Get-Item -LiteralPath $(if ($InputFile) { $InputFile } else { $InputDir })
$inputRoot = $source.FullName.TrimEnd('\') + '\'
$outputRoot = [IO.Path]::GetFullPath($OutputDir).TrimEnd('\') + '\'
if ($InputFile) {
    if ($source.PSIsContainer -or $source.Extension -ine '.gif') { throw '-InputFile must point to a GIF.' }
    $inputRoot = $source.DirectoryName.TrimEnd('\') + '\'
    $files = @($source)
} else {
    if (!$source.PSIsContainer) { throw '-InputDir must point to a folder.' }
    if ($outputRoot.StartsWith($inputRoot, [StringComparison]::OrdinalIgnoreCase)) {
        throw 'Choose an output folder outside the source folder.'
    }
    $files = @(Get-ChildItem -LiteralPath $inputRoot -Filter '*.gif' -File -Recurse | Sort-Object FullName)
}
if (!$files.Count) { throw 'No GIF files found.' }
$run = Join-Path $outputRoot ((Get-Date -Format 'yyyyMMdd_HHmmss') + '_' + [guid]::NewGuid().ToString('N').Substring(0,6))
$failed = 0
$review = 0

$v2Options = @('Device','Profile','Model','Interpolation','Padding','AtlasSize','RuntimeFormat','Temporal','Denoise','Despill',
    'Antialias','MaxBackgroundLeak','Target','Background','RifeExe','RifeModel','RifeDevice','NoQA')
$explicitV2 = @($v2Options | Where-Object { $PSBoundParameters.ContainsKey($_) })
if ($AI -or $explicitV2.Count) {
    [void](New-Item -Force -ItemType Directory -Path $run)
    $rows = @($files | ForEach-Object {
        $relative = $_.FullName.Substring($inputRoot.Length)
        @{
            Source = $_.FullName
            Name   = $relative
            Target = (Join-Path $run ([IO.Path]::ChangeExtension($relative, $null)))
        }
    })
    $manifest = Join-Path $run '_batch_manifest.json'
    [IO.File]::WriteAllText($manifest, (ConvertTo-Json -InputObject $rows -Depth 3), [Text.UTF8Encoding]::new($false))
    $processed = 0
    $parameters = @{ Device=$Device; Tolerance=$Tolerance; AutoColor=(-not $Magenta); NoOpen=$true }
    foreach ($name in ($explicitV2 + @('Scale','Sharpen'))) {
        if ($PSBoundParameters.ContainsKey($name)) { $parameters[$name] = $PSBoundParameters[$name] }
    }
    try {
        & (Join-Path $PSScriptRoot 'Process-AI.ps1') -BatchManifest $manifest @parameters | ForEach-Object {
            $line = [string]$_
            if ($line -match '^FILE_DONE \| (\d+)/\d+ \| (OK|WARN|ERR) \|') {
                $processed = [int]$Matches[1]
                if ($Matches[2] -eq 'ERR') { $failed++ }
                if ($Matches[2] -eq 'WARN') { $review++ }
            }
            Write-Host $line
        }
    } catch {
        if ($processed -lt $files.Count) {
            $failed += $files.Count - $processed
            Write-Warning $_.Exception.Message
        }
    } finally {
        Remove-Item -LiteralPath $manifest -Force -ErrorAction SilentlyContinue
    }
} else {
    $processor = Join-Path $PSScriptRoot 'Untitled1.ps1'
    for ($i = 0; $i -lt $files.Count; $i++) {
        $file = $files[$i]
        $relative = $files[$i].FullName.Substring($inputRoot.Length)
        $target = Join-Path $run ([IO.Path]::ChangeExtension($relative, $null))
        Write-Host "[$($i+1)/$($files.Count)] $relative"
        try {
            & $processor -InputFile $file.FullName -OutputDir $target -Scale $Scale -Tolerance $Tolerance -Sharpen $Sharpen -AutoColor:(-not $Magenta) -NoOpen
        } catch {
            $failed++
            Write-Warning ($relative + ': ' + $_.Exception.Message)
        }
    }
}

Write-Host "Finished: $($files.Count - $failed - $review) succeeded, $review exported for review, $failed failed."
Write-Host "Output: $run"
if (!$NoOpen -and (Test-Path -LiteralPath $run)) { Invoke-Item -LiteralPath $run }
if ($failed) { exit 1 }
