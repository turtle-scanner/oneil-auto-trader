"""
윌리엄 오닐(CAN SLIM) 실시간 자동매매 & GitHub 웹 대시보드 자동 동기화 런처.

사용 예:
  # 1) 지금 바로 1회 계좌 잔고 & 오늘 시세 동기화 + GitHub 웹 반영 테스트 (주문 미전송 dry-run)
  python run_realtime_bot.py --market both --once --push-github

  # 2) 🇰🇷 국내주식 장중 60초 간격 실시간 감시 + 자동 웹 동기화 (실제 모의주문 포함)
  python run_realtime_bot.py --market kr --interval 60 --live-order --push-github

  # 3) 🇺🇸 미국주식 장중 60초 간격 실시간 감시 + 자동 웹 동기화 (실제 모의주문 포함)
  python run_realtime_bot.py --market us --interval 60 --live-order --push-github
"""
from __future__ import annotations

import argparse
import subprocess
import time
from datetime import datetime

from core.notifier import notify
from kr_market.trader_kr import run_kr_trading_cycle
from us_market.trader_us import run_us_trading_cycle


def push_dashboard_to_github() -> None:
    """docs/data/dashboard_data.json 및 .js 변경분만 안전하게 GitHub에 푸시합니다."""
    try:
        subprocess.run(
            ["git", "add", "docs/data/dashboard_data.json", "docs/data/dashboard_data.js"],
            check=True,
            capture_output=True,
            text=True,
        )
        diff = subprocess.run(
            ["git", "diff", "--staged", "--quiet"],
            capture_output=True,
        )
        if diff.returncode == 0:
            notify("대시보드 변경 사항 없음 -> GitHub 푸시 생략", tag="SYNC")
            return

        ts = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        subprocess.run(
            ["git", "commit", "-m", f"chore: sync live dashboard ({ts})"],
            check=True,
            capture_output=True,
            text=True,
        )
        subprocess.run(
            ["git", "push", "origin", "main"],
            check=True,
            capture_output=True,
            text=True,
        )
        notify("GitHub 웹 대시보드 동기화 완료!", tag="SYNC")
    except subprocess.CalledProcessError as e:
        notify(f"GitHub 동기화 오류: {e.stderr or e}", tag="SYNC")


def run_cycle(market: str, live_order: bool, push_github: bool) -> None:
    dry_run = not live_order
    if market in ("kr", "both"):
        run_kr_trading_cycle(dry_run=dry_run)
    if market in ("us", "both"):
        run_us_trading_cycle(dry_run=dry_run)
    if push_github:
        push_dashboard_to_github()


def main() -> None:
    parser = argparse.ArgumentParser(description="오닐 실시간 자동매매 & 웹 대시보드 동기화 런처")
    parser.add_argument("--market", choices=["kr", "us", "both"], default="both")
    parser.add_argument("--interval", type=int, default=60, help="반복 주기(초), 기본 60초")
    parser.add_argument("--once", action="store_true", help="1회만 실행하고 종료")
    parser.add_argument("--live-order", action="store_true", help="실제 API 주문 전송 (미지정 시 dry-run)")
    parser.add_argument("--push-github", action="store_true", help="갱신된 대시보드를 GitHub에 자동 푸시")
    args = parser.parse_args()

    notify(
        f"런처 시작 | 시장={args.market.upper()} | 주문={'ON' if args.live_order else 'DRY-RUN'} | "
        f"GitHub동기화={'ON' if args.push_github else 'OFF'}",
        tag="BOT",
    )

    if args.once:
        run_cycle(args.market, args.live_order, args.push_github)
        return

    while True:
        try:
            run_cycle(args.market, args.live_order, args.push_github)
        except KeyboardInterrupt:
            notify("사용자 요청으로 실시간 봇을 안전하게 종료합니다.", tag="BOT")
            break
        except Exception as e:
            notify(f"실행 중 오류 발생 (다음 주기에 재시도): {e}", tag="ERR")
        time.sleep(max(10, args.interval))


if __name__ == "__main__":
    main()
