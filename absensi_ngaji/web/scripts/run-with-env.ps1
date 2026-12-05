param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('staging', 'production')]
  [string]$Environment,

  [Parameter(Mandatory = $true)]
  [ValidateSet('dev', 'build', 'start', 'lint', 'test', 'test:rls')]
  [string]$Command
)

$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$fileName = if ($Environment -eq 'staging') { '.env.staging.local' } else { '.env.local' }
$file = Join-Path $root $fileName
if (-not (Test-Path -LiteralPath $file)) {
  throw "File environment '$fileName' tidak ditemukan di $root"
}

$keys = @(
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  'NEXT_PUBLIC_SUPABASE_ANON_KEY'
)
$parsed = @{}

foreach ($line in Get-Content -LiteralPath $file) {
  if ($line -match '^\s*(#|$)') { continue }
  $parts = $line -split '=', 2
  if ($parts.Count -ne 2) { continue }
  $key = $parts[0].Trim()
  if ($keys -notcontains $key) { continue }
  $value = $parts[1].Trim()
  if ($value.Length -ge 2) {
    $first = $value.Substring(0, 1)
    $last = $value.Substring($value.Length - 1, 1)
    if (($first -eq '"' -and $last -eq '"') -or ($first -eq "'" -and $last -eq "'")) {
      $value = $value.Substring(1, $value.Length - 2)
    }
  }
  $parsed[$key] = $value
}

$url = if ($parsed.ContainsKey($keys[0])) { $parsed[$keys[0]] } else { '' }
$publishable = if ($parsed.ContainsKey($keys[1])) { $parsed[$keys[1]] } else { '' }
$anon = if ($parsed.ContainsKey($keys[2])) { $parsed[$keys[2]] } else { '' }

if ([string]::IsNullOrWhiteSpace($url)) {
  throw "Konfigurasi '$Environment' tidak lengkap: $($keys[0]) wajib diisi. Tidak ada fallback ke environment lain."
}
if ([string]::IsNullOrWhiteSpace($publishable) -and [string]::IsNullOrWhiteSpace($anon)) {
  throw "Konfigurasi '$Environment' tidak lengkap: isi $($keys[1]) atau $($keys[2]). Tidak ada fallback ke environment lain."
}
if ([string]::IsNullOrWhiteSpace($anon)) { $anon = $publishable }
if ([string]::IsNullOrWhiteSpace($publishable)) { $publishable = $anon }

$parsed[$keys[0]] = $url
$parsed[$keys[1]] = $publishable
$parsed[$keys[2]] = $anon

# Hapus dulu nilai process env dari environment/sesi sebelumnya, lalu isi
# seluruh kunci HANYA dari file environment yang dipilih. Next.js memakai
# process.env sebagai prioritas tertinggi, jadi .env.local tidak dipakai.
foreach ($key in $keys) {
  Remove-Item -Path "Env:$key" -ErrorAction SilentlyContinue
  Set-Item -Path "Env:$key" -Value $parsed[$key]
}

# Penanda build: start wajib memakai environment yang sama dengan build.
$marker = Join-Path $root '.next\absensi-env'
if ($Command -eq 'build' -and (Test-Path -LiteralPath $marker)) {
  Remove-Item -LiteralPath $marker -Force
}
if ($Command -eq 'start') {
  if (-not (Test-Path -LiteralPath $marker)) {
    throw "Tidak ada penanda environment di .next/absensi-env. Jalankan build dengan launcher ini terlebih dahulu."
  }
  $builtFor = (Get-Content -LiteralPath $marker -Raw).Trim()
  if ($builtFor -ne $Environment) {
    throw "Build dibuat untuk environment '$builtFor', tetapi start diminta untuk '$Environment'. Ulangi build dengan environment yang sama."
  }
}

Write-Output "Environment '$Environment' dipilih dari '$fileName'. Nilai kredensial tidak ditampilkan."
Set-Location -LiteralPath $root
& npm run $Command
$exitCode = $LASTEXITCODE
if ($Command -eq 'build' -and $exitCode -eq 0) {
  New-Item -ItemType Directory -Force -Path (Join-Path $root '.next') | Out-Null
  [System.IO.File]::WriteAllText($marker, $Environment)
}
if ($exitCode -ne 0) { exit $exitCode }
