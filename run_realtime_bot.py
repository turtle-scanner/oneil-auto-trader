"""
윌리엄 오닐(CAN SLIM) 실시간 자동매매 & GitHub 웹 대시보드 자동 동기화 런처.
- --respect-market-hours 옵션 사용 시 한국/미국 정규장 시간에만 자동 주문하고 장 외에는 대기합니다.
- 미국 정규장은 America/New_York 타임존으로 서머타임(EDT/EST)을 자동 반영합니다.
"""
from __future__ import annotations

import argparse
import subprocess
import time
from datetime import datetime, time as dtime
from zoneinfo import ZoneInfo

from core.notifier import notify
from kr_market.trader_kr import run_kr_trading_cycle
from us_market.trader_us import run_us_trading_cycle


def is_kr_market_open() -> bool:
    """한국 정규장(평일 09:00 ~ 15:25 KST) 여부 확인."""
    now = datetime.now(ZoneInfo("Asia/Seoul"))
    if now.weekday() >= 5:
        return False
    return dtime(9, 0) <= now.time() <= dtime(15, 25)


def is_us_market_open() -> bool:
    """미국 정규장(평일 09:30 ~ 15:55 New York, 서머타임 자동 반영) 여부 확인."""
    now = datetime.now(ZoneInfo("America/New_York"))
    if now.weekday() >= 5:
        return False
    return dtime(9, 30) <= now.time() <= dtime(15, 55)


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


def run_cycle(
    market: str,
    live_order: bool,
    push_github: bool,
    respect_market_hours: bool = False,
) -> bool:
    """1회 사이클 실행. 실제 실행되었으면 True, 장 외 대기면 False 반환."""
    dry_run = not live_order
    executed = False

    if market in ("kr", "both"):
        if not respect_market_hours or is_kr_market_open():
            run_kr_trading_cycle(dry_run=dry_run)
            executed = True
        else:
            notify("🇰🇷 한국 정규장 외 시간(평일 09:00~15:25 KST) -> 자동 대기 중", tag="KR")

    if market in ("us", "both"):
        if not respect_market_hours or is_us_market_open():
            run_us_trading_cycle(dry_run=dry_run)
            executed = True
        else:
            notify("🇺🇸 미국 정규장 외 시간(평일 09:30~15:55 NY) -> 자동 대기 중", tag="US")

    if executed and push_github:
        push_dashboard_to_github()

    return executed


def main() -> None:
    parser = argparse.ArgumentParser(description="오닐 실시간 자동매매 & 웹 대시보드 동기화 런처")
    parser.add_argument("--market", choices=["kr", "us", "both"], default="both")
    parser.add_argument("--interval", type=int, default=60, help="반복 주기(초), 기본 60초")
    parser.add_argument("--once", action="store_true", help="1회만 실행하고 종료")
    parser.add_argument("--live-order", action="store_true", help="실제 API 주문 전송 (미지정 시 dry-run)")
    parser.add_argument("--push-github", action="store_true", help="갱신된 대시보드를 GitHub에 자동 푸시")
    parser.add_argument(
        "--respect-market-hours",
        action="store_true",
        help="정규장 개장 시간에만 자동 실행 (장 외 시간 자동 대기)",
    )
    args = parser.parse_args()

    notify(
        f"런처 시작 | 시장={args.market.upper()} | 주문={'ON' if args.live_order else 'DRY-RUN'} | "
        f"정규장감지={'ON' if args.respect_market_hours else 'OFF'} | "
        f"GitHub동기화={'ON' if args.push_github else 'OFF'}",
        tag="BOT",
    )

    if args.once:
        run_cycle(args.market, args.live_order, args.push_github, respect_market_hours=False)
        return

    while True:
        try:
            ran = run_cycle(
                args.market,
                args.live_order,
                args.push_github,
                respect_market_hours=args.respect_market_hours,
            )
            sleep_sec = max(10, args.interval) if ran else 300
        except KeyboardInterrupt:
            notify("사용자 요청으로 실시간 봇을 안전하게 종료합니다.", tag="BOT")
            break
        except Exception as e:
            notify(f"실행 중 오류 발생 (다음 주기에 재시도): {e}", tag="ERR")
            sleep_sec = max(30, args.interval)
        time.sleep(sleep_sec)


if __name__ == "__main__":
    main()
