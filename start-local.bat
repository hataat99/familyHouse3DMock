@echo off
setlocal EnableExtensions DisableDelayedExpansion
cd /d "%~dp0" || exit /b 1
where go.exe >nul 2>&1 || goto :missing
where node.exe >nul 2>&1 || goto :missing
where npm.cmd >nul 2>&1 || goto :missing
if defined K_SERVICE (
  echo This launcher is for local development only.
  goto :error
)
node -e "const net=require('net');for(const port of [8080,5173]){const s=net.createServer();s.on('error',e=>{console.error('Port',port,e.code);process.exitCode=1});s.listen(port,'127.0.0.1',()=>s.close())}"
if errorlevel 1 (
  echo Close any previous local servers and try again.
  goto :error
)
if /i "%~1"=="--check" exit /b 0
if not exist "frontend\node_modules\.bin\vite.cmd" (
  echo Installing frontend dependencies...
  pushd frontend || goto :error
  call npm.cmd ci
  if errorlevel 1 goto :error
  popd
)
set "AUTH_MODE=off"
set "PORT=8080"
echo Starting API. Close the API window when finished.
start "FamilyHouse - API" /D "%~dp0backend" "%ComSpec%" /k go run ./cmd/server
if errorlevel 1 goto :error
set "ANTHROPIC_API_KEY="
echo Waiting for the API on 127.0.0.1:8080 ...
node -e "const http=require('http'),end=Date.now()+180000;function retry(){if(Date.now()>end)process.exit(1);setTimeout(check,1000)}function check(){http.get('http://127.0.0.1:8080/api/health',{timeout:2000},r=>{let b='';r.on('data',c=>b+=c);r.on('end',()=>{try{if(r.statusCode===200 && JSON.parse(b).status==='ok')process.exit(0)}catch{}retry()})}).on('timeout',function(){this.destroy()}).on('error',retry)}check()"
if errorlevel 1 (
  echo API did not become ready. Check the FamilyHouse - API window.
  goto :error
)
cd /d "%~dp0frontend" || goto :error
echo Opening http://127.0.0.1:5173/ - Stop both servers with Ctrl+C.
call npm.cmd run dev -- --host 127.0.0.1 --strictPort --open
if errorlevel 1 goto :error
exit /b 0

:missing
echo Install Go 1.26 or newer and Node.js with npm, then try again.
:error
pause
exit /b 1
