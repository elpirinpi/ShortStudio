$ErrorActionPreference='Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
  if (-not $env:VITE_SUPABASE_URL -and -not (Test-Path '.env')) {throw 'Configura VITE_SUPABASE_URL y la clave pública en .env o en el entorno.'}
  npm.cmd ci --legacy-peer-deps; if ($LASTEXITCODE) {throw 'Error instalando dependencias'}
  npm.cmd --prefix electron ci --legacy-peer-deps; if ($LASTEXITCODE) {throw 'Error instalando Electron'}
  & '.\node_modules\.bin\vite.cmd' build --config admin/vite.config.ts; if ($LASTEXITCODE) {throw 'Error compilando el panel'}
  $version = node -p "require('./electron/node_modules/electron/package.json').version"
  & '.\electron\node_modules\.bin\electron-builder.cmd' --projectDir admin --win portable --x64 --publish never "-c.electronVersion=$version"; if ($LASTEXITCODE) {throw 'Error empaquetando el administrador'}
} finally {Pop-Location}
