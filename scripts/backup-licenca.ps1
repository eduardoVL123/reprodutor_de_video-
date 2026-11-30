# Backup do banco de licenças (D1 pulse-license) para uma pasta FORA do projeto (docs/BACKUP-BANCO.md).
# Roda à mão ou pela tarefa agendada do Windows (mesmo documento, seção 1). Usa o login do `npx wrangler login`.
#   powershell -ExecutionPolicy Bypass -File scripts\backup-licenca.ps1
#   powershell -ExecutionPolicy Bypass -File scripts\backup-licenca.ps1 -Destino D:\backups\pulse-license -Copia "$env:OneDrive\backups-pulse"
param(
  [string]$Destino = 'D:\backups\pulse-license',
  # Segunda cópia (pasta sincronizada com a nuvem, pendrive). Vazia = só o destino.
  [string]$Copia = '',
  # PRIVACY.md promete apagar dados com mais de 24 meses; backup mais velho que isso guardaria o que já foi apagado.
  [int]$GuardarMeses = 24
)
$ErrorActionPreference = 'Stop'
$raiz = Split-Path -Parent $PSScriptRoot
$log = Join-Path $Destino 'backup.log'
New-Item -ItemType Directory -Force $Destino | Out-Null

function Registrar([string]$texto) {
  $linha = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $texto"
  Add-Content -Path $log -Value $linha
  Write-Output $linha
}

$arquivo = Join-Path $Destino "pulse-license-$(Get-Date -Format 'yyyy-MM-dd').sql"
try {
  Push-Location $raiz
  npx wrangler d1 export pulse-license --remote --config server/license/wrangler.jsonc --output $arquivo
  if ($LASTEXITCODE -ne 0) { throw "wrangler saiu com código $LASTEXITCODE (rode 'npx wrangler login' se o login venceu)" }
} catch {
  Registrar "FALHOU: $($_.Exception.Message)"
  exit 1
} finally {
  Pop-Location
}

$tamanho = (Get-Item $arquivo).Length
if ($tamanho -lt 1024) {
  Registrar "FALHOU: $arquivo ficou com $tamanho bytes"
  exit 1
}
Registrar "ok: $arquivo ($([math]::Round($tamanho / 1KB)) KB)"

if ($Copia) {
  New-Item -ItemType Directory -Force $Copia | Out-Null
  Copy-Item $arquivo $Copia -Force
  Registrar "copiado para $Copia"
}

$limite = (Get-Date).AddMonths(-$GuardarMeses)
foreach ($pasta in @($Destino, $Copia) | Where-Object { $_ }) {
  Get-ChildItem $pasta -Filter 'pulse-license-*.sql' | Where-Object { $_.LastWriteTime -lt $limite } | ForEach-Object {
    Remove-Item $_.FullName
    Registrar "apagado (mais de $GuardarMeses meses): $($_.FullName)"
  }
}
