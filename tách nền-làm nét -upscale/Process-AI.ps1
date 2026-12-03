param(
    [string]$InputFile, [string]$OutputDir, [int]$Scale=2, [int]$Tolerance=48,
    [int]$Sharpen=85, [switch]$AutoColor, [switch]$NoOpen
)
$ErrorActionPreference='Stop'
$cache=Join-Path $env:LOCALAPPDATA 'ZoomBurstAI'
$python=Join-Path $cache 'env\Scripts\python.exe'
$setup=Join-Path $cache 'ready-v1'
if (!(Test-Path -LiteralPath $setup)) {
    Write-Output 'Setup | Python, PyMatting and ONNX models (first run)'
    [void](New-Item -Force -ItemType Directory $cache)
    $uv=Join-Path $cache 'uv.exe'
    if (!(Test-Path $uv)) {
        $zip=Join-Path $cache 'uv.zip'
        & curl.exe -fsSL --retry 2 https://github.com/astral-sh/uv/releases/latest/download/uv-x86_64-pc-windows-msvc.zip -o $zip
        if ($LASTEXITCODE) {throw 'Cannot download uv'}
        Expand-Archive -Force $zip $cache
    }
    if (!(Test-Path $python)) {
        & $uv venv --python 3.11 (Join-Path $cache 'env')
        if ($LASTEXITCODE) {throw 'Cannot initialize Python'}
    }
    & $uv pip install --python $python pillow==13.0.0 numpy==2.4.6 opencv-python-headless==5.1.0.95 pymatting==1.1.16 onnxruntime==1.32.0
    if ($LASTEXITCODE) {throw 'Cannot install AI dependencies'}
    foreach ($model in @(
        @{file='isnet.onnx';url='https://huggingface.co/jellybox/isnet-anime/resolve/main/isnet-anime_1024.onnx';hash='f15622d853e8260172812b657053460e20806f04b9e05147d49af7bed31a6e99'},
        @{file='sr.onnx';url='https://huggingface.co/Heliosoph/realesrgan-onnx/resolve/main/realesr-general-x4v3.onnx';hash='09b757accd747d7e423c1d352b3e8f23e77cc5742d04bae958d4eb8082b76fa4'}
    )) {
        $path=Join-Path $cache $model.file
        if ((Test-Path $path) -and (Get-FileHash $path).Hash -eq $model.hash) {continue}
        Write-Output ("Setup | "+$model.file)
        & curl.exe -fsSL --retry 2 $model.url -o ($path+'.part')
        if ($LASTEXITCODE -or (Get-FileHash ($path+'.part')).Hash -ne $model.hash) {throw "Model download failed: $path"}
        Move-Item -Force -LiteralPath ($path+'.part') -Destination $path
    }
    [IO.File]::WriteAllText($setup,'ok')
}
$env:NUMBA_NUM_THREADS='4'
Write-Output 'Loading PyMatting and ONNX CPU runtime...'
$extra=@()
if (!$AutoColor) {$extra+='--magenta'}
& $python -u (Join-Path $PSScriptRoot 'ai_pipeline.py') $InputFile $OutputDir $cache --scale $Scale --tolerance $Tolerance --sharpen $Sharpen @extra
if ($LASTEXITCODE) {
    $errorLog=Join-Path $OutputDir 'error.log'
    if (Test-Path -LiteralPath $errorLog) {
        $reason=Get-Content -LiteralPath $errorLog -Encoding UTF8 -Tail 1
        throw "$reason ($errorLog)"
    }
    throw "AI processing failed ($LASTEXITCODE). $OutputDir"
}

