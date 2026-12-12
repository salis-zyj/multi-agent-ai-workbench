# 装-卸-自检残留回归脚本（Windows PowerShell）
# 用法：
#   1) 安装工作台后运行一次，确认三处路径存在（基线）
#   2) 卸载（用户数据勾选按需）后再运行，确认残留为 0（未勾选时用户数据保留属预期）
#   .\scripts\check-uninstall-residue.ps1 [-InstallDir "D:\multi-agent-ai-workbench"] [-ExpectUserDataKept]
param(
  [string]$InstallDir = "",
  [switch]$ExpectUserDataKept
)

$checks = @()
if ($InstallDir) { $checks += @{ Name = "安装目录"; Path = $InstallDir; MustBeGone = $true } }
$checks += @{ Name = "更新缓存"; Path = (Join-Path $env:LOCALAPPDATA "multi-agent-ai-workbench-updater"); MustBeGone = $true }
$checks += @{ Name = "用户数据"; Path = (Join-Path $env:APPDATA "multi-agent-ai-workbench"); MustBeGone = (-not $ExpectUserDataKept) }

$fail = 0
foreach ($c in $checks) {
  $exists = Test-Path $c.Path
  $size = 0
  if ($exists) {
    $size = (Get-ChildItem $c.Path -Recurse -File -ErrorAction SilentlyContinue |
      Measure-Object Length -Sum).Sum
    if ($null -eq $size) { $size = 0 }
  }
  $sizeMB = [math]::Round($size / 1MB, 2)
  if ($c.MustBeGone -and $exists) {
    Write-Host "[残留] $($c.Name): $($c.Path) ($sizeMB MB)" -ForegroundColor Red
    $fail++
  } elseif (-not $c.MustBeGone -and $exists) {
    Write-Host "[保留·预期] $($c.Name): $($c.Path) ($sizeMB MB)" -ForegroundColor Yellow
  } else {
    Write-Host "[干净] $($c.Name): $($c.Path)" -ForegroundColor Green
  }
}

if ($fail -gt 0) {
  Write-Host "自检失败：$fail 处残留。" -ForegroundColor Red
  exit 1
}
Write-Host "自检通过：0 残留（用户数据按勾选预期）。" -ForegroundColor Green
exit 0
