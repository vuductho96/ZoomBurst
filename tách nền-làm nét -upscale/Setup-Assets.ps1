[CmdletBinding()]
param(
    [ValidateSet('GPU','CPU')][string]$Device = 'GPU',
    [string]$VerifyGif
)
$ErrorActionPreference = 'Stop'
$venv = Join-Path $PSScriptRoot '.venv'
$python = Join-Path $venv 'Scripts\python.exe'
function Invoke-Checked($program, [string[]]$arguments) {
    & $program @arguments
    if ($LASTEXITCODE -ne 0) { throw "$program exited with code $LASTEXITCODE" }
}
if (!(Test-Path -LiteralPath $python -PathType Leaf)) {
    $py = Get-Command py.exe -ErrorAction SilentlyContinue
    $systemPython = Get-Command python.exe -ErrorAction SilentlyContinue
    if ($py -and ((& $py.Source -0p | Out-String) -match '(?:-V:|-)(?:PythonCore/)?3\.12\b')) {
        Invoke-Checked $py.Source @('-3.12','-m','venv',$venv)
    }
    if (!(Test-Path -LiteralPath $python -PathType Leaf)) {
        if (!$systemPython) { throw 'Install 64-bit Python 3.12 and run Setup-Assets.ps1 again.' }
        Invoke-Checked $systemPython.Source @('-c','import struct, sys; assert (3,11) <= sys.version_info[:2] <= (3,13) and struct.calcsize("P")==8, "Use 64-bit Python 3.11–3.13"')
        Invoke-Checked $systemPython.Source @('-m','venv',$venv)
    }
}
$runtime = if ($Device -eq 'GPU') { 'onnxruntime-directml' } else { 'onnxruntime' }
$otherRuntime = if ($Device -eq 'GPU') { 'onnxruntime' } else { 'onnxruntime-directml' }
& $python -m pip show $otherRuntime *> $null
if ($LASTEXITCODE -eq 0) { Invoke-Checked $python @('-m','pip','uninstall','-y',$otherRuntime) }
Invoke-Checked $python @('-m','pip','install','torch==2.9.1','--index-url','https://download.pytorch.org/whl/cpu')
Invoke-Checked $python @('-m','pip','install','--force-reinstall','--no-deps',("$runtime==1.24.4"))
Invoke-Checked $python @('-m','pip','install',("$runtime==1.24.4"),'opencv-python>=4.10,<6',
    'numpy>=1.26,<3','pillow>=11,<13','huggingface-hub>=0.26,<2')
Invoke-Checked $python @('-m','pip','check')
Invoke-Checked $python @('-c','import sys, cv2, PIL, torch, onnxruntime as ort; print(sys.version, ort.__version__, ort.get_available_providers()); assert sys.argv[1] != "GPU" or "DmlExecutionProvider" in ort.get_available_providers()',$Device)
if ($VerifyGif) {
    $destination = Join-Path $PSScriptRoot ('output\Setup-' + [guid]::NewGuid().ToString('N').Substring(0,8))
    & (Join-Path $PSScriptRoot 'Process-AI.ps1') -InputFile $VerifyGif -OutputDir $destination -Device $Device -AutoColor -NoOpen
    Write-Host "Verification output: $destination"
}
