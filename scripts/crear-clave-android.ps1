# Crea la clave de subida de Play (fuera del repo) y la registra en ~/.gradle/gradle.properties.
# La clave secreta solo la escribes tú; no queda en este script ni en Git.
$ErrorActionPreference = 'Stop'
$jks = Join-Path $HOME 'tempo-upload.jks'
$props = Join-Path $HOME '.gradle\gradle.properties'
if (Test-Path $jks) { throw "Ya existe $jks. No la sobrescribo: si la pierdes no podras actualizar la app." }

$p1 = Read-Host 'Elige una clave secreta (min. 6 caracteres)' -AsSecureString
$p2 = Read-Host 'Repitela' -AsSecureString
$pass = [Net.NetworkCredential]::new('', $p1).Password
if ($pass -ne [Net.NetworkCredential]::new('', $p2).Password) { throw 'Las claves no coinciden.' }
if ($pass.Length -lt 6) { throw 'Minimo 6 caracteres.' }

& keytool -genkeypair -keystore $jks -alias tempo -keyalg RSA -keysize 2048 -validity 10000 `
  -storetype PKCS12 -storepass $pass -keypass $pass -dname 'CN=Chedex Tempo, O=Chedex, C=ES'
if ($LASTEXITCODE) { throw 'keytool fallo.' }

New-Item -ItemType Directory -Force (Split-Path $props) | Out-Null
$lines = @(
  "TEMPO_UPLOAD_STORE_FILE=$($jks -replace '\\','/')",
  "TEMPO_UPLOAD_STORE_PASSWORD=$pass",
  'TEMPO_UPLOAD_KEY_ALIAS=tempo',
  "TEMPO_UPLOAD_KEY_PASSWORD=$pass"
)
Add-Content -Path $props -Value $lines -Encoding ascii
Write-Host "`nListo. Clave: $jks" -ForegroundColor Green
Write-Host 'Haz copia de ese archivo y de la clave secreta (USB, gestor de claves). Luego avisa a Claude.'
