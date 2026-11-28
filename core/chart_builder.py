"""종목 일봉 데이터에서 웹 차트용 주가 + 볼린저 밴드(20, 2) + 50일선 + 거래량 시계열을 추출합니다."""
from __future__ import annotations

from typing import Dict
import pandas as pd


def build_bollinger_chart_data(df: pd.DataFrame, days: int = 120) -> Dict:
    """최근 N거래일의 종가, 볼린저 밴드(상단/중심/하단), 50일선, 거래량 & 50일 평균거래량을 반환합니다."""
    if df is None or df.empty:
        return {}

    data = df.copy().sort_index()
    close = data["Close"]
    volume = data["Volume"]

    bb_mid = close.rolling(20).mean()
    bb_std = close.rolling(20).std()
    bb_upper = bb_mid + 2.0 * bb_std
    bb_lower = bb_mid - 2.0 * bb_std
    ma50 = close.rolling(50).mean()
    vol_ma50 = volume.rolling(50).mean()
    up_day = close >= close.shift(1)

    chart_df = pd.DataFrame(
        {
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
        "close": _to_list(chart_df["close"], 2),
        "bb_upper": _to_list(chart_df["bb_upper"], 2),
        "bb_mid": _to_list(chart_df["bb_mid"], 2),
        "bb_lower": _to_list(chart_df["bb_lower"], 2),
        "ma50": _to_list(chart_df["ma50"], 2),
        "volume": _to_list(chart_df["volume"], 0),
        "vol_ma50": _to_list(chart_df["vol_ma50"], 0),
        "up_day": [bool(v) if not pd.isna(v) else True for v in chart_df["up_day"]],
    }
