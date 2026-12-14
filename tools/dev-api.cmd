@echo off
cd /d %~dp0..
npm run dev:api > api.log 2>&1