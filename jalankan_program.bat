@echo off
setlocal
cd /d "%~dp0"
title Smart Factory Combined Version - START
color 0A

echo.
echo ==========================================
echo     SMART FACTORY - COMBINED VERSION
echo     Mortar ^& Bata Ringan AAC
echo ==========================================
echo.
echo Dashboard: http://localhost:3002
echo Login: admin / admin123
echo.

echo [1/4] Mengecek Node.js...
where node >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Node.js tidak ditemukan.
    echo Silakan install dari https://nodejs.org/
    pause & exit /b 1
)
echo [OK] Node.js terdeteksi.

echo [2/4] Mengecek file server...
if not exist "server.js" (
    echo [ERROR] File server.js tidak ditemukan.
    pause & exit /b 1
)
echo [OK] server.js ditemukan.

echo [3/4] Mengecek dependencies...
if not exist "node_modules" (
    echo [INFO] Menginstall dependencies...
    npm install
    if errorlevel 1 (
        echo [ERROR] npm install gagal.
        pause & exit /b 1
    )
)
echo [OK] Dependencies siap.

echo [4/4] Membersihkan port 3002...
for /f "tokens=5" %%P in ('netstat -ano ^| findstr ":3002" 2^>nul') do (
    taskkill /PID %%P /F >nul 2>&1
)
echo [OK] Port 3002 siap.

echo.
echo ==========================================
echo  Server sedang berjalan...
echo  Buka browser: http://localhost:3002
echo  Tekan Ctrl+C untuk menghentikan
echo ==========================================
echo.

node server.js

echo.
echo Server berhenti.
pause
    echo Silakan install Node.js dari https://nodejs.org/
    echo Setelah itu jalankan file ini lagi.
    echo.
    pause
    exit /b 1
)
echo [OK] Node.js terdeteksi.

echo [2/4] Mengecek file server...
if not exist "server.js" (
    echo [ERROR] File server.js tidak ditemukan di folder ini:
    echo %cd%
    echo.
    pause
    exit /b 1
)
echo [OK] server.js ditemukan.

echo [3/4] Menyiapkan port 3000...
set "PORT_PID="
for /f "tokens=5" %%P in ('netstat -ano ^| findstr ":3000"') do (
    set "PORT_PID=%%P"
    echo Menutup proses PID %%P yang memakai port 3000...
    taskkill /PID %%P /F >nul 2>&1
)
if not defined PORT_PID (
    echo Port 3000 sudah kosong.
)
echo [OK] Port 3000 siap dipakai.

echo [4/4] Menjalankan server...
echo Jendela ini akan tetap terbuka selama server aktif.
echo Tekan Ctrl+C untuk menghentikan server.
echo.
node server.js

echo.
echo Server berhenti.
pause
