"""종목 일봉 데이터에서 웹 차트용 주가 + 볼린저 밴드(20, 2) + 50일선 + 거래량 시계열을 추출합니다."""
from __future__ import annotations

from typing import Dict
import pandas as pd

from core.pattern_detector import detect_patterns


def build_bollinger_chart_data(df: pd.DataFrame, days: int = 120, is_index: bool = False) -> Dict:
    """최근 N거래일의 종가, 볼린저 밴드(상단/중심/하단), 50일선, 거래량 & 50일 평균거래량을 반환합니다."""
    if df is None or df.empty:
        return {}

    data = df.copy().sort_index()
    open_p = data["Open"] if "Open" in data.columns else data["Close"]
    high_p = data["High"] if "High" in data.columns else data["Close"]
    low_p = data["Low"] if "Low" in data.columns else data["Close"]
    close = data["Close"]
    volume = data["Volume"]

    bb_mid = close.rolling(20).mean()
    bb_std = close.rolling(20).std()
    bb_upper = bb_mid + 2.0 * bb_std
    bb_lower = bb_mid - 2.0 * bb_std
    ma50 = close.rolling(50).mean()
    vol_ma50 = volume.rolling(50).mean()
    up_day = close >= open_p

    chart_df = pd.DataFrame(
        {
            "open": open_p,
            "high": high_p,
            "low": low_p,
            "close": close,
            "bb_upper": bb_upper,
            "bb_mid": bb_mid,
            "bb_lower": bb_lower,
            "ma50": ma50,
            "volume": volume,
            "vol_ma50": vol_ma50,
            "up_day": up_day,
        }
    ).tail(days)

    def _to_list(series: pd.Series, decimals: int = 2):
        return [None if pd.isna(v) else round(float(v), decimals) for v in series]

    return {
        "dates": [str(idx)[:10] for idx in chart_df.index],
        "patterns": detect_patterns(data.tail(days), is_index=is_index),
        "open": _to_list(chart_df["open"], 2),
        "high": _to_list(chart_df["high"], 2),
        "low": _to_list(chart_df["low"], 2),
        "close": _to_list(chart_df["close"], 2),
        "bb_upper": _to_list(chart_df["bb_upper"], 2),
        "bb_mid": _to_list(chart_df["bb_mid"], 2),
        "bb_lower": _to_list(chart_df["bb_lower"], 2),
        "ma50": _to_list(chart_df["ma50"], 2),
        "volume": _to_list(chart_df["volume"], 0),
        "vol_ma50": _to_list(chart_df["vol_ma50"], 0),
        "up_day": [bool(v) if not pd.isna(v) else True for v in chart_df["up_day"]],
    }
