"""
윌리엄 오닐 피벗 돌파 + 리스크 관리 전략 백테스터.
국내(KRW) / 미국(USD) 어떤 일봉 OHLCV 데이터에도 동일하게 적용 가능합니다.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Dict, List
import numpy as np
import pandas as pd

from core.base_detector import analyze_pivot_breakout
from core.market_pulse import evaluate_market_pulse
from core.risk_manager import ONeilRiskManager, Position


@dataclass
class TradeLog:
    date: str
    symbol: str
    side: str        # BUY | STOP_LOSS | PARTIAL_TAKE_PROFIT | TRAILING_MA_EXIT
    price: float
    quantity: int
    pnl_pct: float = 0.0
    reason: str = ""


@dataclass
class BacktestReport:
    initial_capital: float
    final_equity: float
    total_return_pct: float
    mdd_pct: float
    total_trades: int
    win_rate_pct: float
    trades: List[TradeLog] = field(default_factory=list)


def run_oneil_backtest(
    price_map: Dict[str, pd.DataFrame],
    benchmark_df: pd.DataFrame,
    initial_capital: float = 10_000_000,
    stop_loss_pct: float = -0.07,
    take_profit_pct: float = 0.20,
    breakout_volume_ratio: float = 1.4,
    fee_rate: float = 0.001,
) -> BacktestReport:
    """과거 일봉 데이터로 오닐 CAN SLIM(기술적 돌파 + M 필터 + 손절/익절) 백테스트를 실행합니다."""
    risk = ONeilRiskManager(
        stop_loss_pct=stop_loss_pct,
        take_profit_pct=take_profit_pct,
    )

    dates = benchmark_df.sort_index().index
    cash = float(initial_capital)
    positions: Dict[str, Position] = {}
    trades: List[TradeLog] = []
    equity_curve: List[float] = []

    # 최소 60일 이후부터 시뮬레이션 시작
    for i in range(60, len(dates)):
        today = dates[i]
        today_str = str(today)[:10]

        # 1) 보유 종목 청산/손절/익절 체크
        for sym in list(positions.keys()):
            df_sym = price_map.get(sym)
            if df_sym is None or today not in df_sym.index:
                continue
            hist = df_sym.loc[:today]
            cur_price = float(hist["Close"].iloc[-1])
            ma50 = float(hist["Close"].rolling(50).mean().iloc[-1]) if len(hist) >= 50 else None

            pos = positions[sym]
            decision = risk.evaluate_exit(pos, cur_price, ma50=ma50)
            if decision.action != "HOLD" and decision.sell_quantity > 0:
                proceeds = cur_price * decision.sell_quantity * (1.0 - fee_rate)
                cash += proceeds
                trades.append(
                    TradeLog(
                        date=today_str,
                        symbol=sym,
                        side=decision.action,
                        price=round(cur_price, 2),
                        quantity=decision.sell_quantity,
                        pnl_pct=round(decision.pnl_pct * 100, 2),
                        reason=decision.reason,
                    )
                )
                pos.quantity -= decision.sell_quantity
                if decision.action == "PARTIAL_TAKE_PROFIT":
                    pos.partial_sold = True
                if pos.quantity <= 0:
                    del positions[sym]

        # 2) 시장 추세(M) 필터 점검
        pulse = evaluate_market_pulse(benchmark_df.loc[:today])

        # 3) 신규 피벗 돌파 종목 진입
        if pulse.allow_new_buys and len(positions) < risk.max_positions:
            for sym, df_sym in price_map.items():
                if sym in positions or today not in df_sym.index:
                    continue
                hist = df_sym.loc[:today]
                if len(hist) < 60:
                    continue
                sig = analyze_pivot_breakout(
                    symbol=sym,
                    df=hist,
                    min_avg_volume_50d=1,  # 백테스트 데이터 유동성 유연화
                    breakout_volume_ratio=breakout_volume_ratio,
                )
                if sig.is_breakout:
                    total_eq = cash + sum(
                        float(price_map[s].loc[:today]["Close"].iloc[-1]) * p.quantity
                        for s, p in positions.items()
                        if s in price_map and today in price_map[s].index
                    )
                    qty = risk.calculate_order_quantity(
                        total_equity=total_eq,
                        available_cash=cash,
                        current_price=sig.current_price,
                        current_position_count=len(positions),
                    )
                    if qty > 0:
                        cost = sig.current_price * qty * (1.0 + fee_rate)
                        if cost <= cash:
                            cash -= cost
                            positions[sym] = Position(
                                symbol=sym,
                                entry_price=sig.current_price,
                                quantity=qty,
                                entry_date=today_str,
                            )
                            trades.append(
                                TradeLog(
                                    date=today_str,
                                    symbol=sym,
                                    side="BUY",
                                    price=round(sig.current_price, 2),
                                    quantity=qty,
                                    reason=sig.reason,
                                )
                            )

        # 4) 일별 자산 평가
        pos_value = 0.0
        for s, p in positions.items():
            df_sym = price_map.get(s)
            if df_sym is not None and not df_sym.loc[:today].empty:
                pos_value += float(df_sym.loc[:today]["Close"].iloc[-1]) * p.quantity
        equity_curve.append(cash + pos_value)

    if not equity_curve:
        return BacktestReport(initial_capital, initial_capital, 0.0, 0.0, 0, 0.0, [])

    eq_series = pd.Series(equity_curve)
    final_equity = float(eq_series.iloc[-1])
    total_return_pct = (final_equity / initial_capital - 1.0) * 100.0
    rolling_max = eq_series.cummax()
    drawdown = (eq_series - rolling_max) / rolling_max
    mdd_pct = float(drawdown.min() * 100.0)

    exit_trades = [t for t in trades if t.side != "BUY"]
    wins = sum(1 for t in exit_trades if t.pnl_pct > 0)
    win_rate = (wins / len(exit_trades) * 100.0) if exit_trades else 0.0

    return BacktestReport(
        initial_capital=initial_capital,
        final_equity=round(final_equity, 2),
        total_return_pct=round(total_return_pct, 2),
        mdd_pct=round(mdd_pct, 2),
        total_trades=len(exit_trades),
        win_rate_pct=round(win_rate, 2),
        trades=trades,
    )
