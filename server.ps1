# Tiny local web server for the Conductor prototype (Windows built-in PowerShell, nothing to install)
param([switch]$NoBrowser)
$root = $PSScriptRoot
$port = 8765
$listener = New-Object System.Net.HttpListener
while ($true) {
  try { $listener.Prefixes.Clear(); $listener.Prefixes.Add("http://localhost:$port/"); $listener.Start(); break }
  catch { $port++; $listener = New-Object System.Net.HttpListener; if ($port -gt 8800) { throw } }
}
$url = "http://localhost:$port/"
Write-Host ""
Write-Host "  Conductor is running at $url"
Write-Host "  Keep this window open. Close it to stop."
Write-Host ""

# Prefer Chrome / Edge as a full-screen app window, else the default browser
$chrome = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe", "$env:LocalAppData\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if ($NoBrowser) { } elseif ($chrome) { Start-Process $chrome "--app=$url --start-fullscreen --autoplay-policy=no-user-gesture-required" } else { Start-Process $url }

$types = @{ ".html"="text/html; charset=utf-8"; ".js"="text/javascript"; ".mjs"="text/javascript"; ".wasm"="application/wasm"; ".task"="application/octet-stream"; ".css"="text/css"; ".png"="image/png"; ".svg"="image/svg+xml"; ".webp"="image/webp"; ".jpg"="image/jpeg"; ".json"="application/json"; ".woff2"="font/woff2" }
while ($listener.IsListening) {
  $ctx = $listener.GetContext()
  $path = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath)
  if ($path.EndsWith("/")) { $path += "index.html" }
  $file = [IO.Path]::GetFullPath((Join-Path $root $path.TrimStart("/")))
  $res = $ctx.Response
  try {
    if ($file.StartsWith($root) -and (Test-Path $file -PathType Leaf)) {
      $bytes = [IO.File]::ReadAllBytes($file)
      $ext = [IO.Path]::GetExtension($file).ToLower()
      $res.ContentType = if ($types.ContainsKey($ext)) { $types[$ext] } else { "application/octet-stream" }
      $res.ContentLength64 = $bytes.Length
      $res.OutputStream.Write($bytes, 0, $bytes.Length)
    } else { $res.StatusCode = 404 }
  } catch { } finally { $res.Close() }
}
