"""🇰🇷 국내주식(KOSPI/KOSDAQ) 데이터 로더 및 CAN SLIM 스크리너."""
from __future__ import annotations

import json
from pathlib import Path
from typing import Dict, List, Tuple

import pandas as pd
import yaml
import yfinance as yf

from core.base_detector import analyze_pivot_breakout
from core.market_pulse import MarketPulseResult, evaluate_market_pulse
from core.rs_rating import compute_rs_ratings

# 국내 대표 성장/주도주 기본 유니버스 (코드: (종목명, 야후티커))
DEFAULT_KR_UNIVERSE: Dict[str, Tuple[str, str]] = {
    "005930": ("삼성전자", "005930.KS"),
    "000660": ("SK하이닉스", "000660.KS"),
    "042700": ("한미반도체", "042700.KS"),
    "012450": ("한화에어로스페이스", "012450.KS"),
    "267260": ("HD현대일렉트릭", "267260.KS"),
    "010120": ("LS ELECTRIC", "010120.KS"),
    "207940": ("삼성바이오로직스", "207940.KS"),
    "068270": ("셀트리온", "068270.KS"),
    "196170": ("알테오젠", "196170.KQ"),
    "005380": ("현대차", "005380.KS"),
    "000270": ("기아", "000270.KS"),
    "035420": ("NAVER", "035420.KS"),
    "329180": ("HD현대중공업", "329180.KS"),
    "079550": ("LIG넥스원", "079550.KS"),
    "278470": ("에이피알", "278470.KS"),
}


def load_kr_config(path: str = "kr_market/config_kr.yaml") -> Dict:
    return yaml.safe_load(Path(path).read_text(encoding="utf-8"))


def _fetch_yf_ohlcv(ticker: str, period: str = "1y") -> pd.DataFrame:
    df = yf.download(ticker, period=period, progress=False, auto_adjust=True)
    if df is None or df.empty:
        return pd.DataFrame()
    if isinstance(df.columns, pd.MultiIndex):
        df.columns = df.columns.get_level_values(0)
    return df[["Open", "High", "Low", "Close", "Volume"]].dropna()


def run_kr_screener(
    config_path: str = "kr_market/config_kr.yaml",
    universe: Dict[str, Tuple[str, str]] | None = None,
) -> Tuple[MarketPulseResult, List[Dict]]:
    """국내주식 CAN SLIM(RS + 52주 신고가 근접 + 베이스/피벗 돌파 + M 추세) 스크리닝 실행."""
    cfg = load_kr_config(config_path)
    uni = universe or DEFAULT_KR_UNIVERSE

    # 1) 시장 추세(M) - KOSPI (^KS11)
    kospi_df = _fetch_yf_ohlcv("^KS11", period="1y")
    mp_cfg = cfg["market_pulse"]
    pulse = evaluate_market_pulse(
        kospi_df,
        drop_pct_threshold=mp_cfg["distribution_drop_pct"],
        lookback_days=mp_cfg["lookback_days"],
        max_distribution_days_buy=mp_cfg["max_distribution_days_buy"],
    )

    # 2) 종목별 일봉 수집
    price_map: Dict[str, pd.DataFrame] = {}
    for code, (_, yf_sym) in uni.items():
        df = _fetch_yf_ohlcv(yf_sym, period="1y")
        if not df.empty:
            price_map[code] = df

    # 3) RS Rating 산출 (L)
    rs_map = compute_rs_ratings(price_map)

    # 4) 피벗/신고가/거래량(N, S) 분석
    cs_cfg = cfg["canslim"]
    risk_cfg = cfg["risk"]
    watchlist: List[Dict] = []

    for code, df in price_map.items():
        rs = rs_map.get(code, 0.0)
        sig = analyze_pivot_breakout(
            symbol=code,
            df=df,
            max_distance_52w_high=cs_cfg["max_distance_from_52w_high"],
            min_avg_volume_50d=cs_cfg["min_avg_volume_50d"],
            breakout_volume_ratio=cs_cfg["breakout_volume_ratio"],
            max_buy_slippage_pct=risk_cfg["max_buy_slippage_pct"],
        )
        name = uni[code][0]
        if rs >= cs_cfg["min_rs_rating"] or sig.is_breakout:
            watchlist.append(
                {
                    "symbol": code,
                    "name": name,
                    "rs_rating": rs,
                    "current_price": sig.current_price,
                    "pivot_price": sig.pivot_price,
                    "volume_ratio": sig.volume_ratio,
                    "distance_52w_pct": round(-sig.distance_from_52w_high * 100, 1),
                    "is_breakout": sig.is_breakout,
                    "stage2_trend": sig.stage2_trend,
                    "reason": sig.reason,
                }
            )

    watchlist.sort(key=lambda x: (x["is_breakout"], x["rs_rating"]), reverse=True)

    out_path = Path(cfg["universe"]["watchlist_file"])
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(
        json.dumps(
            {"market_pulse": pulse.__dict__, "watchlist": watchlist},
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )
    return pulse, watchlist


if __name__ == "__main__":
    p, wl = run_kr_screener()
    print(f"[KR 시장 추세(M)] {p.status} - {p.summary}")
    for item in wl[:10]:
        print(
            f"  {item['symbol']} {item['name']} | RS:{item['rs_rating']} | "
            f"현재가:{item['current_price']:,.0f} | 피벗:{item['pivot_price']:,.0f} | "
            f"돌파:{item['is_breakout']} ({item['reason']})"
        )
