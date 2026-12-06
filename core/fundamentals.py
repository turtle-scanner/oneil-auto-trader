"""
윌리엄 오닐 CAN SLIM 'C (분기 이익 급증)' & 'A (연간 실적/ROE)' 자동 재무 필터.
yfinance 펀더멘털 정보를 안전하게 조회하여 EPS 성장률, 매출 성장률, ROE를 산출합니다.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Dict, Optional
import pandas as pd
import yfinance as yf

SECTOR_KR = {
    "Technology": "테크/반도체",
    "Healthcare": "헬스케어/바이오",
    "Financial Services": "금융",
    "Consumer Cyclical": "경기소비재",
    "Consumer Defensive": "필수소비재",
    "Industrials": "산업재",
    "Communication Services": "통신/미디어",
    "Energy": "에너지",
    "Basic Materials": "소재",
    "Real Estate": "부동산",
    "Utilities": "유틸리티",
}


def fetch_ca_fundamentals(
    yf_ticker: str,
    min_quarterly_growth: float = 0.25,
    min_roe: float = 0.17,
) -> Dict:
    """단일 종목의 최근 분기 이익 성장률(C), 매출 성장률, ROE(A)를 안전하게 조회합니다."""
    default = {
        "q_eps_growth_pct": None,
        "rev_growth_pct": None,
        "roe_pct": None,
        "ca_pass": False,
        "ca_label": "-",
        "dividend_rate": None,
        "dividend_yield_pct": None,
        "inst_own_pct": None,
        "sector": None,
        "earnings_date": None,
        "earnings_days_left": None,
    }
    try:
        info = yf.Ticker(yf_ticker).info or {}
        q_eps: Optional[float] = info.get("earningsQuarterlyGrowth")
        rev_g: Optional[float] = info.get("revenueGrowth")
        roe: Optional[float] = info.get("returnOnEquity")

        q_eps_pct = round(q_eps * 100.0, 1) if isinstance(q_eps, (int, float)) else None
        rev_pct = round(rev_g * 100.0, 1) if isinstance(rev_g, (int, float)) else None
        roe_pct = round(roe * 100.0, 1) if isinstance(roe, (int, float)) else None

        # 1년 주당 배당금 & 배당수익률(%) 계산
        raw_div_rate = info.get("dividendRate")
        raw_div_yield = info.get("dividendYield")
        ref_price = info.get("currentPrice") or info.get("regularMarketPrice") or info.get("previousClose")
        div_rate = round(float(raw_div_rate), 2) if isinstance(raw_div_rate, (int, float)) and raw_div_rate > 0 else None
        div_yield_pct = None
        if div_rate is not None and isinstance(ref_price, (int, float)) and ref_price > 0:
            div_yield_pct = round((div_rate / float(ref_price)) * 100.0, 2)
        elif isinstance(raw_div_yield, (int, float)) and raw_div_yield > 0:
            # yfinance 버전에 따라 0.025(소수) 또는 2.5(백분율)로 올 수 있어 안전 정규화
            div_yield_pct = round(float(raw_div_yield) * 100.0 if raw_div_yield < 0.35 else float(raw_div_yield), 2)

        c_ok = (q_eps is not None and q_eps >= min_quarterly_growth) or (
            rev_g is not None and rev_g >= min_quarterly_growth
        )
        a_ok = roe is not None and roe >= min_roe
        ca_pass = bool(c_ok and a_ok)

        parts = []
        if q_eps_pct is not None:
            parts.append(f"EPS {q_eps_pct:+.0f}%")
        elif rev_pct is not None:
            parts.append(f"매출 {rev_pct:+.0f}%")
        if roe_pct is not None:
            parts.append(f"ROE {roe_pct:.0f}%")

        label = " · ".join(parts) if parts else "-"
        if ca_pass:
            label = f"✅ {label}"

        raw_inst = info.get("heldPercentInstitutions")
        inst_own_pct = None
        if isinstance(raw_inst, (int, float)) and raw_inst > 0:
            inst_own_pct = round(float(raw_inst) * 100.0 if raw_inst <= 1.5 else float(raw_inst), 1)

        raw_sector = info.get("sector")
        sector_kr = SECTOR_KR.get(str(raw_sector), str(raw_sector)) if raw_sector else None

        earnings_date = None
        earnings_days_left = None
        raw_earn_ts = info.get("earningsTimestamp") or info.get("earningsTimestampStart")
        if isinstance(raw_earn_ts, (int, float)) and raw_earn_ts > 0:
            try:
                e_dt = datetime.fromtimestamp(float(raw_earn_ts), tz=timezone.utc).date()
                today_d = datetime.now(timezone.utc).date()
                diff_d = (e_dt - today_d).days
                if 0 <= diff_d <= 90:
                    earnings_date = e_dt.isoformat()
                    earnings_days_left = int(diff_d)
            except Exception:
                pass

        return {
            "q_eps_growth_pct": q_eps_pct,
            "rev_growth_pct": rev_pct,
            "roe_pct": roe_pct,
            "ca_pass": ca_pass,
            "ca_label": label,
            "dividend_rate": div_rate,
            "dividend_yield_pct": div_yield_pct,
            "inst_own_pct": inst_own_pct,
            "sector": sector_kr,
            "earnings_date": earnings_date,
            "earnings_days_left": earnings_days_left,
        }
    except Exception:
        return default


def evaluate_institutional_sponsorship(
    df: Optional[pd.DataFrame],
    inst_own_pct: Optional[float] = None,
) -> Dict:
    """오닐 CAN SLIM 'I (기관 수급)' — 13주(65거래일) 매집/분배 등급(A~E) + 기관 보유비율 종합 판정."""
    grade = "C"
    try:
        if df is not None and len(df) >= 20:
            sub = df.sort_index().tail(65)
            close = sub["Close"].astype(float)
            prev_c = close.shift(1)
            vol = sub["Volume"].astype(float).fillna(0.0)
            tot_vol = float(vol.sum())
            if tot_vol > 0:
                # 가격 상승/하락일 거래량 가중 매집 점수 (-1.0 ~ +1.0)
                up_vol = float(vol[close > prev_c].sum())
                dn_vol = float(vol[close < prev_c].sum())
                net_ratio = (up_vol - dn_vol) / tot_vol
                if net_ratio >= 0.14:
                    grade = "A"
                elif net_ratio >= 0.04:
                    grade = "B"
                elif net_ratio >= -0.04:
                    grade = "C"
                elif net_ratio >= -0.14:
                    grade = "D"
                else:
                    grade = "E"
    except Exception:
        pass

    inst_pass = bool(
        grade in ("A", "B")
        or (inst_own_pct is not None and inst_own_pct >= 25.0 and grade in ("A", "B", "C"))
    )
    parts = []
    if inst_own_pct is not None:
        parts.append(f"기관 {inst_own_pct:.0f}%")
    parts.append(f"매집 {grade}")
    return {
        "acc_dis_grade": grade,
        "inst_pass": inst_pass,
        "inst_label": " · ".join(parts),
    }
