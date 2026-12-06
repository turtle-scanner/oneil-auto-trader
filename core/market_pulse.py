"""
윌리엄 오닐 'M (Market Direction)' 시장 추세, 분배일(Distribution Day) 및
추격 돌파 확인일(Follow-Through Day, FTD) 자동 판별 엔진.

1) 분배일(Distribution Day): 지수가 전일 대비 -0.2% 이상 하락 + 거래량이 전일 대비 증가
2) 추격 돌파 확인일(FTD):
   - 조정/하락장에서 최근 20거래일 저점을 찍은 뒤 반등 시도일(Day 1)부터 카운트
   - 반등 4~10거래일째에 지수가 전일 대비 +1.25% 이상 상승 + 전일 대비 거래량 증가 시 FTD 발생!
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
    ftd_detected: bool
    ftd_date: str
    rally_day_count: int
    ftd_summary: str
    summary: str


def _detect_follow_through_day(
    df: pd.DataFrame,
    min_gain_pct: float = 0.0125,
    lookback_days: int = 25,
) -> tuple[bool, str, int, str]:
    """최근 구간에서 오닐식 추격 돌파 확인일(FTD) 및 반등 경과일을 감지합니다."""
    recent = df.tail(lookback_days).copy()
    if len(recent) < 10:
        return False, "", 0, "데이터 부족"

    # 최근 구간 내 최저가(스윙 저점) 위치 찾기
    low_idx_pos = int(recent["Low"].values.argmin())
    low_price = float(recent["Low"].iloc[low_idx_pos])

    # 저점 이후 구간만 추적
    after_low = recent.iloc[low_idx_pos:]
    if len(after_low) <= 1:
        return False, "", 0, "저점 갱신 중 (반등 0일차 — FTD 대기)"

    rally_day = 0
    ftd_detected = False
    ftd_date = ""

    for i in range(1, len(after_low)):
        row = after_low.iloc[i]
        # 저점을 다시 깨면 반등 시도 무효화 -> 리셋
        if float(row["Low"]) < low_price:
            low_price = float(row["Low"])
            rally_day = 0
            ftd_detected = False
            ftd_date = ""
            continue

        pct_chg = float(row["pct_chg"]) if not pd.isna(row["pct_chg"]) else 0.0
        vol_up = bool(row["vol_up"]) if not pd.isna(row["vol_up"]) else False

        if rally_day == 0:
            if pct_chg > 0:
                rally_day = 1
        else:
            rally_day += 1
            # 반등 4~10거래일째 +1.25% 이상 상승 & 거래량 증가 = 공식 FTD
            if 4 <= rally_day <= 10 and pct_chg >= min_gain_pct and vol_up and not ftd_detected:
                ftd_detected = True
                ftd_date = str(after_low.index[i])[:10]

    if ftd_detected:
        msg = f"🟢 FTD 발생 ({ftd_date}, 반등 {rally_day}일차) — 상승장 전환 신호!"
    elif rally_day > 0:
        msg = f"⏳ 반등 시도 {rally_day}일차 (4~10일차 +1.25% & 거래량↑ 대기)"
    else:
        msg = "⏳ 반등 시도 전 (저점 다지기 대기)"

    return ftd_detected, ftd_date, rally_day, msg


def evaluate_market_pulse(
    index_df: pd.DataFrame,
    drop_pct_threshold: float = -0.002,
    lookback_days: int = 25,
    max_distribution_days_buy: int = 4,
) -> MarketPulseResult:
    """지수 일봉 데이터(Close, Volume)를 분석해 시장 추세(M)와 FTD를 판별합니다."""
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
            ftd_detected=False,
            ftd_date="",
            rally_day_count=0,
            ftd_summary="지수 데이터 부족",
            summary="지수 데이터 부족으로 신규 매수 보류",
        )

    df = index_df.copy().sort_index()
    df["pct_chg"] = df["Close"].pct_change()
    df["vol_up"] = df["Volume"] > df["Volume"].shift(1)
    # 1) 전통 분배일(-0.2% 이상 하락 + 거래량 증가) OR 2) -2.0% 이상 지수 급락(대형주 투매·거래대금 폭증 충격)
    df["is_dist_day"] = ((df["pct_chg"] <= drop_pct_threshold) & df["vol_up"]) | (df["pct_chg"] <= -0.02)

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
    ftd_detected, ftd_date, rally_day, ftd_summary = _detect_follow_through_day(df)

    # 윌리엄 오닐(IBD) 정석: FTD 발생 시 이전 조정장의 과거 분배일은 0으로 리셋하고
    # FTD 발생일 '이후'의 분배일만 새로 카운트합니다!
    if ftd_detected and ftd_date:
        after_ftd = recent[recent.index.astype(str).str.slice(0, 10) > ftd_date]
        dist_days = int(after_ftd["is_dist_day"].sum())
    else:
        dist_days = int(recent["is_dist_day"].sum())

    latest_pct = float(df["pct_chg"].iloc[-1]) if not pd.isna(df["pct_chg"].iloc[-1]) else 0.0

    if ftd_detected:
        if dist_days <= 2 and latest_pct <= -0.03:
            status = "UPTREND_UNDER_PRESSURE"
            allow_new_buys = True
            summary = f"⚠️ 당일 지수 {latest_pct*100:.2f}% 급락 충격 (FTD {ftd_date} 이후 분배일 {dist_days}일) -> 경고(2단계) 격상, 추세 확인 대기"
        elif dist_days <= 2:
            status = "CONFIRMED_UPTREND"
            allow_new_buys = True
            summary = f"FTD({ftd_date}) 상승 추세 전환 확인 (FTD 이후 분배일 {dist_days}일, 50일선 {'위' if above_ma50 else '아래'}) -> 피벗 돌파 분할 매수 허용"
        elif dist_days <= max_distribution_days_buy:
            status = "UPTREND_UNDER_PRESSURE"
            allow_new_buys = True
            summary = f"FTD({ftd_date}) 이후 분배일 누적 ({dist_days}일) -> 소액 선별 진입 및 주의 필요"
        else:
            status = "MARKET_IN_CORRECTION"
            allow_new_buys = False
            summary = f"FTD({ftd_date}) 이후 분배일 과다 ({dist_days}일) -> 추세 훼손, 신규 매수 차단"
    elif dist_days > max_distribution_days_buy or (not above_ma50 and not above_ma200):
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
        ftd_detected=ftd_detected,
        ftd_date=ftd_date,
        rally_day_count=rally_day,
        ftd_summary=ftd_summary,
        summary=summary,
    )
