"""
내 PC 전용 1분(60초) 실시간 자동 갱신 웹 대시보드 서버.
- 외부 프레임워크 설치 없이 Python 내장 http.server + threading 으로 초경량 동작
- http://localhost:8000 에서 docs/ 대시보드를 서빙하며, 백그라운드에서 60초마다
  국내·미국 시세 및 한국투자증권 계좌 잔고를 자동 갱신합니다.
"""
from __future__ import annotations

import argparse
import functools
import http.server
import socketserver
import threading
import time
import webbrowser
from pathlib import Path

from core.notifier import notify
from kr_market.trader_kr import run_kr_trading_cycle
from run_realtime_bot import is_kr_market_open, is_us_market_open
from us_market.trader_us import run_us_trading_cycle


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args) -> None:
        # 콘솔이 정적 파일 요청 로그로 지저분해지지 않도록 생략
        pass

    def end_headers(self) -> None:
        # 실시간 데이터 캐싱 방지
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        super().end_headers()


def _updater_loop(market: str, interval: int, live_order: bool) -> None:
    dry_run = not live_order
    first_run = True
    while True:
        kr_open = is_kr_market_open()
        us_open = is_us_market_open()
        any_open = kr_open or us_open
        try:
            if first_run or any_open:
                if market in ("kr", "both") and (first_run or kr_open):
                    run_kr_trading_cycle(dry_run=dry_run)
                if market in ("us", "both") and (first_run or us_open):
                    run_us_trading_cycle(dry_run=dry_run)
                first_run = False
                wait_sec = max(15, interval) if any_open else 600
                notify(
                    f"로컬 대시보드 갱신 완료 ({'정규장 60초 모드' if any_open else '장 외 절전 10분 모드'}, 다음 갱신 {wait_sec}초 후)",
                    tag="LIVE",
                )
            else:
                wait_sec = 600
        except Exception as e:
            notify(f"실시간 갱신 오류 (다음 주기에 재시도): {e}", tag="ERR")
            wait_sec = 120
        time.sleep(wait_sec)


def main() -> None:
    parser = argparse.ArgumentParser(description="내 PC 1분 실시간 오닐 대시보드 서버")
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--interval", type=int, default=60, help="갱신 주기(초), 기본 60초")
    parser.add_argument("--market", choices=["kr", "us", "both"], default="both")
    parser.add_argument("--live-order", action="store_true", help="실제 모의/실전 주문도 함께 실행")
    parser.add_argument("--no-browser", action="store_true", help="브라우저 자동 열기 비활성화")
    args = parser.parse_args()

    docs_dir = str((Path(__file__).resolve().parent / "docs"))
    handler = functools.partial(QuietHandler, directory=docs_dir)

    # 백그라운드 60초 자동 갱신 스레드 시작
    t = threading.Thread(
        target=_updater_loop,
        args=(args.market, args.interval, args.live_order),
        daemon=True,
    )
    t.start()

    url = f"http://localhost:{args.port}/"
    notify(
        f"실시간 로컬 대시보드 서버 시작: {url} (주기: {args.interval}초, 주문: {'ON' if args.live_order else '모니터링전용'})",
        tag="SERVER",
    )

    if not args.no_browser:
        threading.Timer(1.2, lambda: webbrowser.open(url)).start()

    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.TCPServer(("127.0.0.1", args.port), handler) as httpd:
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            notify("로컬 실시간 대시보드 서버를 종료합니다.", tag="SERVER")


if __name__ == "__main__":
    main()
