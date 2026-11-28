"""종목 일봉 데이터에서 웹 차트용 주가 + 볼린저 밴드(20, 2) + 50일선 시계열을 추출합니다."""
from __future__ import annotations

from typing import Dict
import pandas as pd


def build_bollinger_chart_data(df: pd.DataFrame, days: int = 120) -> Dict:
    """최근 N거래일의 종가, 볼린저 밴드(상단/중심/하단), 50일선 데이터를 딕셔너리로 반환합니다."""
    if df is None or df.empty:
        return {}

    data = df.copy().sort_index()
    close = data["Close"]

    bb_mid = close.rolling(20).mean()
    bb_std = close.rolling(20).std()
    bb_upper = bb_mid + 2.0 * bb_std
    bb_lower = bb_mid - 2.0 * bb_std
    ma50 = close.rolling(50).mean()

    chart_df = pd.DataFrame(
        {
            "close": close,
            "bb_upper": bb_upper,
            "bb_mid": bb_mid,
            "bb_lower": bb_lower,
            "ma50": ma50,
        }
    ).tail(days)

    def _to_list(series: pd.Series):
        return [None if pd.isna(v) else round(float(v), 2) for v in series]

    return {
        "dates": [str(idx)[:10] for idx in chart_df.index],
        "close": _to_list(chart_df["close"]),
        "bb_upper": _to_list(chart_df["bb_upper"]),
        "bb_mid": _to_list(chart_df["bb_mid"]),
        "bb_lower": _to_list(chart_df["bb_lower"]),
        "ma50": _to_list(chart_df["ma50"]),
    }
