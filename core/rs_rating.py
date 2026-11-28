"""
윌리엄 오닐 IBD 방식 상대강도(RS Rating) 계산 엔진.

- 최근 3개월(63거래일) 수익률 가중치 40% (2배 가중)
- 6개월(126거래일) 20%
- 9개월(189거래일) 20%
- 12개월(252거래일) 20%
유니버스 전체 종목 대비 백분위(1 ~ 99)로 RS Rating을 산출합니다.
"""
from __future__ import annotations

from typing import Dict
import numpy as np
import pandas as pd


def compute_weighted_rs_score(close: pd.Series) -> float:
    """단일 종목의 IBD식 가중 상대강도 원점수(Raw Score)를 계산합니다."""
    series = close.dropna()
    n = len(series)
    if n < 65:
        return np.nan

    latest = float(series.iloc[-1])

    def _ret(lookback: int) -> float:
        idx = max(0, n - 1 - lookback)
        base = float(series.iloc[idx])
        if base <= 0:
            return 0.0
        return (latest - base) / base

    r3 = _ret(63)
    r6 = _ret(126) if n > 126 else r3
    r9 = _ret(189) if n > 189 else r6
    r12 = _ret(252) if n > 252 else r9

    # 오닐(IBD) 가중치: 최근 분기 40%, 나머지 각 20%
    return 0.4 * r3 + 0.2 * r6 + 0.2 * r9 + 0.2 * r12


def compute_rs_ratings(price_map: Dict[str, pd.DataFrame]) -> Dict[str, float]:
    """
    종목별 OHLCV DataFrame 딕셔너리를 받아 1~99 범위의 RS Rating을 반환합니다.
    """
    raw_scores: Dict[str, float] = {}
    for symbol, df in price_map.items():
        if df is None or df.empty or "Close" not in df.columns:
            continue
        score = compute_weighted_rs_score(df["Close"])
        if not np.isnan(score):
            raw_scores[symbol] = score

    if not raw_scores:
        return {}

    s = pd.Series(raw_scores)
    # 백분위 순위를 1 ~ 99 정수로 변환
    pct = s.rank(pct=True) * 98.0 + 1.0
    return {sym: round(float(val), 1) for sym, val in pct.items()}


def compute_benchmark_relative_strength(
    stock_close: pd.Series, benchmark_close: pd.Series, lookback: int = 63
) -> float:
    """벤치마크(KOSPI/NASDAQ) 대비 초과수익률(단일 종목 빠른 점검용)을 반환합니다."""
    df = pd.concat(
        [stock_close.rename("stock"), benchmark_close.rename("bench")], axis=1
    ).dropna()
    if len(df) < lookback + 1:
        return 0.0
    stock_ret = df["stock"].iloc[-1] / df["stock"].iloc[-1 - lookback] - 1.0
    bench_ret = df["bench"].iloc[-1] / df["bench"].iloc[-1 - lookback] - 1.0
    return float(stock_ret - bench_ret)
