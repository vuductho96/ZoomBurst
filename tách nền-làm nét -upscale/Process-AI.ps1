param(
    [string]$InputFile,
    [string]$OutputDir,
    [string]$BatchManifest,
    [string]$CacheDir,
    [string]$CancelFile,
    [string]$PauseFile,
    [ValidateSet('Auto','CPU','GPU')][string]$Device = 'CPU',
    [ValidateSet('Fast','Balanced','Ultra','Pixel-Art')][string]$Profile = 'Balanced',
    [ValidateSet('AnimeSharp','UltraSharp')][string]$Model = 'AnimeSharp',
    [ValidateSet(1,2,4)][int]$Interpolation = 1,
    [ValidateRange(0,4)][int]$Scale = 0,
    [ValidateRange(5,150)][int]$Tolerance = 48,
    [ValidateRange(-1,200)][int]$Sharpen = -1,
    [ValidateRange(-1,100)][int]$Denoise = -1,
    [ValidateRange(0,100)][int]$Despill = 100,
    [ValidateRange(-1,100)][int]$Antialias = -1,
    [ValidateRange(0,128)][int]$Padding = 16,
    [ValidateSet(256,512,1024,2048,4096,8192)][int]$AtlasSize = 4096,
    [ValidateSet('PNG','WebP')][string]$RuntimeFormat = 'PNG',
    [ValidateSet('Profile','On','Off')][string]$Temporal = 'Profile',
    [ValidateRange(0,1)][double]$MaxBackgroundLeak,
    [string]$Target,
    [string]$Background,
    [string]$RifeExe,
    [string]$RifeModel,
    [ValidateSet('CPU','GPU')][string]$RifeDevice = 'CPU',
    [switch]$NoQA,
    [switch]$AutoColor,
    [switch]$NoOpen
)
$ErrorActionPreference = 'Stop'

if (!$CacheDir) {
    $CacheDir = Join-Path $PSScriptRoot 'models'
}
function Resolve-AiPython {
    $candidates = @()
    $localVenv = Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
    if (Test-Path -LiteralPath $localVenv) { $candidates += $localVenv }
    $cmd = Get-Command python -ErrorAction SilentlyContinue
    if ($cmd) { $candidates += $cmd.Source }
    $appEnv = Join-Path $env:LOCALAPPDATA 'ZoomBurstAI\env\Scripts\python.exe'
    if (Test-Path -LiteralPath $appEnv) { $candidates += $appEnv }

    $fallback = $null
    $ErrorActionPreference = 'Continue'
    foreach ($py in ($candidates | Select-Object -Unique)) {
        $probe = & $py -c "import sys, torch, onnxruntime as ort, cv2, PIL; print('gpu' if sys.argv[1] != 'CPU' and 'DmlExecutionProvider' in ort.get_available_providers() else 'cpu')" $Device 2>$null
        if ($LASTEXITCODE -ne 0) { continue }
        if ($Device -eq 'CPU' -or $probe -contains 'gpu') { return $py }
        if (!$fallback) { $fallback = $py }
    }
    if ($fallback -and $Device -ne 'GPU') { return $fallback }
    if ($fallback) { throw 'GPU mode requires ONNX Runtime DirectML (onnxruntime-directml). Choose CPU or Auto.' }
    throw 'Python AI dependencies are missing. See README.md for installation.'
}

$python = Resolve-AiPython
$pipeline = Join-Path $PSScriptRoot 'ai_pipeline.py'
$extra = @('--device', $Device.ToLowerInvariant(), '--cache-dir', $CacheDir,
    '--profile', $Profile.ToLowerInvariant(), '--model', $Model.ToLowerInvariant(), '--interpolation', $Interpolation,
    '--tolerance', $Tolerance, '--despill', $Despill, '--padding', $Padding, '--atlas-size', $AtlasSize,
    '--runtime-format', $RuntimeFormat.ToLowerInvariant())
if ($Scale) { $extra += @('--scale', $Scale) }
if ($Sharpen -ge 0) { $extra += @('--sharpen', $Sharpen) }
if ($Denoise -ge 0) { $extra += @('--denoise', $Denoise) }
if ($Antialias -ge 0) { $extra += @('--antialias', $Antialias) }
if ($Target) { $extra += @('--target', $Target) }
if ($Background) { $extra += @('--background', $Background) }
if ($RifeExe) { $extra += @('--rife-exe', $RifeExe) }
if ($RifeModel) { $extra += @('--rife-model', $RifeModel) }
if ($RifeDevice -eq 'GPU') { $extra += @('--rife-device', 'gpu') }
if ($Temporal -eq 'On') { $extra += '--temporal' }
if ($Temporal -eq 'Off') { $extra += '--no-temporal' }
if ($NoQA) { $extra += '--no-qa' }
if ($PSBoundParameters.ContainsKey('MaxBackgroundLeak')) {
    $extra += @('--max-background-leak', $MaxBackgroundLeak.ToString([Globalization.CultureInfo]::InvariantCulture))
}
if ($CancelFile) { $extra += @('--cancel-file', $CancelFile) }
if ($PauseFile) { $extra += @('--pause-file', $PauseFile) }
if (!$AutoColor -and !$Background) { $extra += '--magenta' }

Write-Output "Setup | Loading AI models ($Device)..."
if ($BatchManifest) {
    $inputArgs = @('--batch', $BatchManifest)
} else {
    if (!$InputFile -or !$OutputDir) { throw 'Provide -InputFile and -OutputDir, or -BatchManifest.' }
    $inputArgs = @($InputFile, $OutputDir)
}
$ErrorActionPreference = 'Continue'
$lastError = $null
& $python -u $pipeline @inputArgs @extra 2>&1 | ForEach-Object {
    if ($_ -is [Management.Automation.ErrorRecord]) { $lastError = [string]$_ }
    Write-Output ([string]$_)
}
$code = $LASTEXITCODE
$ErrorActionPreference = 'Stop'
if ($code -and !($code -eq 130 -and $CancelFile -and (Test-Path -LiteralPath $CancelFile))) {
    if ($lastError) { throw $lastError }
    throw "AI processing exited with code $code. See the processing log for details."
}
