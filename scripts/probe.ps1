param([string[]]$Urls = @('https://vercel.com/', 'https://neon.com/', 'https://developers.cloudflare.com/r2/'))
foreach ($url in $Urls) {
    if (([uri]$url).Scheme -ne 'https' -or ([uri]$url).Query -or ([uri]$url).UserInfo) { throw 'Public HTTPS URLs only' }
    foreach ($attempt in 1..3) {
        Write-Output "$(([uri]$url).Host) attempt=$attempt"
        curl.exe --noproxy '*' --silent --show-error --head --output NUL --connect-timeout 5 --max-time 10 --write-out "http=%{http_code} dns=%{time_namelookup} tls=%{time_appconnect} total=%{time_total}\n" -- $url
    }
}
