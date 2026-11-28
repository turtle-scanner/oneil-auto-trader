@echo off
chcp 65001 > nul
title 🇰🇷 국내주식 윌리엄 오닐 자동매매 봇 (한국투자증권)
cd /d "%~dp0"
echo ========================================================
echo   🇰🇷 국내주식 윌리엄 오닐 자동매매 봇 시작
echo   - 정규장(평일 09:00~15:25) 자동 감지 및 대기
echo   - 종료하려면 Ctrl+C 를 누르세요.
echo ========================================================
python run_realtime_bot.py --market kr --interval 60 --live-order --push-github --respect-market-hours
pause
