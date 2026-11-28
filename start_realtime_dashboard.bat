@echo off
chcp 65001 > nul
title ⚡ 윌리엄 오닐 1분 실시간 대시보드 (localhost:8000)
cd /d "%~dp0"
echo ========================================================
echo   ⚡ 윌리엄 오닐 1분(60초) 실시간 웹 대시보드 서버
echo   - 브라우저가 자동으로 열립니다 (http://localhost:8000)
echo   - 60초마다 국내/미국 시세 및 계좌 손익이 자동 갱신됩니다.
echo   - 종료하려면 이 창을 닫거나 Ctrl+C 를 누르세요.
echo ========================================================
python local_realtime_server.py --market both --interval 60
pause
