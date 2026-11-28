@echo off
chcp 65001 > nul
title 🇺🇸 미국주식 윌리엄 오닐 자동매매 봇 (한국투자증권)
cd /d "%~dp0"
echo ========================================================
echo   🇺🇸 미국주식 윌리엄 오닐 자동매매 봇 시작
echo   - 미국 정규장(평일 09:30~15:55 NY, 서머타임 자동) 감지
echo   - 종료하려면 Ctrl+C 를 누르세요.
echo ========================================================
python run_realtime_bot.py --market us --interval 60 --live-order --push-github --respect-market-hours
pause
