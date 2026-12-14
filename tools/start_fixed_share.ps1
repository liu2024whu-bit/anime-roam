param([Parameter(Mandatory = $true)][string]$PythonExecutable)

$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$config = Get-Content -Raw -LiteralPath (Join-Path $project '.work/share-devtunnel.json') | ConvertFrom-Json
$tunnel = [string]$config.tunnelId
$hostname = [string]$config.hostname
if ($tunnel -cnotmatch '^[a-z0-9][a-z0-9.-]{2,127}$' -or
    $hostname -cnotmatch '^[a-z0-9-]+-4176\.[a-z0-9-]+\.devtunnels\.ms$') {
    throw '固定分享配置有误。'
}

$client = (Get-Command devtunnel.exe -ErrorAction SilentlyContinue).Source
if (-not $client) { $client = $env:ROAM_DEVTUNNEL }
if (-not $client -or -not (Test-Path -LiteralPath $client -PathType Leaf)) {
    throw '请安装微软官方 Dev Tunnels 客户端。'
}
$signature = Get-AuthenticodeSignature -LiteralPath $client
if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'Microsoft Corporation') {
    throw '微软客户端的签名未通过验证。'
}

$ErrorActionPreference = 'Continue'
$portResult = @(& $client port list $tunnel --json 2>&1)
$portExit = $LASTEXITCODE
$ErrorActionPreference = 'Stop'
if ($portExit -ne 0) { throw '暂时无法读取固定隧道，请检查微软客户端的官方授权。' }
$portData = ($portResult -join "`n") | ConvertFrom-Json
$ports = if ($null -ne $portData.ports) { @($portData.ports) } else { @($portData) }
if (@($ports).Count -ne 1 -or $ports.portNumber -ne 4176 -or $ports.protocol -ne 'http') {
    throw '固定隧道只应登记 4176 这个分享端口。'
}

$start = New-Object System.Diagnostics.ProcessStartInfo
$start.FileName = $PythonExecutable
$start.WorkingDirectory = $project
$start.Arguments = "-u -X utf8 server.py --dev-origin $hostname"
$start.UseShellExecute = $false
$start.CreateNoWindow = $true
$start.RedirectStandardOutput = $true
$origin = [System.Diagnostics.Process]::Start($start)

try {
    $read = $origin.StandardOutput.ReadLineAsync()
    if (-not $read.Wait(12000) -or $read.Result -cnotmatch '^[a-zA-Z0-9_-]{22}$') {
        throw '无法启动访客网关。请检查 Waitress 和 4176 端口。'
    }
    $instance = $read.Result
    $url = "https://$hostname"
    $verified = $false
    Write-Host '正在核对固定地址的 HTTPS 连接…'
    $ErrorActionPreference = 'Continue'
    & $client host $tunnel --host-header unchanged --origin-header unchanged 2>&1 | ForEach-Object {
        if (-not $verified -and ([string]$_).Contains($url)) {
            for ($attempt = 0; $attempt -lt 8; $attempt++) {
                try {
                    $response = Invoke-WebRequest -Uri "$url/api/online-services" -UseBasicParsing -TimeoutSec 4 -MaximumRedirection 0 -ErrorAction Stop
                    $state = $response.Content | ConvertFrom-Json
                    $verified = $response.Headers['X-Roam-Share-Instance'] -eq $instance -and
                        $state.sharing -eq $true -and $state.map -eq $false -and $state.ai -eq $false
                    if ($verified) { break }
                } catch { }
                Start-Sleep -Milliseconds 500
            }
            if (-not $verified) { throw '固定地址暂未连上本机访客网关。' }
            Write-Host "固定分享已就绪 $url/#/"
            Write-Host '保持此窗口运行可继续分享，按 Ctrl+C 暂停。下次启动仍使用原地址。'
        }
    }
    $ErrorActionPreference = 'Stop'
    if (-not $verified) { throw '微软隧道未能启动。请检查网络和官方授权。' }
    Write-Host '固定分享已暂停。'
} finally {
    if (-not $origin.HasExited) { $origin.Kill(); $origin.WaitForExit() }
    $origin.Dispose()
}
