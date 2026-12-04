# Script de Deploy para AWS EC2 - Birth Hub 360 (Docker)
# Uso: .\deploy-aws.ps1

# Configurações — PEND-184: host e chave NUNCA hardcoded no repositório.
# Forneça via variáveis de ambiente (BIRTHHUB_EC2_HOST, BIRTHHUB_SSH_KEY,
# BIRTHHUB_EC2_USER) ou chaves convencionais em ~/.ssh/.
$EC2_HOST = if ($env:BIRTHHUB_EC2_HOST) { $env:BIRTHHUB_EC2_HOST } else { "" }
$EC2_USER = if ($env:BIRTHHUB_EC2_USER) { $env:BIRTHHUB_EC2_USER } else { "ubuntu" }
$KEY_CANDIDATES = @(
    $env:BIRTHHUB_SSH_KEY,
    "$env:USERPROFILE\.ssh\Birthub360.pem",
    "$env:USERPROFILE\.ssh\birthhub360.pem"
) | Where-Object { $_ -and (Test-Path $_) }
$KEY_PATH = $KEY_CANDIDATES | Select-Object -First 1
$REMOTE_DIR = "/home/ubuntu/birthhub-360"
$LOCAL_DIST = "./dist"
$CONTAINER_NAME = "birthhub-app"
$PORT = "3024"

# Logging estruturado
$LOG_FILE = "deploy-ec2-$(Get-Date -Format 'yyyyMMdd-HHmmss').log"
function Log-Message {
    param([string]$Message, [string]$Level = "INFO")
    $timestamp = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
    $logEntry = "[$timestamp] [$Level] $Message"
    Write-Host $logEntry
    Add-Content -Path $LOG_FILE -Value $logEntry
}

Write-Host "=== Deploy para AWS EC2 (Docker) ===" -ForegroundColor Cyan
Log-Message "Iniciando deploy para AWS EC2"
Write-Host "Host: $EC2_HOST" -ForegroundColor Yellow
Write-Host "Usuário: $EC2_USER" -ForegroundColor Yellow
Write-Host "Chave: $KEY_PATH" -ForegroundColor Yellow
Write-Host ""

# Verificar se host e chave estão configurados (fail-closed — PEND-184)
if (-not $EC2_HOST) {
    Write-Host "ERRO: Host não configurado. Defina BIRTHHUB_EC2_HOST." -ForegroundColor Red
    exit 1
}
if (-not $KEY_PATH -or -not (Test-Path $KEY_PATH)) {
    Write-Host "ERRO: Chave SSH não encontrada. Defina BIRTHHUB_SSH_KEY ou coloque a chave em ~/.ssh/." -ForegroundColor Red
    exit 1
}

# Verificar se o build existe
if (-not (Test-Path $LOCAL_DIST)) {
    Write-Host "ERRO: Diretório dist/ não encontrado. Execute 'npm run build' primeiro." -ForegroundColor Red
    exit 1
}

Write-Host "1. Criando diretório remoto se não existir..." -ForegroundColor Yellow
ssh -n -i $KEY_PATH -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15 -o ServerAliveInterval=10 $EC2_USER@$EC2_HOST "mkdir -p '$REMOTE_DIR'"

Write-Host "2. Fazendo backup do diretório remoto..." -ForegroundColor Yellow
ssh -n -i $KEY_PATH -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15 -o ServerAliveInterval=10 $EC2_USER@$EC2_HOST "cd '$REMOTE_DIR' && cp -r dist dist.backup 2>&1 || echo 'Sem backup anterior'"

Write-Host "3. Compactando e copiando arquivos buildados..." -ForegroundColor Yellow
tar -czf dist.tar.gz -C dist .
scp -i $KEY_PATH -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15 -o ServerAliveInterval=10 dist.tar.gz "$($EC2_USER)@$($EC2_HOST):$($REMOTE_DIR)/"
ssh -n -i $KEY_PATH -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15 -o ServerAliveInterval=10 "$($EC2_USER)@$($EC2_HOST)" "mkdir -p '$REMOTE_DIR/dist' && tar -xzf '$REMOTE_DIR/dist.tar.gz' -C '$REMOTE_DIR/dist' && rm -f '$REMOTE_DIR/dist.tar.gz'"
if (Test-Path dist.tar.gz) { Remove-Item -Force dist.tar.gz }

Write-Host "4. Copiando dist atualizado para dentro do container..." -ForegroundColor Yellow
ssh -n -i $KEY_PATH -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15 -o ServerAliveInterval=10 $EC2_USER@$EC2_HOST "docker cp '$REMOTE_DIR/dist/.' $($CONTAINER_NAME):/app/dist/"

Write-Host "5. Reiniciando container..." -ForegroundColor Yellow
Log-Message "Reiniciando container Docker"
ssh -n -i $KEY_PATH -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15 -o ServerAliveInterval=10 $EC2_USER@$EC2_HOST "docker restart $($CONTAINER_NAME)"

Write-Host "6. Aguardando container iniciar e executando healthcheck..." -ForegroundColor Yellow
Log-Message "Aguardando container iniciar e executando healthcheck com retentativas"
$maxAttempts = 12
$attempt = 0
$healthResult = ""

while ($attempt -lt $maxAttempts) {
    Start-Sleep -Seconds 5
    $attempt++
    Write-Host "Tentativa $attempt de $maxAttempts verificando /health/live..." -ForegroundColor Yellow
    $healthCheckCommand = "curl -s -o /dev/null -w '%{http_code}' http://localhost:$PORT/health/live"
    $rawResult = ssh -n -i $KEY_PATH -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15 -o ServerAliveInterval=10 $EC2_USER@$EC2_HOST $healthCheckCommand
    if ($rawResult) {
        $healthResult = $rawResult.Trim()
    }
    if ($healthResult -eq "200") {
        break
    }
}

if ($healthResult -eq "200") {
    Log-Message "Healthcheck PASS: /health/live retornou 200 após $attempt tentativa(s)"
    Write-Host "✅ Healthcheck passou (HTTP 200)" -ForegroundColor Green
}
else {
    Log-Message "Healthcheck FAIL: /health/live retornou $healthResult após $maxAttempts tentativas" "ERROR"
    Write-Host "❌ Healthcheck falhou (HTTP $healthResult)" -ForegroundColor Red
    Write-Host "Verifique os logs do container para diagnosticar" -ForegroundColor Yellow
    exit 1
}

Write-Host "8. Verificando status do container..." -ForegroundColor Yellow
ssh -n -i $KEY_PATH -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15 -o ServerAliveInterval=10 $EC2_USER@$EC2_HOST "docker ps --filter name=$($CONTAINER_NAME)"

Write-Host "9. Verificando logs do container..." -ForegroundColor Yellow
ssh -n -i $KEY_PATH -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15 -o ServerAliveInterval=10 $EC2_USER@$EC2_HOST "docker logs $($CONTAINER_NAME) --tail 20"

Write-Host ""
Write-Host "=== Deploy concluído! ===" -ForegroundColor Green
Log-Message "Deploy concluído com sucesso"
Write-Host "Acesse: http://$EC2_HOST" -ForegroundColor Cyan
Write-Host "Log: $LOG_FILE" -ForegroundColor Yellow
