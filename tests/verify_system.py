"""윌리엄 오닐 엔진, KIS dry-run 클라이언트, 웹 대시보드 데이터 생성 통합 검증 스크립트."""
from __future__ import annotations

import numpy as np
import pandas as pd

from broker.kis_auth import KISAuth
from broker.kis_kr import KISKoreaClient
from broker.kis_us import KISUSClient
from core.backtester import run_oneil_backtest
from core.base_detector import analyze_pivot_breakout
from core.dashboard_exporter import update_market_dashboard
from core.market_pulse import evaluate_market_pulse
from core.risk_manager import ONeilRiskManager, Position
from core.rs_rating import compute_rs_ratings


def _make_breakout_df(seed: int = 42, n: int = 260) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    dates = pd.bdate_range(end="2026-11-27", periods=n)
    # 상승 추세 -> 35일 베이스 횡보(약 12% 조정) -> 마지막 날 피벗 돌파 + 거래량 2배 폭발
    prices = np.linspace(100, 150, n - 36)
    base = np.concatenate([
        np.linspace(150, 134, 15),
        np.linspace(134, 149, 20),
    ])
    breakout_day = np.array([153.5])
    close = np.concatenate([prices, base, breakout_day])
    high = close * 1.01
    low = close * 0.99
    # 베이스 구간 최고점 고정
    high[-(36):-1] = np.minimum(high[-(36):-1], 151.0)
    high[-1] = 154.0
    vol = rng.integers(150_000, 220_000, size=n).astype(float)
    vol[-1] = 420_000.0  # 평균 대비 2배 이상 거래량 폭발
    return pd.DataFrame(
        {"Open": close * 0.995, "High": high, "Low": low, "Close": close, "Volume": vol},
        index=dates,
    )


def main() -> None:
    # 1. RS Rating & 피벗 돌파 검증
    df_leader = _make_breakout_df(seed=1)
    df_laggard = df_leader.copy()
    df_laggard["Close"] = np.linspace(150, 95, len(df_leader))
    rs = compute_rs_ratings({"LEADER": df_leader, "LAGGARD": df_laggard})
    assert rs["LEADER"] > rs["LAGGARD"], f"RS 검증 실패: {rs}"

    sig = analyze_pivot_breakout("LEADER", df_leader, min_avg_volume_50d=100_000)
    assert sig.is_breakout, f"피벗 돌파 감지 실패: {sig.reason}"

    # 2. 시장 추세(M) 분배일 검증
    bench = _make_breakout_df(seed=7)
    pulse = evaluate_market_pulse(bench)
    assert pulse.allow_new_buys, f"상승장 M 판별 실패: {pulse}"

    # 3. 리스크 매니저 (-7% 손절 / +20% 분할 익절) 검증
    rm = ONeilRiskManager(stop_loss_pct=-0.07, take_profit_pct=0.20)
    pos = Position(symbol="005930", entry_price=100_000, quantity=10)
    sl = rm.evaluate_exit(pos, 92_500)
    assert sl.action == "STOP_LOSS" and sl.sell_quantity == 10, f"손절 실패: {sl}"
    tp = rm.evaluate_exit(pos, 121_000)
    assert tp.action == "PARTIAL_TAKE_PROFIT" and tp.sell_quantity == 5, f"익절 실패: {tp}"

    # 4. 백테스터 검증
    report = run_oneil_backtest({"LEADER": df_leader}, bench, initial_capital=10_000_000)
    assert report.final_equity > 0, "백테스트 실패"

    # 5. KIS 국내/미국 dry-run 클라이언트 검증
    auth = KISAuth(force_paper=True)
    kr_res = KISKoreaClient(auth, dry_run=True).place_order("005930", "BUY", 5)
    us_res = KISUSClient(auth, dry_run=True).place_order("NVDA", "BUY", 3, 140.5, "NASD")
    assert kr_res["dry_run"] and us_res["dry_run"]

    # 6. 대시보드 초기 미리보기 데이터 생성 (컴퓨터/GitHub Pages 즉시 확인용)
    update_market_dashboard(
        "kr",
        {
            "market": "KR",
            "currency": "KRW",
            "total_equity": 10_680_000,
            "available_cash": 4_120_000,
            "daily_pnl": 215_000,
            "daily_pnl_pct": 2.05,
            "total_pnl": 680_000,
            "total_pnl_pct": 6.80,
            "market_pulse": {
                "status": "CONFIRMED_UPTREND",
                "allow_new_buys": True,
                "distribution_days": 2,
                "summary": "KOSPI 상승 추세 확인 (분배일 2일, 50일선 위) -> 피벗 돌파 매수 허용",
            },
            "holdings": [
                {
                    "symbol": "000660",
                    "name": "SK하이닉스",
                    "quantity": 15,
                    "avg_price": 200_000,
                    "current_price": 224_000,
                    "pnl_pct": 12.00,
                },
                {
                    "symbol": "012450",
                    "name": "한화에어로스페이스",
                    "quantity": 8,
                    "avg_price": 370_000,
                    "current_price": 400_000,
                    "pnl_pct": 8.11,
                },
            ],
            "watchlist": [
                {
                    "symbol": "267260",
                    "name": "HD현대일렉트릭",
                    "rs_rating": 94.0,
                    "current_price": 362_000,
                    "pivot_price": 355_000,
                    "volume_ratio": 1.82,
                    "is_breakout": True,
                },
                {
                    "symbol": "042700",
                    "name": "한미반도체",
                    "rs_rating": 88.5,
                    "current_price": 118_500,
                    "pivot_price": 122_000,
                    "volume_ratio": 0.95,
                    "is_breakout": False,
                },
            ],
            "equity_history": [
                {"date": "11-21", "equity": 10_000_000},
                {"date": "11-24", "equity": 10_180_000},
                {"date": "11-25", "equity": 10_320_000},
                {"date": "11-26", "equity": 10_465_000},
                {"date": "11-27", "equity": 10_680_000},
            ],
            "recent_trades": [
                {
                    "time": "2026-11-27 09:14",
                    "symbol": "000660",
                    "name": "SK하이닉스",
                    "side": "BUY",
                    "qty": 15,
                    "price": 200_000,
                    "pnl_pct": 0.0,
                }
            ],
        },
        mode="PAPER",
    )

    update_market_dashboard(
        "us",
        {
            "market": "US",
            "currency": "USD",
            "total_equity": 10_420.50,
            "available_cash": 4_850.00,
            "daily_pnl": -85.20,
            "daily_pnl_pct": -0.81,
            "total_pnl": 420.50,
            "total_pnl_pct": 4.21,
            "market_pulse": {
                "status": "CONFIRMED_UPTREND",
                "allow_new_buys": True,
                "distribution_days": 3,
                "summary": "NASDAQ 상승 추세 확인 (분배일 3일, 50일선 위) -> 피벗 돌파 매수 허용",
            },
            "holdings": [
                {
                    "symbol": "NVDA",
                    "name": "NVIDIA",
                    "exchange": "NASD",
                    "quantity": 25,
                    "avg_price": 135.00,
                    "current_price": 146.80,
                    "pnl_pct": 8.74,
                },
                {
                    "symbol": "PLTR",
                    "name": "Palantir",
                    "exchange": "NASD",
                    "quantity": 30,
                    "avg_price": 62.00,
                    "current_price": 60.20,
                    "pnl_pct": -2.90,
                },
            ],
            "watchlist": [
                {
                    "symbol": "AVGO",
                    "name": "Broadcom",
                    "rs_rating": 92.0,
                    "current_price": 178.40,
                    "pivot_price": 175.00,
                    "volume_ratio": 1.68,
                    "is_breakout": True,
                },
                {
                    "symbol": "ANET",
                    "name": "Arista Networks",
                    "rs_rating": 89.0,
                    "current_price": 405.20,
                    "pivot_price": 412.00,
                    "volume_ratio": 1.05,
                    "is_breakout": False,
                },
            ],
            "equity_history": [
                {"date": "11-21", "equity": 10_000.00},
                {"date": "11-24", "equity": 10_210.00},
                {"date": "11-25", "equity": 10_505.70},
                {"date": "11-26", "equity": 10_505.70},
                {"date": "11-27", "equity": 10_420.50},
            ],
            "recent_trades": [
                {
                    "time": "2026-11-26 23:45",
                    "symbol": "NVDA",
                    "name": "NVIDIA",
                    "side": "BUY",
                    "qty": 25,
                    "price": 135.00,
                    "pnl_pct": 0.0,
                }
            ],
        },
        mode="PAPER",
    )

    print("ALL CHECKS PASSED!")
    print(f"RS: {rs} | Breakout: {sig.is_breakout} | MarketPulse: {pulse.status}")
    print(f"Backtest Final Equity: {report.final_equity:,.0f} (Return: {report.total_return_pct:+.2f}%)")


if __name__ == "__main__":
    main()
