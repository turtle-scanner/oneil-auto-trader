@echo off
chcp 65001 > nul
title 🔄 국내/미국 시세·잔고 웹 대시보드 1회 즉시 동기화 (안전 모드)
cd /d "%~dp0"
echo ========================================================
echo   🔄 국내/미국 1회 스캔 및 GitHub 웹 대시보드 동기화
echo   - 주문은 전송하지 않습니다 (DRY-RUN 안전 모드)
echo ========================================================
python run_realtime_bot.py --market both --once --push-github
echo.
echo 동기화가 완료되었습니다! 약 40초 뒤 웹 대시보드에서 F5를 눌러주세요.
pause
