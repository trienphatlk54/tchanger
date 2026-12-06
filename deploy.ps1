param(
  [string]$Message = ""
)

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

Write-Host "[1/4] Kiem tra cu phap JS..." -ForegroundColor Cyan
foreach ($f in @("server.mjs", "public/app.js", "public/player.js")) {
  node --check $f
  if ($LASTEXITCODE -ne 0) { throw "Loi cu phap trong $f" }
}

Write-Host "[2/4] Kiem tra bao mat (.env khong duoc commit)..." -ForegroundColor Cyan
$trackedSecrets = git ls-files | Where-Object { $_ -match '^\.env($|\.)' -and $_ -ne '.env.example' }
if ($trackedSecrets) {
  throw "Phat hien file .env dang bi theo doi trong Git: $trackedSecrets"
}

Write-Host "[3/4] Kiem tra thay doi va commit..." -ForegroundColor Cyan
$status = git status --porcelain
if ($status) {
  git add -A
  $stagedSecrets = git diff --cached --name-only | Where-Object { $_ -match '^\.env($|\.)' -and $_ -ne '.env.example' }
  if ($stagedSecrets) {
    git reset HEAD -- $stagedSecrets | Out-Null
    throw "Chan commit file nhay cam: $stagedSecrets"
  }
  if (-not $Message) {
    $ts = Get-Date -Format "yyyy-MM-dd HH:mm"
    $Message = "Update TrienChanger ($ts)"
  }
  git commit -m $Message
  if ($LASTEXITCODE -ne 0) { throw "git commit that bai" }
} else {
  Write-Host "Khong co file moi can commit." -ForegroundColor Yellow
}

Write-Host "[4/4] Day code len GitHub (Railway se tu dong build & deploy)..." -ForegroundColor Cyan
git push origin main
if ($LASTEXITCODE -ne 0) { throw "git push that bai" }

Write-Host "Hoan tat! Railway se tu dong build & deploy ban moi tai https://tchanger.up.railway.app/" -ForegroundColor Green
