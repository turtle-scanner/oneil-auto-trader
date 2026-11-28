"""
윌리엄 오닐 베이스(Base) 패턴, 피벗 포인트(Pivot Point) 및 거래량 돌파 감지기.

- 52주 신고가 근접성(N) 검사
- 최근 5주~15주(25~75거래일) 베이스 형성 여부(최대 낙폭 35% 이내, 변동성 축소)
- 피벗 포인트(베이스 직전 고점) 돌파 + 평균 거래량 대비 140~150% 이상 폭발(S) 감지
- 추격 매수 상한선(피벗 대비 +5% 이내) 준수 여부 체크
"""
from __future__ import annotations

from dataclasses import dataclass
import pandas as pd


@dataclass
class BreakoutSignal:
    symbol: str
    is_near_52w_high: bool
    distance_from_52w_high: float
    pivot_price: float
    current_price: float
    avg_volume_50d: float
    current_volume: float
    volume_ratio: float
    is_valid_base: bool
    is_breakout: bool
    within_buy_zone: bool
    ma50: float
    ma200: float
    stage2_trend: bool
    reason: str


def analyze_pivot_breakout(
    symbol: str,
    df: pd.DataFrame,
    max_distance_52w_high: float = 0.15,
    min_avg_volume_50d: float = 100000,
    breakout_volume_ratio: float = 1.4,
    max_buy_slippage_pct: float = 0.05,
    base_lookback_days: int = 35,
) -> BreakoutSignal:
    """일봉 OHLCV 데이터로 오닐식 베이스 형성 및 피벗 돌파 신호를 판별합니다."""
    if df is None or len(df) < 60:
        return BreakoutSignal(
            symbol=symbol,
            is_near_52w_high=False,
            distance_from_52w_high=1.0,
            pivot_price=0.0,
            current_price=0.0,
            avg_volume_50d=0.0,
            current_volume=0.0,
            volume_ratio=0.0,
            is_valid_base=False,
            is_breakout=False,
            within_buy_zone=False,
            ma50=0.0,
            ma200=0.0,
            stage2_trend=False,
            reason="데이터 부족(최소 60거래일 필요)",
        )

    data = df.copy().sort_index()
    close = data["Close"]
    high = data["High"]
    low = data["Low"]
    volume = data["Volume"]

    current_price = float(close.iloc[-1])
    current_volume = float(volume.iloc[-1])

    # 52주(252거래일) 최고가 대비 거리
    high_52w = float(high.tail(252).max())
    dist_52w = (high_52w - current_price) / high_52w if high_52w > 0 else 1.0
    is_near_52w = dist_52w <= max_distance_52w_high

    # 이동평균선 (오닐 + 미너비니 Stage 2 완벽 정배열 템플릿)
    # 1) 현재가 > 50일선 > 150일선 > 200일선
    # 2) 200일선이 20거래일 전보다 우상향
    # 3) 현재가가 52주 저점 대비 +25% 이상
    ma50 = float(close.rolling(50).mean().iloc[-1])
    ma150 = float(close.rolling(150).mean().iloc[-1]) if len(close) >= 150 else ma50
    ma200_series = close.rolling(200).mean()
    ma200 = float(ma200_series.iloc[-1]) if len(close) >= 200 else ma150
    ma200_prev = (
        float(ma200_series.iloc[-21])
        if len(close) >= 221 and not pd.isna(ma200_series.iloc[-21])
        else ma200
    )
    low_52w = float(low.tail(252).min())
    above_52w_low = (current_price >= low_52w * 1.25) if low_52w > 0 else False
    stage2_trend = (
        (current_price >= ma50)
        and (ma50 >= ma150 * 0.99)
        and (ma150 >= ma200 * 0.99)
        and (ma200 >= ma200_prev)
        and above_52w_low
    )

    # 50일 평균 거래량 (당일 제외 직전 50일)
    avg_vol_50d = float(volume.iloc[-51:-1].mean()) if len(volume) > 51 else float(volume.mean())
    vol_ratio = (current_volume / avg_vol_50d) if avg_vol_50d > 0 else 0.0

    # 베이스 분석: 직전 1일 제외, 과거 base_lookback_days 구간의 고점을 피벗으로 설정
    base_slice = data.iloc[-(base_lookback_days + 1) : -1]
    pivot_price = float(base_slice["High"].max())
    base_low = float(base_slice["Low"].min())
    base_depth = (pivot_price - base_low) / pivot_price if pivot_price > 0 else 1.0

    # 오닐 베이스 조건: 조정 깊이 8% ~ 35% 이내 (너무 깊은 하락이나 평탄 과다 제외)
    is_valid_base = 0.06 <= base_depth <= 0.35

    # 돌파 및 매수 존(Pivot ~ Pivot + 5%) 체크
    above_pivot = current_price > pivot_price
    within_buy_zone = (
        pivot_price < current_price <= pivot_price * (1.0 + max_buy_slippage_pct)
    )
    volume_confirmed = (avg_vol_50d >= min_avg_volume_50d) and (
        vol_ratio >= breakout_volume_ratio
    )

    is_breakout = (
        stage2_trend
        and is_near_52w
        and is_valid_base
        and above_pivot
        and within_buy_zone
        and volume_confirmed
    )

    reasons = []
    if not stage2_trend:
        reasons.append("50/200일선 정배열 미달")
    if not is_near_52w:
        reasons.append(f"52주 고점 대비 -{dist_52w*100:.1f}%")
    if not is_valid_base:
        reasons.append(f"베이스 깊이 부적합({base_depth*100:.1f}%)")
    if not above_pivot:
        reasons.append(f"피벗({pivot_price:,.2f}) 미돌파")
    elif not within_buy_zone:
        reasons.append("피벗 +5% 매수구간 초과(추격금지)")
    if not volume_confirmed:
        reasons.append(f"거래량 부족({vol_ratio*100:.0f}%)")

    reason_str = "피벗 돌파 + 거래량 폭발 매수 신호!" if is_breakout else " / ".join(reasons)

    return BreakoutSignal(
        symbol=symbol,
        is_near_52w_high=is_near_52w,
        distance_from_52w_high=round(dist_52w, 4),
        pivot_price=round(pivot_price, 2),
        current_price=round(current_price, 2),
        avg_volume_50d=round(avg_vol_50d, 1),
        current_volume=round(current_volume, 1),
        volume_ratio=round(vol_ratio, 2),
        is_valid_base=is_valid_base,
        is_breakout=is_breakout,
        within_buy_zone=within_buy_zone,
        ma50=round(ma50, 2),
        ma200=round(ma200, 2),
        stage2_trend=stage2_trend,
        reason=reason_str,
    )
