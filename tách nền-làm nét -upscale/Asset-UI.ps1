param([switch]$CheckOnly, [string]$SmokeFile, [string]$SmokeOutput, [ValidateSet('Auto','CPU','GPU')][string]$SmokeDevice = 'Auto')
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()
$form = New-Object Windows.Forms.Form
$form.Text = 'ZoomBurst Asset Engine V2'
$form.ClientSize = [Drawing.Size]::new(840,642)
$form.FormBorderStyle = 'FixedDialog'
$form.MaximizeBox = $false
$form.StartPosition = 'CenterScreen'
$gpuNames = @(Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue | ForEach-Object Name | Select-Object -Unique)
if ($gpuNames.Count) { $form.Text += ' · ' + ($gpuNames -join ', ') }
function Control($type,$text,$x,$y,$w,$h) {
    $item = New-Object "Windows.Forms.$type"
    $item.Text = $text
    $item.SetBounds($x,$y,$w,$h)
    $form.Controls.Add($item)
    return $item
}
function Choice($values,$selected,$x,$y,$width) {
    $item = Control ComboBox '' $x $y $width 28
    $item.DropDownStyle = 'DropDownList'
    $item.Items.AddRange($values)
    $item.SelectedItem = $selected
    return $item
}
$form.Font = [Drawing.Font]::new('Segoe UI',10)
$default = Join-Path (Split-Path -Parent $PSScriptRoot) 'asset gif'
$null = Control Label 'Tách nền, làm nét và upscale GIF' 18 12 680 28
$null = Control Label 'Nguồn' 18 50 90 25
$source = Control TextBox $default 106 47 486 28
$pickFile = Control Button 'Chọn GIF' 602 45 99 30
$pickFolder = Control Button 'Chọn thư mục' 707 45 115 30
$null = Control Label 'Lưu tại' 18 91 90 25
$output = Control TextBox (Join-Path $PSScriptRoot 'output') 106 87 595 28
$pickOutput = Control Button 'Chọn nơi lưu' 707 85 115 30
$null = Control Label 'Upscale' 18 133 80 24
$scale = Control NumericUpDown '' 106 131 52 26
$scale.Minimum=0; $scale.Maximum=4; $scale.Value=0
$null = Control Label 'Ngưỡng tách nền' 177 133 133 24
$tolerance = Control NumericUpDown '' 314 131 64 26
$tolerance.Minimum=5; $tolerance.Maximum=150; $tolerance.Value=48
$null = Control Label 'Làm nét' 397 133 74 24
$sharp = Control NumericUpDown '' 475 131 64 26
$sharp.Minimum=-1; $sharp.Maximum=100; $sharp.Value=-1
$background = Control TextBox '' 557 131 120 27
$pickColor = Control Button 'Chọn màu nền' 685 128 137 30
$null = Control Label 'Profile' 18 174 74 24
$profileChoice = Choice @('Fast','Balanced','Ultra','Pixel-Art') 'Balanced' 106 170 128
$null = Control Label 'Model SR' 253 174 80 24
$model = Choice @('AnimeSharp','UltraSharp') 'AnimeSharp' 335 170 138
$null = Control Label 'Thiết bị' 492 174 64 24
$device = Choice @('CPU','GPU','Auto') 'CPU' 557 170 90
$null = Control Label 'Nội suy' 656 174 70 24
$interpolation = Choice @('Tắt','2×','4×') 'Tắt' 728 170 94
$null = Control Label 'Runtime' 18 215 79 25
$target = Control TextBox '' 106 211 128 27
$format = Choice @('PNG','WebP') 'PNG' 253 210 82
$null = Control Label 'Atlas tối đa' 352 215 94 24
$atlas = Choice @('512','1024','2048','4096','8192') '4096' 448 210 78
$null = Control Label 'Ổn định' 551 215 70 24
$temporal = Choice @('Profile','On','Off') 'Profile' 626 210 83
$qa = Control CheckBox 'Kiểm tra QA' 720 210 105 28
$qa.Checked = $true
$null = Control Label 'Khử nhiễu' 18 257 83 24
$denoise = Control NumericUpDown '' 106 252 64 26
$denoise.Minimum=-1; $denoise.Value=-1
$null = Control Label 'Khử viền màu' 190 257 113 24
$despill = Control NumericUpDown '' 305 252 64 26
$despill.Value=100
$null = Control Label 'Khử răng cưa' 389 257 113 24
$antialias = Control NumericUpDown '' 507 252 64 26
$antialias.Minimum=-1; $antialias.Value=-1
$null = Control Label 'Đệm nguồn' 590 257 95 24
$padding = Control NumericUpDown '' 689 252 64 26
$padding.Maximum=128; $padding.Value=16
$null = Control Label 'Upscale 0 và mức -1 dùng profile. Màu trống tự nhận diện. Runtime trống giữ tỷ lệ upscale.' 18 288 804 24
$start = Control Button 'Bắt đầu' 18 322 106 35
$open = Control Button 'Mở kết quả' 132 322 110 35
$open.Enabled = $false
$pause = Control Button 'Tạm dừng' 250 322 98 35
$pause.Enabled = $false
$cancel = Control Button 'Dừng' 356 322 76 35
$cancel.Enabled = $false
$retry = Control Button 'Thử lại GIF lỗi' 440 322 120 35
$retry.Enabled = $false
$savePreset = Control Button 'Lưu preset' 579 322 113 35
$loadPreset = Control Button 'Mở preset' 700 322 122 35
$status = Control Label 'Chọn hoặc kéo GIF vào đây. Thư mục được quét cả thư mục con.' 18 369 804 25
$progress = Control ProgressBar '' 18 400 804 19
$stage = Control Label 'Chưa chạy' 18 429 804 30
$log = Control TextBox '' 18 469 804 153
$log.Multiline = $true; $log.ReadOnly = $true; $log.ScrollBars = 'Vertical'

$pickFile.Add_Click({
    $dialog = New-Object Windows.Forms.OpenFileDialog
    try {
        $dialog.Filter = 'GIF (*.gif)|*.gif'
        $dialog.Multiselect = $true
        if (Test-Path -LiteralPath $default -PathType Container) { $dialog.InitialDirectory = $default }
        if ($dialog.ShowDialog($form) -eq 'OK') { $source.Text = $dialog.FileNames -join ' | ' }
    } finally { $dialog.Dispose() }
})
function Select-Folder($field) {
    $dialog = New-Object Windows.Forms.FolderBrowserDialog
    try {
        if (Test-Path -LiteralPath $field.Text -PathType Container) { $dialog.SelectedPath = $field.Text }
        if ($dialog.ShowDialog($form) -eq 'OK') { $field.Text = $dialog.SelectedPath }
    } finally { $dialog.Dispose() }
}
$pickFolder.Add_Click({ Select-Folder $source })
$pickOutput.Add_Click({ Select-Folder $output })
$pickColor.Add_Click({
    $dialog = New-Object Windows.Forms.ColorDialog
    try {
        if ($dialog.ShowDialog($form) -eq 'OK') {
            $background.Text = '#{0:X2}{1:X2}{2:X2}' -f $dialog.Color.R,$dialog.Color.G,$dialog.Color.B
        }
    } finally { $dialog.Dispose() }
})
$form.AllowDrop = $true
$form.Add_DragEnter({
    param($sender,$event)
    if (!$script:worker -and $event.Data.GetDataPresent([Windows.Forms.DataFormats]::FileDrop)) { $event.Effect = 'Copy' }
})
$form.Add_DragDrop({
    param($sender,$event)
    if (!$script:worker) { $source.Text = $event.Data.GetData([Windows.Forms.DataFormats]::FileDrop) -join ' | ' }
})
$settingsControls = [ordered]@{
    Device=$device; Scale=$scale; Sharpen=$sharp; Tolerance=$tolerance; Background=$background; Profile=$profileChoice
    Model=$model; Interpolation=$interpolation; Target=$target; RuntimeFormat=$format; AtlasSize=$atlas; Temporal=$temporal
    QA=$qa; Denoise=$denoise; Despill=$despill; Antialias=$antialias; Padding=$padding
}
function Read-Settings {
    $settings = @{}
    foreach ($entry in $settingsControls.GetEnumerator()) {
        $control = $entry.Value
        $settings[$entry.Key] = if ($control -is [Windows.Forms.ComboBox]) { [string]$control.SelectedItem }
            elseif ($control -is [Windows.Forms.CheckBox]) { $control.Checked }
            elseif ($control -is [Windows.Forms.NumericUpDown]) { [int]$control.Value }
            else { $control.Text.Trim() }
    }
    return $settings
}
$savePreset.Add_Click({
    $dialog = New-Object Windows.Forms.SaveFileDialog
    try {
        $dialog.Filter = 'Preset JSON (*.json)|*.json'
        if ($dialog.ShowDialog($form) -eq 'OK') {
            [IO.File]::WriteAllText($dialog.FileName, ((Read-Settings) | ConvertTo-Json), [Text.UTF8Encoding]::new($false))
        }
    } catch { [void][Windows.Forms.MessageBox]::Show($form,$_.Exception.Message,'Không lưu được preset') }
    finally { $dialog.Dispose() }
})
$loadPreset.Add_Click({
    $dialog = New-Object Windows.Forms.OpenFileDialog
    try {
        $dialog.Filter = 'Preset JSON (*.json)|*.json'
        if ($dialog.ShowDialog($form) -ne 'OK') { return }
        $saved = Get-Content -LiteralPath $dialog.FileName -Raw -Encoding UTF8 | ConvertFrom-Json
        foreach ($entry in $settingsControls.GetEnumerator()) {
            $property = $saved.PSObject.Properties[$entry.Key]
            if (!$property) { continue }
            $control, $value = $entry.Value, $property.Value
            if ($control -is [Windows.Forms.ComboBox]) {
                if ($control.Items.Contains([string]$value)) { $control.SelectedItem = [string]$value }
            } elseif ($control -is [Windows.Forms.CheckBox]) {
                if ($value -is [bool]) { $control.Checked = $value }
            } elseif ($control -is [Windows.Forms.NumericUpDown]) {
                if ($value -is [int] -and $value -ge $control.Minimum -and $value -le $control.Maximum) { $control.Value = $value }
            } elseif ($value -is [string]) {
                $control.Text = $value
            }
        }
    } catch { [void][Windows.Forms.MessageBox]::Show($form,$_.Exception.Message,'Không đọc được preset') }
    finally { $dialog.Dispose() }
})
$controls = @($source,$output,$pickFile,$pickFolder,$pickOutput,$pickColor,$savePreset,$loadPreset,$start) + @($settingsControls.Values)
$timer = New-Object Windows.Forms.Timer
$timer.Interval = 180
$script:worker = $null
$script:resultFolder = $null

$runBatch = {
    param($rows,$engine,$runDir,$settings,$cancelFile,$pauseFile,$updates)
    $ErrorActionPreference = 'Stop'
    [void](New-Item -Force -ItemType Directory -Path $runDir)
    $manifest = Join-Path $runDir '_batch_manifest.json'
    [IO.File]::WriteAllText($manifest, (ConvertTo-Json -InputObject @($rows) -Depth 3), [Text.UTF8Encoding]::new($false))
    $doneCount = 0
    try {
        & $engine -BatchManifest $manifest @settings -AutoColor -CancelFile $cancelFile -PauseFile $pauseFile -NoOpen | ForEach-Object {
            $line = [string]$_
            if ($line -eq 'CANCELLED') {
                $updates.Enqueue(@{ Cancelled=$true })
            } elseif ($line -match '^FILE_START \| (\d+)/(\d+) \| (.+)$') {
                $index = [int]$Matches[1]
                $updates.Enqueue(@{ Index=$index; Name=$rows[$index-1].Name })
            } elseif ($line -match '^FILE_DONE \| (\d+)/(\d+) \| (OK|WARN) \| (.+)$') {
                $doneCount = [int]$Matches[1]
                $updates.Enqueue(@{ Done=$doneCount; Success=$true; Review=($Matches[3] -eq 'WARN'); Name=$rows[$doneCount-1].Name; Source=$rows[$doneCount-1].Source })
            } elseif ($line -match '^FILE_DONE \| (\d+)/(\d+) \| ERR \| ([^|]+) \| (.*)$') {
                $doneCount = [int]$Matches[1]
                $updates.Enqueue(@{ Done=$doneCount; Success=$false; Name=$rows[$doneCount-1].Name; Source=$rows[$doneCount-1].Source; Error=$Matches[4].Trim() })
            } elseif ($line -match '^(Engine|Safeguard|QA|Hardware) \|') {
                $updates.Enqueue(@{ Note=$line })
            } elseif ($line.Trim()) {
                $updates.Enqueue(@{ Stage=$line })
            }
        }
    } catch {
        if ($doneCount -lt $rows.Count) { throw }
    } finally {
        Remove-Item -LiteralPath $manifest -Force -ErrorAction SilentlyContinue
    }
}

$start.Add_Click({
    try {
        $destination = [IO.Path]::GetFullPath($output.Text.Trim())
        $settings = Read-Settings
        if ($settings.Target -and $settings.Target -notmatch '^\d+x\d+$') { throw 'Nhập kích thước runtime dạng 512x512.' }
        if ($settings.Background -and $settings.Background -notmatch '^#?[0-9a-fA-F]{6}$') { throw 'Nhập màu nền dạng #FF00FF.' }
        $settings.Interpolation = switch ($settings.Interpolation) { '2×' {2} '4×' {4} default {1} }
        $settings.NoQA = !$settings.QA
        $settings.Remove('QA')
        $script:resultFolder = Join-Path $destination ((Get-Date -Format 'yyyyMMdd_HHmmss') + '_' + [guid]::NewGuid().ToString('N').Substring(0,6))
        $sources = @{}
        $targets = @{}
        $rows = @(foreach ($entry in ($source.Text -split '\s*\|\s*')) {
            if (!$entry.Trim()) { continue }
            $item = Get-Item -LiteralPath $entry.Trim()
            $root = if ($item.PSIsContainer) { $item.FullName } else { $item.DirectoryName }
            $root = $root.TrimEnd('\') + '\'
            if ($item.PSIsContainer -and ($destination.TrimEnd('\') + '\').StartsWith($root, [StringComparison]::OrdinalIgnoreCase)) { throw 'Hãy chọn nơi lưu bên ngoài thư mục nguồn.' }
            $files = @(if ($item.PSIsContainer) { Get-ChildItem -LiteralPath $root -File -Recurse -Filter '*.gif' | Sort-Object FullName } elseif ($item.Extension -ieq '.gif') { $item })
            foreach ($file in $files) {
                if ($sources.ContainsKey($file.FullName)) { continue }
                $sources[$file.FullName] = $true
                $name = $file.FullName.Substring($root.Length)
                $stem = [IO.Path]::ChangeExtension($name,$null)
                $targetPath = Join-Path $script:resultFolder $stem
                $suffix = 2
                while ($targets.ContainsKey($targetPath)) { $targetPath = Join-Path $script:resultFolder ("${stem}_$suffix"); $suffix++ }
                $targets[$targetPath] = $true
                @{ Source=$file.FullName; Name=$name; Target=$targetPath }
            }
        })
        if (!$rows.Count) { throw 'Không tìm thấy GIF.' }
        [void](New-Item -ItemType Directory -Force -Path $script:resultFolder)
        $script:cancelFile = Join-Path $script:resultFolder '_cancel'
        $script:pauseFile = Join-Path $script:resultFolder '_pause'
        $script:updates = New-Object 'System.Collections.Concurrent.ConcurrentQueue[object]'
        $script:worker = [PowerShell]::Create()
        $enginePath = Join-Path $PSScriptRoot 'Process-AI.ps1'
        $null = $script:worker.AddScript($runBatch.ToString()).AddArgument($rows).AddArgument($enginePath).AddArgument($script:resultFolder).AddArgument($settings).AddArgument($script:cancelFile).AddArgument($script:pauseFile).AddArgument($script:updates)
        $script:job = $script:worker.BeginInvoke()
        $controls | ForEach-Object { $_.Enabled = $false }
        $open.Enabled = $false
        $cancel.Enabled = $true
        $pause.Enabled = $true
        $pause.Text = 'Tạm dừng'
        $retry.Enabled = $false
        $script:retrySources = New-Object 'Collections.Generic.List[string]'
        $log.Clear()
        $progress.Maximum = $rows.Count
        $progress.Value = 0
        $script:failed = 0
        $script:review = 0
        $script:cancelled = $false
        $status.Text = "Đang chuẩn bị $($rows.Count) GIF..."
        $stage.Text = 'Đọc ảnh'
        $timer.Start()
    } catch {
        if ($script:worker) { $script:worker.Dispose(); $script:worker = $null }
        if ($SmokeFile) { $script:smokeFailure = $_.Exception.Message; $form.Close(); return }
        [void][Windows.Forms.MessageBox]::Show($form,$_.Exception.Message,'Không thể bắt đầu')
    }
})

$pause.Add_Click({
    if (Test-Path -LiteralPath $script:pauseFile) {
        Remove-Item -LiteralPath $script:pauseFile -Force
        $pause.Text = 'Tạm dừng'
        $stage.Text = 'Đang xử lý tiếp'
    } else {
        [IO.File]::WriteAllText($script:pauseFile, '')
        $pause.Text = 'Tiếp tục'
        $stage.Text = 'Tạm dừng tại điểm kiểm tra tiếp theo'
    }
})
$retry.Add_Click({
    $source.Text = $script:retrySources -join ' | '
    $start.PerformClick()
})

$cancel.Add_Click({
    try {
        [IO.File]::WriteAllText($script:cancelFile, '')
        $cancel.Enabled = $false
        $pause.Enabled = $false
        $stage.Text = 'Đang dừng sau bước xử lý hiện tại...'
    } catch {
        $log.AppendText($_.Exception.Message + [Environment]::NewLine)
    }
})

$timer.Add_Tick({
    $finished = $script:job.IsCompleted
    $event = $null
    while ($script:updates.TryDequeue([ref]$event)) {
        if ($event.Cancelled) { $script:cancelled = $true } elseif ($event.Note) { $log.AppendText($event.Note + [Environment]::NewLine) } elseif ($event.Stage) {
            if ($cancel.Enabled -and $pause.Text -ne 'Tiếp tục') {
                $stage.Text = $event.Stage
                if ($script:fileClock -and $event.Stage -match '^(\d+)/9 (.+) \| (\d+)/(\d+)$') {
                    $step, $stepName, $frame, $count = [int]$Matches[1], $Matches[2], [int]$Matches[3], [int]$Matches[4]
                    $elapsed = $script:fileClock.Elapsed.TotalSeconds
                    $ratio = if ($step -le 6) { .6 * ($frame - 1 + $step / 6) / $count }
                        else { .6 + .4 * ($frame - 1 + ($step - 6) / 3) / $count }
                    $speed = $count * $ratio / [Math]::Max(.1, $elapsed)
                    $eta = [Math]::Min(99999, [Math]::Max(0, [Math]::Round($elapsed * (1 - $ratio) / $ratio)))
                    $stage.Text = '{0} · {1}/{2} frame · {3:P0} · {4:F1} frame/s · còn ~{5}s' -f $stepName,$frame,$count,$ratio,$speed,$eta
                }
            }
        } elseif ($event.Index) {
            $status.Text = "File $($event.Index)/$($progress.Maximum)  -  $($event.Name)"
            $stage.Text = 'Đang xử lý'
            $script:fileClock = [Diagnostics.Stopwatch]::StartNew()
        } else {
            $progress.Value = [Math]::Min($progress.Maximum, [int]$event.Done)
            if (!$event.Success) { $script:failed++ }
            if ($event.Review) { $script:review++ }
            if (!$event.Success -or $event.Review) { $script:retrySources.Add($event.Source) }
            $log.AppendText($(if ($event.Review) { 'XEM LẠI   ' } elseif ($event.Success) { 'OK   ' } else { 'LỖI  ' }) + $event.Name + $(if ($event.Error) { ' - ' + $event.Error }) + [Environment]::NewLine)
        }
    }
    if ($finished) {
        $timer.Stop()
        $fatal = $null
        try { $null = $script:worker.EndInvoke($script:job) } catch { $fatal = $_.Exception.Message }
        $script:worker.Dispose()
        $script:worker = $null
        $cancel.Enabled = $false
        $pause.Enabled = $false
        $retry.Enabled = $script:retrySources.Count -gt 0
        Remove-Item -LiteralPath $script:cancelFile -Force -ErrorAction SilentlyContinue
        Remove-Item -LiteralPath $script:pauseFile -Force -ErrorAction SilentlyContinue
        $controls | ForEach-Object { $_.Enabled = $true }
        $open.Enabled = Test-Path -LiteralPath $script:resultFolder -PathType Container
        if ($fatal) { $log.AppendText('LỖI  ' + $fatal + [Environment]::NewLine) }
        $stage.Text = if ($fatal) { 'Lượt xử lý bị gián đoạn. Xem nhật ký bên dưới.' } elseif ($script:cancelled) { 'Đã dừng. Các GIF xuất xong vẫn có trong thư mục kết quả.' } else { "$($progress.Value - $script:failed - $script:review) hoàn tất · $script:review cần xem lại · $script:failed lỗi" }
        $status.Text = "Đã xử lý $($progress.Value)/$($progress.Maximum) GIF"
        if ($SmokeFile) {
            $script:smokePassed = !$fatal -and $script:failed -eq 0 -and $progress.Value -eq $progress.Maximum -and $open.Enabled
            if (!$script:smokePassed) { $script:smokeFailure = $log.Text }
            $form.Close()
        }
    }
})
$open.Add_Click({ Invoke-Item -LiteralPath $script:resultFolder })
$form.Add_FormClosing({
    param($sender,$event)
    if ($script:worker) {
        $event.Cancel = $true
        if ($cancel.Enabled) { $cancel.PerformClick() }
    }
})
if ($CheckOnly) { 'UI controls initialized'; $timer.Dispose(); $form.Dispose(); return }
if ($SmokeFile) {
    $device.SelectedItem = $SmokeDevice
    $source.Text = $SmokeFile
    $output.Text = $SmokeOutput
    $form.ShowInTaskbar = $false
    $form.Opacity = 0
    $form.Add_Shown({ $start.PerformClick() })
}
try { [void]$form.ShowDialog() } finally { $timer.Dispose(); $form.Dispose() }

if ($SmokeFile -and !$script:smokePassed) { throw "GUI smoke failed. $script:smokeFailure" }
