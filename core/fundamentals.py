"""
윌리엄 오닐 CAN SLIM 'C (분기 이익 급증)' & 'A (연간 실적/ROE)' 자동 재무 필터.
yfinance 펀더멘털 정보를 안전하게 조회하여 EPS 성장률, 매출 성장률, ROE를 산출합니다.
"""
from __future__ import annotations

from typing import Dict, Optional
import yfinance as yf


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
    }
    try:
        info = yf.Ticker(yf_ticker).info or {}
        q_eps: Optional[float] = info.get("earningsQuarterlyGrowth")
        rev_g: Optional[float] = info.get("revenueGrowth")
        roe: Optional[float] = info.get("returnOnEquity")

        q_eps_pct = round(q_eps * 100.0, 1) if isinstance(q_eps, (int, float)) else None
        rev_pct = round(rev_g * 100.0, 1) if isinstance(rev_g, (int, float)) else None
        roe_pct = round(roe * 100.0, 1) if isinstance(roe, (int, float)) else None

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

        return {
            "q_eps_growth_pct": q_eps_pct,
            "rev_growth_pct": rev_pct,
            "roe_pct": roe_pct,
            "ca_pass": ca_pass,
            "ca_label": label,
        }
    except Exception:
        return default
