@echo off
rem PaperReader launcher: runs the bundled Node.js, data goes to %USERPROFILE%\PaperReader
title PaperReader - close this window to quit
if not defined PAPER_READER_HOME set "PAPER_READER_HOME=%USERPROFILE%\PaperReader"
set "DATA_DIR=%PAPER_READER_HOME%\data"
set "PAPERS_DIR=%PAPER_READER_HOME%\Papers"
set "PACKAGED=1"
set "OPEN_BROWSER=1"
if not exist "%PAPERS_DIR%" mkdir "%PAPERS_DIR%"
"%~dp0runtime\node.exe" "%~dp0app\server.js"
if errorlevel 1 pause
