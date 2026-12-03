# GIF Sprite CPU V3 - Magenta Studio - Windows PowerShell 5.1
param(
    [string]$InputFile,
    [string]$InputFolder,
    [string]$OutputDir,
    [ValidateRange(5,150)][int]$Tolerance=48,
    [ValidateRange(1,60)][int]$Softness=18,
    [ValidateRange(1,4)][int]$Scale=2,
    [ValidateRange(0,200)][int]$Sharpen=85,
    [ValidateRange(0,100)][int]$Denoise=25,
    [ValidateRange(0,80)][int]$HoleTolerance=24,
    [ValidateRange(1,10000)][int]$MinFragmentArea=8,
    [ValidateRange(0,1000)][int]$NearFragment=18,
    [ValidateRange(1,5)][int]$EdgeRadius=3,
    [ValidateRange(0,100)][int]$Padding=12,
    [switch]$AutoColor,
    [switch]$KeepFragments,
    [switch]$KeepShadow,
    [ValidateRange(0,100)][int]$TrimBottom=0,
    [switch]$CheckOnly,
    [switch]$NoOpen
)
$ErrorActionPreference = 'Stop'
if ($PSCommandPath) {
    if ((Get-Content -LiteralPath $PSCommandPath -Tail 1) -ne '# END GIF_SPRITE_CPU_V3') { throw 'Incomplete script. Extract the original ZIP.' }
}
if ($PSVersionTable.PSEdition -ne 'Desktop') { throw 'Use Windows PowerShell 5.1 (powershell.exe), not pwsh.' }
Add-Type -AssemblyName System.Drawing
if (-not ('SpriteCPU_V4' -as [type])) { Add-Type -ReferencedAssemblies 'System.Drawing.dll' -Path (Join-Path $PSScriptRoot 'SpriteCPU.cs') }
if ($CheckOnly) { Write-Host 'OK: PowerShell parsed and C# compiled successfully.' -ForegroundColor Green; return }
if ($InputFolder) {
    if ($InputFile) { throw 'Use InputFile or InputFolder, not both.' }
    $files = @(Get-ChildItem -LiteralPath $InputFolder -File | Where-Object { $_.Extension -in '.gif','.png','.jpg','.jpeg','.bmp' })
    if (!$files.Count) { throw 'No supported image files found.' }
    $pass = @{Tolerance=$Tolerance;Softness=$Softness;Scale=$Scale;Sharpen=$Sharpen;Denoise=$Denoise;HoleTolerance=$HoleTolerance;MinFragmentArea=$MinFragmentArea;NearFragment=$NearFragment;EdgeRadius=$EdgeRadius;Padding=$Padding;AutoColor=[bool]$AutoColor;KeepFragments=[bool]$KeepFragments;KeepShadow=[bool]$KeepShadow;TrimBottom=$TrimBottom;NoOpen=$true}
    $failed=0
    foreach ($item in $files) {
        $child = $pass.Clone(); $child.InputFile = $item.FullName
        if ($OutputDir) { $child.OutputDir = Join-Path $OutputDir ($item.Name+'_sprites_v3_'+[Guid]::NewGuid().ToString('N').Substring(0,8)) }
        try { & $PSCommandPath @child } catch { $failed++; Write-Warning ($item.Name+': '+$_.Exception.Message) }
    }
    Write-Host "Batch finished: $($files.Count-$failed) succeeded, $failed failed."
    return
}
Add-Type -AssemblyName System.Windows.Forms
if (!$InputFile) {
 $dialog=New-Object System.Windows.Forms.OpenFileDialog
 $dialog.Filter='GIF files (*.gif)|*.gif|Images (*.png;*.jpg)|*.png;*.jpg|All files (*.*)|*.*'
 if ($dialog.ShowDialog() -ne 'OK') { return }; $InputFile=$dialog.FileName
}
$InputFile=(Resolve-Path -LiteralPath $InputFile).Path
if (!$OutputDir) { $OutputDir=Join-Path ([IO.Path]::GetDirectoryName($InputFile)) (([IO.Path]::GetFileNameWithoutExtension($InputFile))+'_sprites_v3_'+(Get-Date -Format 'yyyyMMdd_HHmmss')) }
$OutputDir = [IO.Path]::GetFullPath($OutputDir)
if (Test-Path -LiteralPath (Join-Path $OutputDir 'frames')) {
    throw 'Output frames directory already exists. Choose a new OutputDir to avoid stale frames.'
}
$img=[System.Drawing.Image]::FromFile($InputFile)
$frames=New-Object 'System.Collections.Generic.List[System.Drawing.Bitmap]'
$meta=@(); $crop=[System.Drawing.Rectangle]::Empty
try {
 $dim=[System.Drawing.Imaging.FrameDimension]::new($img.FrameDimensionsList[0]); $count=$img.GetFrameCount($dim)
 $delays=$null; try { $delays=$img.GetPropertyItem(0x5100).Value } catch {}
 for($i=0;$i -lt $count;$i++){
  [void]$img.SelectActiveFrame($dim,$i)
  $b=[System.Drawing.Bitmap]::new($img.Width,$img.Height,[System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g=[System.Drawing.Graphics]::FromImage($b); try {$g.DrawImage($img,0,0,$img.Width,$img.Height)} finally {$g.Dispose()}
  try {$f=[SpriteCPU_V4]::Key($b,$Tolerance,$Softness,$HoleTolerance,[bool]$KeepFragments,[bool]$KeepShadow,$TrimBottom,$MinFragmentArea,$NearFragment,$EdgeRadius,(-not $AutoColor))} finally {$b.Dispose()}; $frames.Add($f)
  $r=[SpriteCPU_V4]::Bounds($f); if(!$r.IsEmpty){if($crop.IsEmpty){$crop=$r}else{$crop=[System.Drawing.Rectangle]::Union($crop,$r)}}
  $ms=100; if($delays -and $delays.Length -ge 4*($i+1)){$ms=[Math]::Max(10,10*[BitConverter]::ToInt32($delays,4*$i))}
  $meta+=@{file=('frames/frame_{0:D4}.png' -f ($i+1));durationMs=$ms}
  Write-Progress -Activity 'Extract and remove background' -PercentComplete (100*($i+1)/$count)
 }
 if($crop.IsEmpty){throw 'All frames are empty. Reduce Tolerance.'}; $pivotX=($crop.Left+$crop.Right)/2.0; $pivotY=$crop.Bottom; $crop.Inflate($Padding,$Padding);$crop=[System.Drawing.Rectangle]::Intersect($crop,[System.Drawing.Rectangle]::new(0,0,$img.Width,$img.Height))
 [void](New-Item -ItemType Directory -Force -Path (Join-Path $OutputDir 'frames'))
 for($i=0;$i -lt $count;$i++){ $out=[SpriteCPU_V4]::Finish($frames[$i],$crop,$Scale,$Sharpen,$Denoise);try{$out.Save((Join-Path $OutputDir $meta[$i].file),[System.Drawing.Imaging.ImageFormat]::Png)}finally{$out.Dispose()};Write-Progress -Activity 'Sharpen and export' -PercentComplete (100*($i+1)/$count) }
 @{frameCount=$count;width=($crop.Width*$Scale);height=($crop.Height*$Scale);sourceCrop=@{x=$crop.X;y=$crop.Y;width=$crop.Width;height=$crop.Height};pivot=@{x=($pivotX-$crop.X)*$Scale;y=($pivotY-$crop.Y)*$Scale};sourceSize=@{width=$img.Width;height=$img.Height};frames=@($meta)}|ConvertTo-Json -Depth 5|Set-Content -Encoding UTF8 (Join-Path $OutputDir 'animation.json')
 $json=ConvertTo-Json -InputObject ([object[]]$meta) -Depth 4 -Compress
 $html = '<!doctype html><meta charset="utf-8"><title>Sprite preview</title><style>body{background:#17181c;color:#eee;font:16px system-ui;text-align:center}button,select,input{margin:6px;padding:7px}#stage{margin:12px auto;max-width:90vw;width:max-content;background:repeating-conic-gradient(#777 0% 25%,#aaa 0% 50%) 0/24px 24px}img{display:block;max-width:90vw;max-height:65vh;object-fit:contain}</style><h2>Sprite QA — __COUNT__ frames</h2><button id="play">Pause</button><select id="bg"><option value="">Checkerboard</option><option value="#fff">White</option><option value="#111">Black</option><option value="#00b34e">Green</option></select><select id="speed"><option value="1">1x</option><option value="0.5">0.5x</option><option value="2">2x</option></select><div id="stage"><img id="sprite"></div><input id="seek" type="range" min="0" value="0"><span id="label"></span><script>const frames=__FRAMES__;let i=0,run=true,timer;const el=document.getElementById("sprite"),seek=document.getElementById("seek"),label=document.getElementById("label"),play=document.getElementById("play"),speed=document.getElementById("speed");seek.max=frames.length-1;const images=frames.map(f=>{const im=new Image();im.src=f.file;return im});function show(){el.src=frames[i].file;seek.value=i;label.textContent=(i+1)+" / "+frames.length+" — "+frames[i].durationMs+" ms"}function tick(){clearTimeout(timer);show();if(run)timer=setTimeout(()=>{i=(i+1)%frames.length;tick()},frames[i].durationMs/Number(speed.value))}play.onclick=()=>{run=!run;play.textContent=run?"Pause":"Play";tick()};seek.oninput=()=>{run=false;play.textContent="Play";i=Number(seek.value);tick()};speed.onchange=tick;document.getElementById("bg").onchange=e=>document.getElementById("stage").style.background=e.target.value;tick();</script>'
 $html = $html.Replace('__COUNT__', [string]$count).Replace('__FRAMES__', $json)
 $html |Set-Content -Encoding UTF8 (Join-Path $OutputDir 'preview.html')
 Write-Host "DONE: $count frames -> $OutputDir" -ForegroundColor Green
 if($count -eq 1){Write-Warning 'Source contains only one frame. No animated sequence can be extracted.'}
 if (!$NoOpen) { Invoke-Item $OutputDir }
} finally {foreach($f in $frames){$f.Dispose()};$img.Dispose()}
# END GIF_SPRITE_CPU_V3
