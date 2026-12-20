@echo off
rem Installs pgvector 0.8.7 (pre-built for PostgreSQL 16, Windows x64) into PostgreSQL 16.
rem Right-click this file -> "Run as administrator".
setlocal
set "PG=C:\Program Files\PostgreSQL\16"
if not exist "%PG%\lib\" (
  echo PostgreSQL 16 not found in "%PG%". Edit PG= in this file to your PostgreSQL 16 folder.
  pause
  exit /b 1
)
copy /Y "%~dp0lib\vector.dll" "%PG%\lib\" || goto :fail
copy /Y "%~dp0share\extension\vector*" "%PG%\share\extension\" || goto :fail
echo.
echo pgvector installed. Now in pgAdmin (PostgreSQL 16 server) run:  CREATE EXTENSION vector;
echo or simply run jobwork_vectors_postgres.sql again.
pause
exit /b 0
:fail
echo Copy failed - run this file as administrator.
pause
exit /b 1
