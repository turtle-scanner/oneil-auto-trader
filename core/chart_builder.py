"""종목 일봉 데이터에서 웹 차트용 주가 + 볼린저 밴드(20, 2) + 50일선 + 거래량 시계열을 추출합니다."""
from __future__ import annotations

from typing import Dict
import pandas as pd

from core.pattern_detector import detect_patterns


def build_bollinger_chart_data(
    df: pd.DataFrame,
    days: int = 120,
    is_index: bool = False,
    benchmark_close: pd.Series | None = None,
) -> Dict:
    """최근 N거래일의 종가, 볼린저 밴드(상단/중심/하단), 50/200일선, RS라인, 거래량을 반환합니다."""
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
    ma200 = close.rolling(200).mean()
    vol_ma50 = volume.rolling(50).mean()
    up_day = close >= open_p

    rs_series = pd.Series(index=data.index, dtype=float)
    if benchmark_close is not None and not benchmark_close.empty and not is_index:
        try:
            bench = benchmark_close.sort_index().reindex(data.index, method="ffill")
            valid_bench = bench.where(bench > 0)
            rs_series = close / valid_bench
        except Exception:
            pass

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
            "ma200": ma200,
            "rs_raw": rs_series,
            "volume": volume,
            "vol_ma50": vol_ma50,
            "up_day": up_day,
        }
    ).tail(days)

    def _to_list(series: pd.Series, decimals: int = 2):
        return [None if pd.isna(v) else round(float(v), decimals) for v in series]

    rs_line = []
    rs_new_high = False
    rs_valid = chart_df["rs_raw"].dropna()
    if not rs_valid.empty and float(rs_valid.iloc[0]) > 0:
        base_rs = float(rs_valid.iloc[0])
        norm_rs = (chart_df["rs_raw"] / base_rs) * 100.0
        rs_line = _to_list(norm_rs, 2)
        non_null_rs = [v for v in rs_line if v is not None]
        if non_null_rs:
            rs_new_high = bool(non_null_rs[-1] >= max(non_null_rs) * 0.995)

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
        "ma200": _to_list(chart_df["ma200"], 2),
        "rs_line": rs_line,
        "rs_new_high": rs_new_high,
        "volume": _to_list(chart_df["volume"], 0),
        "vol_ma50": _to_list(chart_df["vol_ma50"], 0),
        "up_day": [bool(v) if not pd.isna(v) else True for v in chart_df["up_day"]],
    }
