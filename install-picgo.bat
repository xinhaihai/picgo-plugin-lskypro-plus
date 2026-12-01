@echo off
setlocal EnableExtensions DisableDelayedExpansion

set "PACKAGE=%~dp0picgo-plugin-lskypro-plus-0.3.1.tgz"
set "PICGO_DIR=%APPDATA%\picgo"

if not exist "%PACKAGE%" (
    echo ERROR: Keep this BAT file next to picgo-plugin-lskypro-plus-0.3.1.tgz.
    pause
    exit /b 1
)

if not exist "%PICGO_DIR%\package.json" (
    echo ERROR: Open PicGo once to set it up, then quit it from the system tray.
    pause
    exit /b 1
)

where.exe /q npm.cmd
if errorlevel 1 (
    echo ERROR: npm.cmd was not found. Install Node.js with npm, then try again.
    pause
    exit /b 1
)

pushd "%PICGO_DIR%"
if errorlevel 1 (
    echo ERROR: Cannot open the PicGo configuration directory.
    pause
    exit /b 1
)

call npm.cmd install --ignore-scripts --no-audit --no-fund "%PACKAGE%"
set "RESULT=%ERRORLEVEL%"
popd

if "%RESULT%"=="0" (
    echo Installed successfully. Restart PicGo to use the plugin.
) else (
    echo ERROR: npm install failed. See the message above.
)
pause
exit /b %RESULT%
