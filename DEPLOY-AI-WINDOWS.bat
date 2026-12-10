@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title RTIAssist - Deploy AI Layer

echo ============================================================
echo  RTIAssist - AI layer deployment (Supabase Edge Function)
echo ============================================================
echo.
echo This script will:
echo   1. log in to Supabase
echo   2. link this folder to your project
echo   3. store your Groq/Gemini keys as Supabase secrets
echo   4. deploy the ai-rti function
echo   5. turn on VITE_AI_ENABLED in .env
echo.
echo BEFORE continuing, run supabase/ai_schema.sql in the Supabase
echo SQL editor: Dashboard -^> SQL -^> New query.
echo.
pause

where npx >nul 2>nul
if errorlevel 1 (
  echo.
  echo Node.js/npx not found. Install Node.js LTS from https://nodejs.org
  echo.
  pause
  exit /b 1
)

set /p REF=Supabase project ref (from https://PROJECT-REF.supabase.co): 
if "%REF%"=="" (
  echo Project ref is required.
  pause
  exit /b 1
)

call npx --yes supabase login
if errorlevel 1 goto :fail
call npx --yes supabase link --project-ref %REF%
if errorlevel 1 goto :fail

echo.
echo Get a free Groq key at https://console.groq.com/keys
set /p GROQ=Groq API key (leave blank to skip): 
if not "%GROQ%"=="" (
  call npx --yes supabase secrets set GROQ_API_KEY=%GROQ% --project-ref %REF%
  if errorlevel 1 goto :fail
)

echo.
echo Get a free Gemini key at https://aistudio.google.com/app/apikey
set /p GEMINI=Gemini API key (leave blank to skip): 
if not "%GEMINI%"=="" (
  call npx --yes supabase secrets set GEMINI_API_KEY=%GEMINI% --project-ref %REF%
  if errorlevel 1 goto :fail
)

if "%GROQ%%GEMINI%"=="" (
  echo.
  echo You must set at least one provider key.
  echo.
  pause
  exit /b 1
)

call npx --yes supabase functions deploy ai-rti --no-verify-jwt --project-ref %REF%
if errorlevel 1 goto :fail

powershell -NoProfile -Command "$p='.env'; if (-not (Test-Path $p)) { Copy-Item '.env.example' $p }; $c=Get-Content $p; if ($c -match '^VITE_AI_ENABLED=') { $c = $c -replace '^VITE_AI_ENABLED=.*','VITE_AI_ENABLED=true' } else { $c += 'VITE_AI_ENABLED=true' }; Set-Content $p $c -Encoding ASCII"

echo.
echo ============================================================
echo  DONE. Local .env now has VITE_AI_ENABLED=true.
echo ============================================================
echo.
echo Next (for the live site):
echo   Vercel -^> Project -^> Settings -^> Environment Variables
echo   Add VITE_AI_ENABLED = true, then Redeploy.
echo.
echo Then log in, create a case, and open the draft:
echo   - you should see the "AI assessment" card
echo   - click "Improve with AI" in the draft preview
echo.
echo Full guide: supabase/functions/ai-rti/README.md
echo.
pause
exit /b 0

:fail
echo.
echo Something failed. Read the message above and try again.
echo.
pause
exit /b 1
