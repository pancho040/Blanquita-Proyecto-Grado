# Instalador inicial y lanzador local para Papelera Blanquita (Backend, Frontend y Movil)
# Compatible con Windows PowerShell 5.1+

$ErrorActionPreference = "Continue"
$RootDir = $PSScriptRoot
$BackendDir = Join-Path $RootDir "Blanquita-Backend"
$FrontendDir = Join-Path $RootDir "Blanquita-Frontend"
$MobileDir = Join-Path $RootDir "Blanquita-Mobile"
$MobileConfigPath = Join-Path $MobileDir "src\constants\Config.js"

$VenvPython = Join-Path $BackendDir ".venv\Scripts\python.exe"
$VenvUvicorn = Join-Path $BackendDir ".venv\Scripts\uvicorn.exe"
$RenderUrl = "https://blanquita-proyecto-grado-9f7j.onrender.com"

# Evitar que la consola se congele al hacer clic (QuickEdit)
$DisableQuickEditCode = @'
$sig = '[DllImport("kernel32.dll")] public static extern IntPtr GetStdHandle(int n); [DllImport("kernel32.dll")] public static extern bool GetConsoleMode(IntPtr h, out uint m); [DllImport("kernel32.dll")] public static extern bool SetConsoleMode(IntPtr h, uint m);'
$k32 = Add-Type -MemberDefinition $sig -Name 'K32QE' -Namespace 'Win32' -PassThru
$h = $k32::GetStdHandle(-10)
[uint32]$mode = 0
if ($k32::GetConsoleMode($h, [ref]$mode)) { $k32::SetConsoleMode($h, ($mode -band (-bnot 0x0040)) -bor 0x0080) | Out-Null }
'@
try { Invoke-Expression $DisableQuickEditCode } catch {}

$script:Processes = @{
    Backend  = $null
    Frontend = $null
    Mobile   = $null
}

function Refresh-SessionPath {
    $machinePath = [Environment]::GetEnvironmentVariable("Path", "Machine")
    $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
    $env:Path = "$machinePath;$userPath"
}

function Get-LocalIPv4 {
    try {
        $ip = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
            Where-Object {
                $_.IPAddress -notlike "127.*" -and
                $_.IPAddress -notlike "169.254.*" -and
                $_.PrefixOrigin -ne "WellKnown"
            } |
            Select-Object -First 1 -ExpandProperty IPAddress
        if ($ip) { return $ip }
    } catch {}
    return "127.0.0.1"
}

function Find-WorkingPython {
    $candidates = @(
        @{ Cmd = "python"; Args = @("--version") },
        @{ Cmd = "py";     Args = @("-3.13", "--version") },
        @{ Cmd = "py";     Args = @("-3.12", "--version") },
        @{ Cmd = "py";     Args = @("-3", "--version") }
    )
    foreach ($c in $candidates) {
        if (-not (Get-Command $c.Cmd -ErrorAction SilentlyContinue)) { continue }
        $out = & $c.Cmd @($c.Args) 2>&1 | Out-String
        if ($LASTEXITCODE -eq 0 -and $out -match "Python\s+(\d+)\.(\d+)\.(\d+)") {
            $ver = [version]"$($Matches[1]).$($Matches[2]).$($Matches[3])"
            if ($ver -ge [version]"3.11.0") {
                return @{ Cmd = $c.Cmd; PrefixArgs = ($c.Args | Where-Object { $_ -ne "--version" }); Version = $ver }
            }
        }
    }
    return $null
}

function Find-WorkingNode {
    if (-not (Get-Command "node" -ErrorAction SilentlyContinue)) { return $null }
    $out = (& node -v 2>&1 | Out-String).Trim()
    if ($LASTEXITCODE -eq 0 -and $out -match "v?(\d+)\.(\d+)\.(\d+)") {
        $ver = [version]"$($Matches[1]).$($Matches[2]).$($Matches[3])"
        return $ver
    }
    return $null
}

function Install-PrereqsIfNeeded {
    $hasGit = [bool](Get-Command "git" -ErrorAction SilentlyContinue)
    $pyInfo = Find-WorkingPython
    $nodeVer = Find-WorkingNode
    $nodeOk = ($null -ne $nodeVer -and $nodeVer -ge [version]"22.12.0")

    Write-Host ""
    Write-Host "--- Verificando requisitos del sistema ---" -ForegroundColor Cyan
    Write-Host ("  Git    : " + $(if ($hasGit) { "OK" } else { "FALTA" }))
    Write-Host ("  Python : " + $(if ($pyInfo) { "OK ($($pyInfo.Version))" } else { "FALTA o < 3.11 (se requiere 3.11 - 3.13)" }))
    Write-Host ("  Node   : " + $(if ($nodeOk) { "OK (v$nodeVer)" } elseif ($nodeVer) { "DESACTUALIZADO (v$nodeVer; se requiere >= 22.12.0)" } else { "FALTA (se requiere >= 22.12.0)" }))

    if ($hasGit -and $pyInfo -and $nodeOk) {
        return $true
    }

    $hasWinget = [bool](Get-Command "winget" -ErrorAction SilentlyContinue)
    if (-not $hasWinget) {
        Write-Host ""
        Write-Host "[AVISO] Falta algun requisito y 'winget' no esta disponible en esta PC." -ForegroundColor Yellow
        Write-Host "  Instala manualmente:" -ForegroundColor Yellow
        if (-not $hasGit)  { Write-Host "   - Git        : https://git-scm.com/download/win" }
        if (-not $pyInfo)  { Write-Host "   - Python 3.13: https://www.python.org/downloads/ (marca 'Add python.exe to PATH')" }
        if (-not $nodeOk)  { Write-Host "   - Node 22 LTS: https://nodejs.org/" }
        return $false
    }

    $resp = (Read-Host "`nDeseas instalar automaticamente lo que falta usando winget? (S/N)").Trim().ToUpper()
    if ($resp -ne "S" -and $resp -ne "SI") {
        return $false
    }

    if (-not $hasGit) {
        Write-Host "Instalando Git..." -ForegroundColor Cyan
        & winget install --id Git.Git -e --accept-package-agreements --accept-source-agreements
    }
    if (-not $pyInfo) {
        Write-Host "Instalando Python 3.13..." -ForegroundColor Cyan
        & winget install --id Python.Python.3.13 -e --accept-package-agreements --accept-source-agreements
    }
    if (-not $nodeOk) {
        Write-Host "Instalando Node.js LTS (v22+)..." -ForegroundColor Cyan
        & winget install --id OpenJS.NodeJS.LTS -e --accept-package-agreements --accept-source-agreements
    }

    Refresh-SessionPath
    $pyCheck = Find-WorkingPython
    $nodeCheck = Find-WorkingNode
    if (-not $pyCheck -or -not $nodeCheck -or $nodeCheck -lt [version]"22.12.0") {
        Write-Host "[AVISO] Se instalaron herramientas; si Windows aun no reconoce el PATH, cierra y vuelve a abrir setup-blanquita.bat." -ForegroundColor Yellow
        return $false
    }
    return $true
}

function Initialize-EnvFromExample {
    param(
        [string]$FolderPath,
        [string]$Label
    )
    $envPath = Join-Path $FolderPath ".env"
    $examplePath = Join-Path $FolderPath ".env.example"
    if (Test-Path $envPath) {
        Write-Host "  [$Label] .env ya existe (se conserva intacto)." -ForegroundColor Green
        return
    }
    if (Test-Path $examplePath) {
        Copy-Item -Path $examplePath -Destination $envPath
        Write-Host "  [$Label] Se creo .env desde .env.example (DEBES llenar las credenciales reales antes de iniciar)." -ForegroundColor Yellow
    } else {
        Write-Host "  [$Label] No se encontro .env ni .env.example." -ForegroundColor Red
    }
}

function Get-EnvHealthIssues {
    param(
        [string]$EnvPath,
        [string[]]$RequiredKeys
    )
    $issues = @()
    if (-not (Test-Path $EnvPath)) {
        return @("No existe archivo .env")
    }
    $map = @{}
    foreach ($line in (Get-Content $EnvPath)) {
        if ($line -match '^\s*([A-Za-z0-9_]+)\s*=(.*)$') {
            $map[$Matches[1].Trim()] = $Matches[2].Trim()
        }
    }
    foreach ($k in $RequiredKeys) {
        if (-not $map.ContainsKey($k) -or [string]::IsNullOrWhiteSpace($map[$k])) {
            $issues += "Falta valor para $k"
        } elseif ($map[$k] -match '\[PROYECTO\]|\[PASSWORD\]|\[HOST\]|_aqui$') {
            $issues += "$k aun tiene valor plantilla ($($map[$k]))"
        }
    }
    return $issues
}

function Install-AllDependencies {
    if (-not (Install-PrereqsIfNeeded)) {
        Read-Host "`nPresiona Enter para volver al menu"
        return
    }

    $pyInfo = Find-WorkingPython
    if (-not $pyInfo) {
        Write-Host "[ERROR] No se encontro Python >= 3.11 operativo." -ForegroundColor Red
        Read-Host "`nPresiona Enter para continuar"
        return
    }

    Write-Host ""
    Write-Host "=== [1/3] Configurando Blanquita-Backend ===" -ForegroundColor Cyan
    if (-not (Test-Path $VenvPython)) {
        Write-Host "Creando entorno virtual .venv..."
        $venvArgs = @($pyInfo.PrefixArgs) + @("-m", "venv", (Join-Path $BackendDir ".venv"))
        & $pyInfo.Cmd @venvArgs
        if ($LASTEXITCODE -ne 0) {
            Write-Host "[ERROR] No se pudo crear .venv." -ForegroundColor Red
            Read-Host "`nPresiona Enter para continuar"
            return
        }
    } else {
        Write-Host "Entorno virtual .venv ya existe." -ForegroundColor Green
    }

    Write-Host "Instalando dependencias Python (requirements.txt)..."
    & $VenvPython -m pip install --upgrade pip
    & $VenvPython -m pip install -r (Join-Path $BackendDir "requirements.txt")
    if ($LASTEXITCODE -ne 0) {
        Write-Host "[ERROR] Fallo pip install en Blanquita-Backend." -ForegroundColor Red
        Read-Host "`nPresiona Enter para continuar"
        return
    }
    Initialize-EnvFromExample -FolderPath $BackendDir -Label "Backend"

    Write-Host ""
    Write-Host "=== [2/3] Configurando Blanquita-Frontend ===" -ForegroundColor Cyan
    Push-Location $FrontendDir
    try {
        & npm.cmd install
        if ($LASTEXITCODE -ne 0) {
            Write-Host "[ERROR] Fallo npm install en Blanquita-Frontend." -ForegroundColor Red
            return
        }
    } finally {
        Pop-Location
    }
    Initialize-EnvFromExample -FolderPath $FrontendDir -Label "Frontend"

    Write-Host ""
    Write-Host "=== [3/3] Configurando Blanquita-Mobile ===" -ForegroundColor Cyan
    Push-Location $MobileDir
    try {
        & npm.cmd install --legacy-peer-deps
        if ($LASTEXITCODE -ne 0) {
            Write-Host "[ERROR] Fallo npm install en Blanquita-Mobile." -ForegroundColor Red
            return
        }
    } finally {
        Pop-Location
    }

    Write-Host ""
    Write-Host "==========================================================" -ForegroundColor Green
    Write-Host "  INSTALACION COMPLETADA" -ForegroundColor Green
    Write-Host "==========================================================" -ForegroundColor Green
    Show-EnvSummary
    Read-Host "`nPresiona Enter para volver al menu"
}

function Show-EnvSummary {
    $backIssues = Get-EnvHealthIssues -EnvPath (Join-Path $BackendDir ".env") -RequiredKeys @(
        "DATABASE_URL", "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "INTERNAL_PROXY_SECRET", "JWT_SECRET"
    )
    $frontIssues = Get-EnvHealthIssues -EnvPath (Join-Path $FrontendDir ".env") -RequiredKeys @(
        "BACKEND_URL", "SUPABASE_URL", "SECRET_KEY", "INTERNAL_PROXY_SECRET"
    )

    Write-Host ""
    Write-Host "--- Estado de archivos .env ---" -ForegroundColor Cyan
    if ($backIssues.Count -eq 0) {
        Write-Host "  Backend  (.env) : OK" -ForegroundColor Green
    } else {
        Write-Host "  Backend  (.env) : REVISAR" -ForegroundColor Yellow
        foreach ($i in $backIssues) { Write-Host "    - $i" -ForegroundColor Yellow }
    }
    if ($frontIssues.Count -eq 0) {
        Write-Host "  Frontend (.env) : OK" -ForegroundColor Green
    } else {
        Write-Host "  Frontend (.env) : REVISAR" -ForegroundColor Yellow
        foreach ($i in $frontIssues) { Write-Host "    - $i" -ForegroundColor Yellow }
    }
}

function Get-MobileApiUrl {
    if (-not (Test-Path $MobileConfigPath)) { return "(no encontrado)" }
    foreach ($line in (Get-Content $MobileConfigPath)) {
        if ($line -match '^\s*API_BASE_URL:\s*"([^"]+)"') {
            return $Matches[1]
        }
    }
    return "(desconocido)"
}

function Set-MobileApiTarget {
    if (-not (Test-Path $MobileConfigPath)) {
        Write-Host "[ERROR] No se encontro $MobileConfigPath" -ForegroundColor Red
        Start-Sleep -Seconds 1
        return
    }
    $lanIp = Get-LocalIPv4
    $localUrl = "http://${lanIp}:8000"
    $actual = Get-MobileApiUrl

    Write-Host ""
    Write-Host "URL actual en Blanquita-Mobile: $actual" -ForegroundColor Cyan
    Write-Host "  [1] Apuntar a Render ($RenderUrl)"
    Write-Host "  [2] Apuntar a esta PC en red local ($localUrl)"
    Write-Host "  [0] Cancelar"
    $choice = (Read-Host "Elige destino").Trim()

    $targetUrl = $null
    if ($choice -eq "1") { $targetUrl = $RenderUrl }
    elseif ($choice -eq "2") { $targetUrl = $localUrl }
    else { return }

    $lines = Get-Content $MobileConfigPath
    $updated = @()
    $replaced = $false
    foreach ($line in $lines) {
        if (-not $replaced -and $line -match '^(\s*)API_BASE_URL:\s*"[^"]+"(.*)$') {
            $updated += "$($Matches[1])API_BASE_URL: `"$targetUrl`"$($Matches[2])"
            $replaced = $true
        } else {
            $updated += $line
        }
    }
    if ($replaced) {
        [System.IO.File]::WriteAllLines($MobileConfigPath, $updated)
        Write-Host "Config.js actualizado a: $targetUrl" -ForegroundColor Green
    } else {
        Write-Host "[AVISO] No se encontro linea activa API_BASE_URL en Config.js." -ForegroundColor Yellow
    }
    Start-Sleep -Seconds 1
}

function Test-ServiceRunning {
    param([string]$Name)
    $proc = $script:Processes[$Name]
    if ($null -eq $proc) { return $false }
    try {
        $live = Get-Process -Id $proc.Id -ErrorAction Stop
        return ($null -ne $live -and -not $live.HasExited)
    } catch {
        $script:Processes[$Name] = $null
        return $false
    }
}

function Stop-ServiceTree {
    param([string]$Name)
    $proc = $script:Processes[$Name]
    if ($null -ne $proc) {
        try { & taskkill.exe /PID $proc.Id /T /F 2>&1 | Out-Null } catch {}
        $script:Processes[$Name] = $null
    }
}

function Start-ConsoleService {
    param([string]$Title, [string]$WorkDir, [string]$Command)
    $psCmd = @"
`$Host.UI.RawUI.WindowTitle = '$Title'
$DisableQuickEditCode
Set-Location -LiteralPath '$WorkDir'
$Command
"@
    $bytes = [System.Text.Encoding]::Unicode.GetBytes($psCmd)
    $encoded = [Convert]::ToBase64String($bytes)
    return Start-Process -FilePath "powershell.exe" -ArgumentList "-NoProfile", "-ExecutionPolicy", "Bypass", "-NoExit", "-EncodedCommand", $encoded -WorkingDirectory $WorkDir -PassThru
}

function Start-Backend {
    if (Test-ServiceRunning "Backend") {
        Write-Host "Backend ya esta corriendo." -ForegroundColor Yellow
        Start-Sleep -Seconds 1
        return
    }
    if (-not (Test-Path $VenvUvicorn)) {
        Write-Host "[ERROR] Falta .venv/uvicorn. Ejecuta primero la opcion [1] Instalar todo." -ForegroundColor Red
        Start-Sleep -Seconds 2
        return
    }
    $script:Processes["Backend"] = Start-ConsoleService `
        -Title "Blanquita - Backend (:8000)" `
        -WorkDir $BackendDir `
        -Command "& '$VenvUvicorn' app.main:app --host 0.0.0.0 --port 8000 --reload --reload-dir app --timeout-graceful-shutdown 3 --no-use-colors"
}

function Start-Frontend {
    if (Test-ServiceRunning "Frontend") {
        Write-Host "Frontend ya esta corriendo." -ForegroundColor Yellow
        Start-Sleep -Seconds 1
        return
    }
    if (-not (Test-Path (Join-Path $FrontendDir "node_modules"))) {
        Write-Host "[ERROR] Falta Blanquita-Frontend/node_modules. Ejecuta primero la opcion [1] Instalar todo." -ForegroundColor Red
        Start-Sleep -Seconds 2
        return
    }
    $script:Processes["Frontend"] = Start-ConsoleService `
        -Title "Blanquita - Frontend (:4321)" `
        -WorkDir $FrontendDir `
        -Command "npm run dev"
}

function Start-Mobile {
    if (Test-ServiceRunning "Mobile") {
        Write-Host "Movil (Expo) ya esta corriendo." -ForegroundColor Yellow
        Start-Sleep -Seconds 1
        return
    }
    if (-not (Test-Path (Join-Path $MobileDir "node_modules"))) {
        Write-Host "[ERROR] Falta Blanquita-Mobile/node_modules. Ejecuta primero la opcion [1] Instalar todo." -ForegroundColor Red
        Start-Sleep -Seconds 2
        return
    }
    $script:Processes["Mobile"] = Start-ConsoleService `
        -Title "Blanquita - Movil (Expo)" `
        -WorkDir $MobileDir `
        -Command "npx expo start"
}

function Show-Panel {
    Clear-Host
    $Host.UI.RawUI.WindowTitle = "Blanquita - Instalador y Lanzador"
    $lanIp = Get-LocalIPv4

    $stBack  = if (Test-ServiceRunning "Backend")  { "ACTIVO" } else { "DETENIDO" }
    $stFront = if (Test-ServiceRunning "Frontend") { "ACTIVO" } else { "DETENIDO" }
    $stMob   = if (Test-ServiceRunning "Mobile")   { "ACTIVO" } else { "DETENIDO" }
    $mobileApi = Get-MobileApiUrl

    Write-Host "==========================================================" -ForegroundColor Cyan
    Write-Host "   SISTEMA BLANQUITA - INSTALADOR Y LANZADOR LOCAL" -ForegroundColor White
    Write-Host "==========================================================" -ForegroundColor Cyan
    Write-Host ""
    Write-Host -NoNewline "  Backend  (FastAPI :8000) : "
    Write-Host $stBack -ForegroundColor $(if ($stBack -eq "ACTIVO") { "Green" } else { "DarkGray" })
    Write-Host -NoNewline "  Frontend (Astro   :4321) : "
    Write-Host $stFront -ForegroundColor $(if ($stFront -eq "ACTIVO") { "Green" } else { "DarkGray" })
    Write-Host -NoNewline "  Movil    (Expo)          : "
    Write-Host $stMob -ForegroundColor $(if ($stMob -eq "ACTIVO") { "Green" } else { "DarkGray" })
    Write-Host "  API Movil Config.js      : $mobileApi" -ForegroundColor Gray
    Write-Host ""
    Write-Host "  URLs locales:" -ForegroundColor Gray
    Write-Host "    Frontend : http://localhost:4321" -ForegroundColor Gray
    Write-Host "    API Docs : http://localhost:8000/documentacion" -ForegroundColor Gray
    Write-Host "    Red LAN  : http://${lanIp}:8000" -ForegroundColor Gray
    Write-Host ""
    Write-Host "----------------------------------------------------------" -ForegroundColor DarkGray
    Write-Host "  [1] Instalar / Reparar todo (primera vez en PC nueva)" -ForegroundColor Yellow
    Write-Host "  [2] Iniciar Backend (FastAPI :8000)"
    Write-Host "  [3] Iniciar Frontend Web (Astro :4321)"
    Write-Host "  [4] Iniciar Movil (Expo)"
    Write-Host "  [5] Iniciar TODO (Backend + Frontend + Movil)" -ForegroundColor Green
    Write-Host "  [6] Abrir Frontend en navegador"
    Write-Host "  [7] Verificar .env / Cambiar API del Movil (Render vs Local)"
    Write-Host "  [8] Detener todos los servicios y salir"
    Write-Host "  [R] Actualizar estado"
    Write-Host "----------------------------------------------------------" -ForegroundColor DarkGray
    Write-Host ""
}

try {
    while ($true) {
        Show-Panel
        $opt = (Read-Host "Elige una opcion").Trim().ToUpper()

        switch ($opt) {
            "1" { Install-AllDependencies }
            "2" { Start-Backend; Start-Sleep -Milliseconds 600 }
            "3" { Start-Frontend; Start-Sleep -Milliseconds 600 }
            "4" { Start-Mobile; Start-Sleep -Milliseconds 600 }
            "5" {
                Start-Backend
                Start-Sleep -Milliseconds 800
                Start-Frontend
                Start-Sleep -Milliseconds 600
                Start-Mobile
                Start-Sleep -Milliseconds 600
            }
            "6" { Start-Process "http://localhost:4321" }
            "7" {
                Show-EnvSummary
                Set-MobileApiTarget
            }
            "8" {
                Write-Host "Cerrando Backend, Frontend y Movil..." -ForegroundColor Yellow
                Stop-ServiceTree "Mobile"
                Stop-ServiceTree "Frontend"
                Stop-ServiceTree "Backend"
                Write-Host "Todo cerrado correctamente." -ForegroundColor Green
                Start-Sleep -Milliseconds 700
                break
            }
            "R" { continue }
            default {
                Write-Host "Opcion no valida." -ForegroundColor Red
                Start-Sleep -Milliseconds 700
            }
        }

        if ($opt -eq "8") { break }
    }
} finally {
    Stop-ServiceTree "Mobile"
    Stop-ServiceTree "Frontend"
    Stop-ServiceTree "Backend"
}
