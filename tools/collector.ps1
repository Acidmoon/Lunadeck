param([Parameter(Mandatory=$true)][string]$Config, [switch]$Once)
$ErrorActionPreference = 'Stop'
$configData = Get-Content -LiteralPath $Config -Raw -Encoding UTF8 | ConvertFrom-Json
$uri = [Uri]$configData.origin
if ($uri.Scheme -ne 'https' -or !$uri.Host -or $uri.UserInfo -or $uri.PathAndQuery -ne '/' -or $uri.Fragment) {
    throw 'Expected an HTTPS origin'
}
$endpoint = [Uri]::new($uri, '/api/collect')
$headers = @{ 'X-Lunadeck' = 'collector'; 'X-Node-Key' = $configData.key }
$drive = if ($configData.mount) { $configData.mount } else { $env:SystemDrive }
do {
    try {
        $os = Get-CimInstance -ClassName Win32_OperatingSystem
        $processors = Get-CimInstance -ClassName Win32_Processor
        $disk = Get-CimInstance -ClassName Win32_LogicalDisk | Where-Object { $_.DeviceID -eq $drive }
        $payload = @{
            cpu = ($processors | Measure-Object -Property LoadPercentage -Average).Average
            memory = [Math]::Round(100 * (1 - $os.FreePhysicalMemory / $os.TotalVisibleMemorySize), 1)
            disk = if ($disk.Size) { [Math]::Round(100 * (1 - $disk.FreeSpace / $disk.Size), 1) } else { $null }
            uptime = [Math]::Floor(((Get-Date) - $os.LastBootUpTime).TotalSeconds)
        } | ConvertTo-Json -Compress
        $null = Invoke-RestMethod -Uri $endpoint -Method Post -ContentType 'application/json' -Headers $headers -Body $payload -MaximumRedirection 0 -TimeoutSec 12
    } catch {
        Write-Warning 'Report unavailable'
        if ($Once) { exit 1 }
    }
    if (!$Once) { Start-Sleep -Seconds 30 }
} while (!$Once)
