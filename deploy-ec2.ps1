# PEND-184: host e chave NUNCA hardcoded — via parâmetros, variáveis de
# ambiente (BIRTHHUB_EC2_HOST / BIRTHHUB_SSH_KEY / BIRTHHUB_EC2_USER) ou
# chave convencional em ~/.ssh/Birthub360.pem.
param(
    [string]$KeyPath = $(if ($env:BIRTHHUB_SSH_KEY) { $env:BIRTHHUB_SSH_KEY } elseif (Test-Path "$env:USERPROFILE\.ssh\Birthub360.pem") { "$env:USERPROFILE\.ssh\Birthub360.pem" } else { "" }),
    [string]$EC2Host = $(if ($env:BIRTHHUB_EC2_HOST) { $env:BIRTHHUB_EC2_HOST } else { "" }),
    [string]$EC2User = $(if ($env:BIRTHHUB_EC2_USER) { $env:BIRTHHUB_EC2_USER } else { "ubuntu" })
)

$ErrorActionPreference = "Stop"

if (-not $EC2Host) {
    Write-Host "Error: defina BIRTHHUB_EC2_HOST ou passe -EC2Host" -ForegroundColor Red
    exit 1
}
if (-not $KeyPath) {
    Write-Host "Error: defina BIRTHHUB_SSH_KEY, coloque a chave em ~/.ssh/Birthub360.pem ou passe -KeyPath" -ForegroundColor Red
    exit 1
}

Write-Host "Deploy to AWS EC2: $EC2Host" -ForegroundColor Cyan
Write-Host "SSH Key: $KeyPath" -ForegroundColor Cyan

if (-not (Test-Path $KeyPath)) {
    Write-Host "Error: SSH key not found at $KeyPath" -ForegroundColor Red
    exit 1
}

Write-Host "Building locally..." -ForegroundColor Yellow
npm run build

if ($LASTEXITCODE -ne 0) {
    Write-Host "Build failed" -ForegroundColor Red
    exit 1
}

Write-Host "Copying files to EC2..." -ForegroundColor Yellow
scp -i $KeyPath -o StrictHostKeyChecking=accept-new -r dist "$($EC2User)@$($EC2Host):/home/ubuntu/birthhub-360/dist-new"

if ($LASTEXITCODE -ne 0) {
    Write-Host "Failed to copy dist" -ForegroundColor Red
    exit 1
}

Write-Host "Updating application on server..." -ForegroundColor Yellow
$remoteCommands = @'
cd /home/ubuntu/birthhub-360 && if [ -d dist ]; then mv dist dist-backup-$(date +%Y%m%d-%H%M%S); fi && mv dist-new dist && docker restart birthhub-app && docker ps | grep birthhub-app
'@

ssh -i $KeyPath -o StrictHostKeyChecking=accept-new "$($EC2User)@$($EC2Host)" $remoteCommands

if ($LASTEXITCODE -ne 0) {
    Write-Host "Failed to update server" -ForegroundColor Red
    exit 1
}

Write-Host "Deploy completed!" -ForegroundColor Green
Write-Host "Access: http://$EC2Host" -ForegroundColor Cyan
