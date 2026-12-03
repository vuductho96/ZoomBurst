param([switch]$CheckOnly, [string]$SmokeFile, [string]$SmokeOutput)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()
$form = New-Object Windows.Forms.Form
$form.Text = 'ZoomBurst - GIF Asset Tool'
$form.ClientSize = [Drawing.Size]::new(740,440)
$form.FormBorderStyle = 'FixedDialog'
$form.MaximizeBox = $false
$form.StartPosition = 'CenterScreen'
function Control($type,$text,$x,$y,$w,$h) {
    $item = New-Object "Windows.Forms.$type"
    $item.Text = $text
    $item.SetBounds($x,$y,$w,$h)
    $form.Controls.Add($item)
    return $item
}
$form.Font = [Drawing.Font]::new('Segoe UI',10)
$default = Join-Path (Split-Path -Parent $PSScriptRoot) 'asset gif'
$null = Control Label 'Tách nền, làm nét và upscale GIF' 18 12 680 28
$null = Control Label 'Nguồn' 18 50 90 25
$source = Control TextBox $default 106 47 387 28
$pickFile = Control Button 'Chọn GIF' 503 45 100 30
$pickFolder = Control Button 'Chọn thư mục' 608 45 112 30
$null = Control Label 'Lưu tại' 18 91 90 25
$output = Control TextBox (Join-Path $PSScriptRoot 'output') 106 87 497 28
$pickOutput = Control Button 'Chọn nơi lưu' 608 85 112 30
$null = Control Label 'Upscale' 18 133 80 24
$scale = Control NumericUpDown '' 106 131 52 26
$scale.Minimum=1; $scale.Maximum=4; $scale.Value=2
$null = Control Label 'Ngưỡng tách nền' 177 133 133 24
$tolerance = Control NumericUpDown '' 314 131 64 26
$tolerance.Minimum=5; $tolerance.Maximum=150; $tolerance.Value=48
$null = Control Label 'Làm nét' 397 133 74 24
$sharp = Control NumericUpDown '' 475 131 64 26
$sharp.Maximum=200; $sharp.Value=85
$magenta = Control CheckBox 'Nền magenta' 554 130 155 26
$start = Control Button 'Bắt đầu' 18 176 120 35
$open = Control Button 'Mở kết quả' 148 176 128 35
$open.Enabled = $false
$ai = Control CheckBox 'AI 9 bước (CPU)' 305 179 220 28
$ai.Checked = $true
$status = Control Label 'Chọn một GIF hoặc thư mục. Thư mục nguồn được quét cả thư mục con.' 18 226 702 25
$progress = Control ProgressBar '' 18 257 702 19
$stage = Control Label 'Chưa chạy' 18 284 702 25
$log = Control TextBox '' 18 316 702 104
$log.Multiline = $true; $log.ReadOnly = $true; $log.ScrollBars = 'Vertical'

$pickFile.Add_Click({
    $dialog = New-Object Windows.Forms.OpenFileDialog
    try {
        $dialog.Filter = 'GIF (*.gif)|*.gif'
        if (Test-Path -LiteralPath $default -PathType Container) { $dialog.InitialDirectory = $default }
        if ($dialog.ShowDialog($form) -eq 'OK') { $source.Text = $dialog.FileName }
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
$controls = @($source,$output,$pickFile,$pickFolder,$pickOutput,$scale,$tolerance,$sharp,$magenta,$ai,$start)
$timer = New-Object Windows.Forms.Timer
$timer.Interval = 180
$script:worker = $null
$script:resultFolder = $null

$runBatch = {
    param($rows,$engine,$factor,$threshold,$strength,$key,$updates)
    $ErrorActionPreference = 'Stop'
    for ($i=0; $i -lt $rows.Count; $i++) {
        $row = $rows[$i]
        $updates.Enqueue(@{ Index=$i+1; Name=$row.Name })
        try {
            & $engine -InputFile $row.Source -OutputDir $row.Target -Scale $factor -Tolerance $threshold -Sharpen $strength -AutoColor:(-not $key) -NoOpen | ForEach-Object { $updates.Enqueue(@{ Stage=[string]$_ }) }
            $updates.Enqueue(@{ Done=$i+1; Success=$true; Name=$row.Name })
        } catch {
            $reason=$_.Exception.Message
            $detail=Join-Path $row.Target 'error.log'
            if (Test-Path -LiteralPath $detail) {
                $reason=(Get-Content -LiteralPath $detail -Encoding UTF8 -Tail 1) + " | $detail"
            }
            $updates.Enqueue(@{ Done=$i+1; Success=$false; Name=$row.Name; Error=$reason })
        }
    }
}

$start.Add_Click({
    try {
        $item = Get-Item -LiteralPath $source.Text.Trim()
        $root = if ($item.PSIsContainer) { $item.FullName } else { $item.DirectoryName }
        $root = $root.TrimEnd('\') + '\'
        $destination = [IO.Path]::GetFullPath($output.Text.Trim())
        if (($destination.TrimEnd('\') + '\').StartsWith($root, [StringComparison]::OrdinalIgnoreCase)) { throw 'Hãy chọn nơi lưu bên ngoài thư mục nguồn.' }
        $files = @(if ($item.PSIsContainer) { Get-ChildItem -LiteralPath $root -File -Recurse -Filter '*.gif' | Sort-Object FullName } elseif ($item.Extension -ieq '.gif') { $item })
        if (!$files.Count) { throw 'Không tìm thấy GIF.' }
        $script:resultFolder = Join-Path $destination ((Get-Date -Format 'yyyyMMdd_HHmmss') + '_' + [guid]::NewGuid().ToString('N').Substring(0,6))
        $rows = @($files | ForEach-Object {
            $name = $_.FullName.Substring($root.Length)
            @{ Source=$_.FullName; Name=$name; Target=(Join-Path $script:resultFolder ([IO.Path]::ChangeExtension($name,$null))) }
        })
        $script:updates = New-Object 'System.Collections.Concurrent.ConcurrentQueue[object]'
        $script:worker = [PowerShell]::Create()
        $null = $script:worker.AddScript($runBatch.ToString()).AddArgument($rows).AddArgument((Join-Path $PSScriptRoot $(if ($ai.Checked) {'Process-AI.ps1'} else {'Untitled1.ps1'}))).AddArgument([int]$scale.Value).AddArgument([int]$tolerance.Value).AddArgument([int]$sharp.Value).AddArgument($magenta.Checked).AddArgument($script:updates)
        $script:job = $script:worker.BeginInvoke()
        $controls | ForEach-Object { $_.Enabled = $false }
        $open.Enabled = $false
        $log.Clear()
        $progress.Maximum = $rows.Count
        $progress.Value = 0
        $script:failed = 0
        $status.Text = "Đang chuẩn bị $($rows.Count) GIF..."
        $stage.Text = 'Đọc ảnh'
        $timer.Start()
    } catch {
        if ($script:worker) { $script:worker.Dispose(); $script:worker = $null }
        [void][Windows.Forms.MessageBox]::Show($form,$_.Exception.Message,'Không thể bắt đầu')
    }
})

$timer.Add_Tick({
    $finished = $script:job.IsCompleted
    $event = $null
    while ($script:updates.TryDequeue([ref]$event)) {
        if ($event.Stage) { $stage.Text = $event.Stage } elseif ($event.Index) {
            $status.Text = "File $($event.Index)/$($progress.Maximum)  -  $($event.Name)"
            $stage.Text = 'Đang chuẩn bị'
        } else {
            $progress.Value = $event.Done
            if (!$event.Success) { $script:failed++ }
            $log.AppendText($(if ($event.Success) { 'OK   ' } else { 'LỖI  ' }) + $event.Name + $(if ($event.Error) { ' - ' + $event.Error }) + [Environment]::NewLine)
        }
    }
    $records = $script:worker.Streams.Progress.ReadAll()
    if ($records.Count) {
        $record = $records[$records.Count-1]
        $step = if ($record.Activity -eq 'Sharpen and export') { 'Bước 2/3 - Làm nét, upscale và xuất PNG' } else { 'Bước 1/3 - Đọc frame và tách nền' }
        $stage.Text = if ($record.PercentComplete -ge 100 -and $record.Activity -eq 'Sharpen and export') { 'Bước 3/3 - Ghi metadata và bản xem trước' } else { "$step  ($($record.PercentComplete)%)" }
    }
    if ($finished) {
        $timer.Stop()
        $fatal = $null
        try { $null = $script:worker.EndInvoke($script:job) } catch { $fatal = $_.Exception.Message }
        $script:worker.Dispose()
        $script:worker = $null
        $controls | ForEach-Object { $_.Enabled = $true }
        $open.Enabled = Test-Path -LiteralPath $script:resultFolder -PathType Container
        $stage.Text = if ($fatal) { $fatal } else { "$($progress.Value - $script:failed) thành công · $script:failed lỗi" }
        $status.Text = "Đã xử lý $($progress.Value)/$($progress.Maximum) GIF"
        if ($SmokeFile) {
            $script:smokePassed = !$fatal -and $script:failed -eq 0 -and $progress.Value -eq $progress.Maximum -and $open.Enabled
            $form.Close()
        }
    }
})
$open.Add_Click({ Invoke-Item -LiteralPath $script:resultFolder })
$form.Add_FormClosing({
    param($sender,$event)
    if ($script:worker) {
        $event.Cancel = $true
        [void][Windows.Forms.MessageBox]::Show($form,'Hãy đợi lượt xử lý hoàn tất trước khi đóng.','Đang xử lý')
    }
})
if ($CheckOnly) { 'UI controls initialized'; $timer.Dispose(); $form.Dispose(); return }
if ($SmokeFile) {
    $source.Text = $SmokeFile
    $output.Text = $SmokeOutput
    $form.Add_Shown({ $start.PerformClick() })
}
try { [void]$form.ShowDialog() } finally { $timer.Dispose(); $form.Dispose() }

if ($SmokeFile -and !$script:smokePassed) { throw "GUI smoke failed" }
