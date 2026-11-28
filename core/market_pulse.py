"""
윌리엄 오닐 'M (Market Direction)' 시장 추세 및 분배일(Distribution Day) 판별 엔진.

- 분배일(Distribution Day): 지수가 전일 대비 -0.2% 이상 하락하면서, 거래량이 전일보다 증가한 날
- 최근 25거래일 내 분배일 누적 횟수에 따라 시장 상태를 3단계로 분류:
  1) CONFIRMED_UPTREND       : 분배일 <= 3 & 지수 > 50일선 -> 정상 매수
  2) UPTREND_UNDER_PRESSURE  : 분배일 == 4 또는 50일선 하향 이탈 -> 보수적 접근/신규 축소
  3) MARKET_IN_CORRECTION    : 분배일 >= 5 -> 신규 매수 전면 중단 (현금 비중 확대)
"""
from __future__ import annotations

from dataclasses import dataclass
import pandas as pd


@dataclass
class MarketPulseResult:
    status: str                  # CONFIRMED_UPTREND | UPTREND_UNDER_PRESSURE | MARKET_IN_CORRECTION
    allow_new_buys: bool
    distribution_days: int
    above_ma50: bool
    above_ma200: bool
    latest_close: float
    ma50: float
    ma200: float
    summary: str


def evaluate_market_pulse(
    index_df: pd.DataFrame,
    drop_pct_threshold: float = -0.002,
    lookback_days: int = 25,
    max_distribution_days_buy: int = 4,
) -> MarketPulseResult:
    """지수 일봉 데이터(Close, Volume)를 분석해 시장 추세(M)를 판별합니다."""
    if index_df is None or len(index_df) < 55:
        return MarketPulseResult(
            status="UNKNOWN",
            allow_new_buys=False,
            distribution_days=99,
            above_ma50=False,
            above_ma200=False,
            latest_close=0.0,
            ma50=0.0,
            ma200=0.0,
            summary="지수 데이터 부족으로 신규 매수 보류",
        )

    df = index_df.copy().sort_index()
    df["pct_chg"] = df["Close"].pct_change()
    df["vol_up"] = df["Volume"] > df["Volume"].shift(1)
    df["is_dist_day"] = (df["pct_chg"] <= drop_pct_threshold) & df["vol_up"]

    ma50 = float(df["Close"].rolling(50).mean().iloc[-1])
    ma200 = (
        float(df["Close"].rolling(200).mean().iloc[-1])
        if len(df) >= 200
        else ma50
    )
    latest_close = float(df["Close"].iloc[-1])
    above_ma50 = latest_close >= ma50
    above_ma200 = latest_close >= ma200

    recent = df.tail(lookback_days)
    dist_days = int(recent["is_dist_day"].sum())

    if dist_days > max_distribution_days_buy or (not above_ma50 and not above_ma200):
        status = "MARKET_IN_CORRECTION"
        allow_new_buys = False
        summary = f"약세/조정장 경보 (분배일 {dist_days}일, 50일선 {'위' if above_ma50 else '아래'}) -> 신규 매수 전면 차단"
    elif dist_days == max_distribution_days_buy or not above_ma50:
        status = "UPTREND_UNDER_PRESSURE"
        allow_new_buys = dist_days <= max_distribution_days_buy and above_ma50
        summary = f"상승 추세 압박 (분배일 {dist_days}일, 50일선 {'위' if above_ma50 else '아래'}) -> 주의 필요"
    else:
        status = "CONFIRMED_UPTREND"
        allow_new_buys = True
        summary = f"상승 추세 확인 (분배일 {dist_days}일, 50일선 위) -> 피벗 돌파 매수 허용"

    return MarketPulseResult(
        status=status,
        allow_new_buys=allow_new_buys,
        distribution_days=dist_days,
        above_ma50=above_ma50,
        above_ma200=above_ma200,
        latest_close=round(latest_close, 2),
        ma50=round(ma50, 2),
        ma200=round(ma200, 2),
        summary=summary,
    )
